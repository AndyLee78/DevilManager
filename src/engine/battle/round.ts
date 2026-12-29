import type { Content } from "@content/schema";
import type { Rng } from "../rng";
import { record } from "./events";
import type {
  BattleEvent,
  BattleUnit,
  CellId,
  MiddleDirective,
  Phase,
  RoundOrders,
  RoundPower,
  RoundPowers,
  RoundState,
  Row,
  Side,
  SiegeState,
} from "./types";

type Balance = Content["balance"];

interface PendingHit {
  src: BattleUnit;
  dst: BattleUnit;
  amount: number;
  crit: boolean;
  bypass: boolean;
  phase: Phase;
}

interface PendingHeal {
  src: BattleUnit;
  dst: BattleUnit;
  amount: number;
}

const ROWS: readonly Row[] = ["F", "M", "B"];
const SIDES: readonly Side[] = ["a", "b"];

/** 사기가 이탈하는 선까지 내려갔는가. 선은 부대마다 다를 수 있다(데이터 명세 4.1). */
export function moraleBroken(unit: Pick<BattleUnit, "morale" | "breakMorale">): boolean {
  return unit.morale <= (unit.breakMorale ?? 0);
}

export function damage(attack: number, defense: number, defMult: number, balance: Balance): number {
  const scaledDefense = defense * defMult;
  return (balance.damage.k * attack * attack) / (attack + scaledDefense);
}

export function coverRatio(neighborCohesions: readonly number[], balance: Balance): number {
  if (neighborCohesions.length === 0) {
    return 0;
  }
  const average =
    neighborCohesions.reduce((sum, value) => sum + value, 0) / neighborCohesions.length;
  return Math.min(balance.cohesion.coverCap, average / balance.cohesion.coverDivisor);
}

export function runRound(state: RoundState, orders: RoundOrders, balance: Balance, rng: Rng): void {
  const round = state.round + 1;
  state.round = round;
  const events = state.recordEvents ? state.events : undefined;
  const units = state.units;
  const taken = new Map<BattleUnit, number>();

  runInitiativeFire(units, balance, rng, events, round, taken, state);
  runRangedFire(units, balance, rng, events, round, taken, state);
  runFrontClash(units, balance, rng, events, round, taken, state);
  runMiddle(units, orders, balance, rng, events, round, taken, state);
  runMorale(units, balance, events, round, taken);
}

function runInitiativeFire(
  units: BattleUnit[],
  balance: Balance,
  rng: Rng,
  events: BattleEvent[] | undefined,
  round: number,
  taken: Map<BattleUnit, number>,
  state: RoundState,
): void {
  record(events, { t: "phase", round, phase: "initiativeFire" });
  const hits: PendingHit[] = [];
  for (const side of SIDES) {
    const own = sideUnits(units, side);
    const enemy = sideUnits(units, opposite(side));
    for (const unit of own) {
      if (unit.cell[0] !== "B" || !unit.alive || unit.stunned) {
        continue;
      }
      // 교체로 들어온 라운드에는 주도권 사격에 참여하지 않는다(5.4).
      if (unit.enteredRound === round) {
        continue;
      }
      if (
        !own.some(
          (ally) => ally.alive && ally.initiative && laneOf(ally.cell) === laneOf(unit.cell),
        )
      ) {
        continue;
      }
      const shot = planShot(unit, own, enemy, balance, rng, "initiativeFire");
      if (shot) {
        shot.amount *= rangedMult(unit, state, balance);
        hits.push(shot);
      }
    }
  }
  applyHits(
    hits,
    units,
    balance,
    events,
    round,
    taken,
    state.powers,
    state.siege,
    state.foreignCoverMult,
  );
}

function runRangedFire(
  units: BattleUnit[],
  balance: Balance,
  rng: Rng,
  events: BattleEvent[] | undefined,
  round: number,
  taken: Map<BattleUnit, number>,
  state: RoundState,
): void {
  record(events, { t: "phase", round, phase: "rangedFire" });
  const hits: PendingHit[] = [];
  for (const side of SIDES) {
    const own = sideUnits(units, side);
    const enemy = sideUnits(units, opposite(side));
    for (const unit of own) {
      if (unit.cell[0] !== "B" || !unit.alive || unit.hp <= 0 || unit.stunned) {
        continue;
      }
      const shot = planShot(unit, own, enemy, balance, rng, "rangedFire");
      if (shot) {
        shot.amount *= rangedMult(unit, state, balance);
        hits.push(shot);
      }
    }
  }
  applyHits(
    hits,
    units,
    balance,
    events,
    round,
    taken,
    state.powers,
    state.siege,
    state.foreignCoverMult,
  );
}

/** 이 라운드에 권능(5.5)이 이 부대의 레인에 듣는가. */
function under(power: RoundPower, unit: BattleUnit, powers: RoundPowers | undefined): boolean {
  return powers?.[power][unit.side].includes(laneOf(unit.cell)) === true;
}

/**
 * 이 라운드의 권능이 이 부대에 거는 배율. 듣지 않으면 1이다.
 * 쓴 진영의 깨어난 비술(5.6)이 그 레인에 서 있으면 1에서 벌어진 만큼이 커진다.
 */
function powerMult(
  power: RoundPower,
  mult: number,
  unit: BattleUnit,
  powers: RoundPowers | undefined,
  balance: Balance,
): number {
  if (!under(power, unit, powers)) return 1;
  const caster = power === "shadowVeil" ? opposite(unit.side) : unit.side;
  if (powers?.arcana[caster].includes(laneOf(unit.cell)) !== true) return mult;
  return Math.max(0, 1 + (mult - 1) * balance.bloodTraits.arcana.powerMult);
}

/** 후열이 쏘는 피해: 장막에 덮이면 줄고 불비를 받으면 는다. 성문에 드는 피해도 이 값에서 나온다. */
function rangedMult(unit: BattleUnit, { powers }: RoundState, balance: Balance): number {
  const { shadowVeil, fireRain } = balance.powers;
  return (
    powerMult("shadowVeil", shadowVeil.rangedMult, unit, powers, balance) *
    powerMult("fireRain", fireRain.rangedMult, unit, powers, balance)
  );
}

function planShot(
  unit: BattleUnit,
  own: BattleUnit[],
  enemy: BattleUnit[],
  balance: Balance,
  rng: Rng,
  phase: Phase,
): PendingHit | undefined {
  const lane = laneOf(unit.cell);
  for (const row of ROWS) {
    const target = at(enemy, lane, row);
    if (!target) {
      continue;
    }
    let mult = 1;
    if (!at(own, lane, "F") && at(enemy, lane, "F")) {
      mult *= balance.ranged.harassEff;
    }
    if (unit.initiative) {
      mult *= 1 + balance.duel.initiativeBonus;
    }
    const rolled = rollRangedDamage(unit, target, balance, rng);
    return {
      src: unit,
      dst: target,
      amount: rolled.amount * mult,
      crit: rolled.crit,
      bypass: false,
      phase,
    };
  }
  for (const delta of [-1, 1] as const) {
    for (const row of ROWS) {
      const target = at(enemy, lane + delta, row);
      if (!target) {
        continue;
      }
      const bypass = isHybridLane(lane, balance)
        ? balance.ranged.mobileBypassEff
        : balance.ranged.bypassEff;
      const rolled = rollRangedDamage(unit, target, balance, rng);
      return {
        src: unit,
        dst: target,
        amount: rolled.amount * bypass,
        crit: rolled.crit,
        bypass: true,
        phase,
      };
    }
  }
  return undefined;
}

function rollRangedDamage(
  attacker: BattleUnit,
  target: BattleUnit,
  balance: Balance,
  rng: Rng,
): { amount: number; crit: boolean } {
  let amount = damage(attacker.eff.atk, target.eff.def, 1, balance);
  // 깨어난 창성(5.6)은 치명 확률에 더한다.
  const bonus = attacker.bloodTrait === "spear" ? balance.bloodTraits.spear.critChance : 0;
  const crit = rng.chance(attacker.eff.crit / balance.damage.critDivisor + bonus);
  if (crit) {
    amount *= balance.damage.critMult;
  }
  amount *= rng.uniform(1 - balance.damage.hitSpread, 1 + balance.damage.hitSpread);
  return { amount, crit };
}

function runFrontClash(
  units: BattleUnit[],
  balance: Balance,
  rng: Rng,
  events: BattleEvent[] | undefined,
  round: number,
  taken: Map<BattleUnit, number>,
  state: RoundState,
): void {
  record(events, { t: "phase", round, phase: "frontClash" });
  const hits: PendingHit[] = [];
  for (const side of SIDES) {
    const own = sideUnits(units, side);
    const enemy = sideUnits(units, opposite(side));
    for (const unit of own) {
      if (unit.cell[0] !== "F" || !unit.alive || unit.hp <= 0 || unit.stunned) {
        continue;
      }
      const lane = laneOf(unit.cell);
      // 「돌격 피해」는 전열 충돌에서 주는 피해다(Q-075).
      const { gale: galePower } = balance.powers;
      const gale = powerMult("gale", galePower.chargeMult, unit, state.powers, balance);
      const riding = unit.bloodTrait === "riding" ? balance.bloodTraits.riding.chargeMult : 1;
      const mult = (unit.initiative ? 1 + balance.duel.initiativeBonus : 1) * gale * riding;
      const charge = isHybridLane(lane, balance) && !ROWS.some((row) => at(enemy, lane, row));
      const lanes = charge ? [lane + centerDelta(lane, balance.grid.lanes)] : [lane];
      for (const targetLane of lanes) {
        const rows: { row: Row; defMult: number }[] =
          targetLane === lane
            ? [
                { row: "F", defMult: 1 },
                { row: "M", defMult: 1 },
                { row: "B", defMult: balance.melee.backRowDefMult },
              ]
            : [
                { row: "M", defMult: 1 },
                { row: "B", defMult: balance.melee.backRowDefMult },
              ];
        let struck = false;
        for (const entry of rows) {
          const target = at(enemy, targetLane, entry.row);
          if (!target) {
            continue;
          }
          const amount =
            damage(unit.eff.thr, target.eff.def, entry.defMult, balance) *
            mult *
            rng.uniform(1 - balance.damage.hitSpread, 1 + balance.damage.hitSpread);
          hits.push({
            src: unit,
            dst: target,
            amount,
            crit: false,
            bypass: false,
            phase: "frontClash",
          });
          struck = true;
          break;
        }
        if (struck) {
          break;
        }
      }
    }
  }
  applyHits(hits, units, balance, events, round, taken, state.powers);
}

function runMiddle(
  units: BattleUnit[],
  orders: RoundOrders,
  balance: Balance,
  rng: Rng,
  events: BattleEvent[] | undefined,
  round: number,
  taken: Map<BattleUnit, number>,
  state: RoundState,
): void {
  record(events, { t: "phase", round, phase: "middle" });
  const hits: PendingHit[] = [];
  const heals: PendingHeal[] = [];
  for (const side of SIDES) {
    const own = sideUnits(units, side);
    const enemy = sideUnits(units, opposite(side));
    for (const unit of own) {
      if (unit.cell[0] !== "M" || !unit.alive || unit.hp <= 0 || unit.stunned) {
        continue;
      }
      const lane = laneOf(unit.cell);
      const front = at(own, lane, "F");
      const directive = orders.middleDirectives?.[unit.cell] ?? "auto";
      const shouldHeal = decideHeal(directive, lane, front, balance);
      if (shouldHeal) {
        const target = pickHealTarget(own, lane, front);
        if (target) {
          heals.push({ src: unit, dst: target, amount: unit.eff.sup * balance.middle.healK });
        }
      } else {
        for (const row of ROWS) {
          const target = at(enemy, lane, row);
          if (!target) {
            continue;
          }
          const amount =
            damage(unit.eff.mind, target.eff.def, 1, balance) *
            balance.middle.attackMult *
            rng.uniform(1 - balance.damage.hitSpread, 1 + balance.damage.hitSpread);
          hits.push({
            src: unit,
            dst: target,
            amount,
            crit: false,
            bypass: false,
            phase: "middle",
          });
          break;
        }
      }
    }
  }
  applyHits(hits, units, balance, events, round, taken, state.powers);
  for (const heal of heals) {
    // Q-001 B: 적용 시점에 hp가 0 이하면 치유하지 않는다.
    if (heal.dst.hp <= 0) {
      continue;
    }
    const before = heal.dst.hp;
    heal.dst.hp = Math.min(heal.dst.maxHp, heal.dst.hp + heal.amount);
    const applied = heal.dst.hp - before;
    record(events, {
      t: "heal",
      round,
      src: heal.src.id,
      dst: heal.dst.id,
      amount: applied,
    });
  }
}

function decideHeal(
  directive: MiddleDirective,
  lane: number,
  front: BattleUnit | undefined,
  balance: Balance,
): boolean {
  if (directive === "heal") {
    return true;
  }
  if (directive === "attack") {
    return false;
  }
  const pure = !isHybridLane(lane, balance);
  return (
    pure || (front !== undefined && front.hp < front.maxHp * balance.middle.hybridHealBelowHpRatio)
  );
}

function isHybridLane(lane: number, balance: Balance): boolean {
  return (balance.grid.hybridLanes as readonly number[]).includes(lane);
}

function pickHealTarget(
  own: BattleUnit[],
  lane: number,
  front: BattleUnit | undefined,
): BattleUnit | undefined {
  // Q-001 B: 같은 레인 전열도 0 < hp < maxHp 일 때만 치유 대상이다.
  if (front && front.hp > 0 && front.hp < front.maxHp) {
    return front;
  }
  let best: BattleUnit | undefined;
  let bestRatio = Number.POSITIVE_INFINITY;
  for (const ally of own) {
    if (!ally.alive || ally.hp <= 0 || Math.abs(laneOf(ally.cell) - lane) !== 1) {
      continue;
    }
    const ratio = ally.hp / ally.maxHp;
    if (ratio < bestRatio) {
      best = ally;
      bestRatio = ratio;
    }
  }
  return best;
}

function runMorale(
  units: BattleUnit[],
  balance: Balance,
  events: BattleEvent[] | undefined,
  round: number,
  taken: Map<BattleUnit, number>,
): void {
  record(events, { t: "phase", round, phase: "morale" });
  for (const side of SIDES) {
    const own = sideUnits(units, side);
    const outLanes: number[] = [];
    const genLanes: number[] = [];
    for (const unit of own) {
      if (!unit.alive) {
        continue;
      }
      const received = taken.get(unit) ?? 0;
      let loss =
        (received / unit.maxHp) *
        balance.morale.k *
        Math.max(balance.morale.mindFloor, 1 - unit.eff.mind / balance.morale.mindDivisor);
      if (unit.cohesion >= balance.cohesion.veteranThreshold) {
        loss *= balance.cohesion.veteranMoraleMult;
      }
      unit.morale -= loss;
      if (loss !== 0) {
        record(events, {
          t: "morale",
          round,
          unit: unit.id,
          delta: -loss,
          cause: "damage",
        });
      }
      if (unit.hp <= 0 || moraleBroken(unit)) {
        const cause = unit.hp <= 0 ? "hp" : "morale";
        unit.alive = false;
        outLanes.push(laneOf(unit.cell));
        if (unit.generalId !== undefined) {
          genLanes.push(laneOf(unit.cell));
        }
        record(events, { t: "out", round, unit: unit.id, cause });
      }
    }
    for (const lane of outLanes) {
      for (const unit of own) {
        if (!unit.alive || laneOf(unit.cell) !== lane) {
          continue;
        }
        unit.morale -= balance.morale.sameLaneOut;
        record(events, {
          t: "morale",
          round,
          unit: unit.id,
          delta: -balance.morale.sameLaneOut,
          cause: "sameLaneOut",
        });
      }
    }
    for (const lane of genLanes) {
      for (const unit of own) {
        if (!unit.alive || Math.abs(laneOf(unit.cell) - lane) !== 1) {
          continue;
        }
        unit.morale -= balance.morale.generalFallAdjacent;
        record(events, {
          t: "morale",
          round,
          unit: unit.id,
          delta: -balance.morale.generalFallAdjacent,
          cause: "generalFall",
        });
      }
    }
    for (const unit of own) {
      if (unit.alive && moraleBroken(unit)) {
        unit.alive = false;
        record(events, { t: "out", round, unit: unit.id, cause: "morale" });
      }
    }
    for (const unit of own) {
      unit.stunned = false;
    }
  }
}

function applyHits(
  hits: PendingHit[],
  units: BattleUnit[],
  balance: Balance,
  events: BattleEvent[] | undefined,
  round: number,
  taken: Map<BattleUnit, number>,
  powers: RoundPowers | undefined,
  siege?: SiegeState,
  foreignCoverMult?: RoundState["foreignCoverMult"],
): void {
  for (const hit of hits) {
    const dealt = hit.src.damageMult === undefined ? hit.amount : hit.amount * hit.src.damageMult;
    let amount = dealt;
    let covered = 0;
    // 데이터 명세 9.2: 공격 측(b) 후열 사격은 연대·성벽 경감 전의 계산 피해 × gateDamageRatio를 성문에 준다.
    const gateAmount =
      siege !== undefined && hit.src.side === "b" ? dealt * siege.gateDamageRatio : 0;
    if (hit.bypass) {
      // 교체로 들어온 라운드에는 커버를 받지도 주지도 않는다(5.4).
      let cover: number | undefined;
      if (hit.dst.enteredRound !== round) {
        const foreign = foreignCoverMult?.[hit.dst.side] ?? 1;
        const neighbors = sideUnits(units, hit.dst.side)
          .filter(
            (ally) =>
              ally.alive &&
              ally !== hit.dst &&
              ally.enteredRound !== round &&
              Math.abs(laneOf(ally.cell) - laneOf(hit.dst.cell)) === 1,
          )
          // 데이터 명세 9.2.1: 섞인 군대에서는 나라가 다른 이웃의 연대를 배율만큼만 센다.
          .map((ally) => (ally.origin === hit.dst.origin ? 1 : foreign) * ally.cohesion);
        cover = coverRatio(neighbors, balance);
      }
      // 데이터 명세 9.2: 공성이면 수비 측(a)이 받는 우회 피해에 성벽 경감을 더한다. 상한은 coverCap.
      // 성벽은 이웃 연대가 아니므로 교체로 들어온 라운드에도 적용한다.
      if (siege !== undefined && hit.dst.side === "a") {
        cover = Math.min(balance.cohesion.coverCap, (cover ?? 0) + siege.wall / 100);
      }
      if (cover !== undefined) {
        const reduced = amount * cover;
        amount *= 1 - cover;
        covered = reduced;
      }
    }
    // 철벽(5.5): 그 레인의 전열이 받는 모든 피해가 준다.
    if (hit.dst.cell[0] === "F") {
      amount *= powerMult("ironWall", balance.powers.ironWall.takenMult, hit.dst, powers, balance);
    }
    hit.dst.hp -= amount;
    taken.set(hit.dst, (taken.get(hit.dst) ?? 0) + amount);
    record(events, {
      t: "hit",
      round,
      phase: hit.phase,
      src: hit.src.id,
      dst: hit.dst.id,
      amount,
      crit: hit.crit,
      bypass: hit.bypass,
      covered,
    });
    if (siege !== undefined && gateAmount > 0) {
      siege.gateHp -= gateAmount;
      record(events, {
        t: "gate",
        round,
        src: hit.src.id,
        amount: gateAmount,
        gateHp: Math.max(0, siege.gateHp),
      });
    }
  }
}

function at(side: BattleUnit[], lane: number, row: Row): BattleUnit | undefined {
  return side.find((unit) => unit.alive && laneOf(unit.cell) === lane && unit.cell[0] === row);
}

function sideUnits(units: BattleUnit[], side: Side): BattleUnit[] {
  return units.filter((unit) => unit.side === side);
}

function opposite(side: Side): Side {
  return side === "a" ? "b" : "a";
}

function laneOf(cell: CellId): number {
  return Number(cell.slice(1));
}

function centerDelta(lane: number, lanes: number): number {
  return lane < (lanes + 1) / 2 ? 1 : -1;
}
