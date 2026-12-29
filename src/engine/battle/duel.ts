import type { Content } from "@content/schema";
import type { Rng } from "../rng";
import type { BattleEvent, BattleUnit, CellId, DuelSummary, Row, Side, StatId } from "./types";

/** 결투 체력 막대의 시작 값. 화면이 막대 비율을 그릴 때도 쓴다. */
export const DUEL_BAR = 100;

const DUEL_PAIR: Record<Row, { attack: StatId; defense: StatId }> = {
  F: { attack: "thr", defense: "def" },
  M: { attack: "mind", defense: "sup" },
  B: { attack: "atk", defense: "spd" },
};

export function duelDamage(attack: number, defense: number, balance: Content["balance"]): number {
  return balance.duel.k * (attack / defense) ** balance.duel.exp;
}

export function resolveDuels(
  units: BattleUnit[],
  balance: Content["balance"],
  rng: Rng,
  events: BattleEvent[] | undefined,
  deceived: ReadonlyMap<CellId, Side> = new Map(),
): DuelSummary[] {
  const sideA = units.filter((unit) => unit.side === "a");
  const sideB = units.filter((unit) => unit.side === "b");
  const duels: DuelSummary[] = [];
  for (const a of sideA) {
    for (const b of sideB) {
      if (a.cell === b.cell) {
        const by = deceived.get(a.cell);
        duels.push(
          by === undefined
            ? fight(a, b, balance, rng, events)
            : skipDuel(a, b, by, balance, events),
        );
      }
    }
  }
  return duels;
}

/** 「기만」(5.5): 겨루지 않고 무승부로 친다. 무승부의 체력은 똑같이 치르고 난수를 쓰지 않는다. */
function skipDuel(
  a: BattleUnit,
  b: BattleUnit,
  deceived: Side,
  balance: Content["balance"],
  events: BattleEvent[] | undefined,
): DuelSummary {
  drawCost(a, b, balance);
  const { cell } = a;
  events?.push({
    t: "duel",
    round: 0,
    cell,
    a: a.id,
    b: b.id,
    exchanges: [],
    result: "draw",
    rout: false,
    deceived,
  });
  return { cell, result: "draw", rout: false };
}

function drawCost(a: BattleUnit, b: BattleUnit, balance: Content["balance"]): void {
  a.hp -= a.maxHp * balance.duel.drawHpRatio;
  b.hp -= b.maxHp * balance.duel.drawHpRatio;
}

/** 무작위 없이(흔들림의 가운데 값으로) 겨루면 나올 결투. 부대는 바꾸지 않는다. 배치 화면의 예상(T91)이 쓴다. */
export function expectedDuel(
  a: BattleUnit,
  b: BattleUnit,
  balance: Content["balance"],
): DuelSummary {
  return fight(
    { ...a },
    { ...b },
    balance,
    { uniform: (low, high) => (low + high) / 2 },
    undefined,
  );
}

function fight(
  a: BattleUnit,
  b: BattleUnit,
  balance: Content["balance"],
  rng: Pick<Rng, "uniform">,
  events: BattleEvent[] | undefined,
): DuelSummary {
  const pair = DUEL_PAIR[rowOf(a.cell)];
  let aBar = DUEL_BAR;
  let bBar = DUEL_BAR;
  const exchanges: { aHp: number; bHp: number }[] = [];
  const low = 1 - balance.duel.spread;
  const high = 1 + balance.duel.spread;
  for (let exchange = 0; exchange < balance.duel.exchanges; exchange += 1) {
    const damageToB =
      duelDamage(a.duelEff[pair.attack], b.duelEff[pair.defense], balance) *
      (a.duelDamageMult ?? 1) *
      takenMult(b, balance) *
      rng.uniform(low, high);
    const damageToA =
      duelDamage(b.duelEff[pair.attack], a.duelEff[pair.defense], balance) *
      (b.duelDamageMult ?? 1) *
      takenMult(a, balance) *
      rng.uniform(low, high);
    bBar -= damageToB;
    aBar -= damageToA;
    exchanges.push({ aHp: Math.max(0, aBar), bHp: Math.max(0, bBar) });
    if (aBar <= 0 || bBar <= 0) {
      break;
    }
  }
  aBar = Math.max(aBar, 0);
  bBar = Math.max(bBar, 0);

  let result: "aWin" | "bWin" | "draw";
  let rout = false;
  if (Math.abs(aBar - bBar) < balance.duel.drawGap) {
    drawCost(a, b, balance);
    result = "draw";
  } else if (aBar > bBar) {
    a.initiative = true;
    b.hp -= b.maxHp * balance.duel.lossHpRatio;
    rout = aBar >= balance.duel.routRemain;
    b.stunned = rout;
    result = "aWin";
  } else {
    b.initiative = true;
    a.hp -= a.maxHp * balance.duel.lossHpRatio;
    rout = bBar >= balance.duel.routRemain;
    a.stunned = rout;
    result = "bWin";
  }

  events?.push({
    t: "duel",
    round: 0,
    cell: a.cell,
    a: a.id,
    b: b.id,
    exchanges,
    result,
    rout,
  });
  return { cell: a.cell, result, rout };
}

/** 깨어난 성채(5.6): 결투에서 받는 피해가 준다. */
function takenMult(unit: BattleUnit, { bloodTraits: k }: Content["balance"]): number {
  return unit.bloodTrait === "fortress" ? k.fortress.duelTakenMult : 1;
}

function rowOf(cell: BattleUnit["cell"]): Row {
  const row = cell[0];
  if (row !== "F" && row !== "M" && row !== "B") {
    throw new Error(`bad cell ${cell}`);
  }
  return row;
}
