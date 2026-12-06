import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { runRound } from "@engine/battle/round";
import { decideAfterRound, simulateBattle, startBattle, stepRound } from "@engine/battle/simulate";
import type {
  ArmyInput,
  BattleEvent,
  BattleInput,
  BattleUnit,
  CellId,
  RoundState,
  Side,
  SiegeOptions,
  SiegeState,
  StatBlock,
  TroopId,
} from "@engine/battle/types";
import { createRng } from "@engine/rng";

/** 3단계 T26 / 데이터 명세 9.2: 공성 전투. 무작위 폭 0으로 결정론 검사한다. */

const content = loadContent();
const siegeKeys = content.campaign.siege;

/** 무작위 폭 0. 치명은 각 부대 crit 0으로 끈다. */
const det = {
  ...content,
  balance: {
    ...content.balance,
    damage: { ...content.balance.damage, hitSpread: 0 },
    duel: { ...content.balance.duel, spread: 0 },
  },
};

function siegeOptions(over: Partial<SiegeOptions> = {}): SiegeOptions {
  return {
    gateHp: siegeKeys.gateHp.minor,
    wall: 20,
    defenderThrMult: siegeKeys.defenderThrMult,
    gateDamageRatio: siegeKeys.gateDamageRatio,
    ...over,
  };
}

function eff(over: Partial<StatBlock> = {}): StatBlock {
  return { hp: 100, def: 50, thr: 50, atk: 60, crit: 0, mind: 50, spd: 50, sup: 50, ...over };
}

function unit(
  id: string,
  side: Side,
  cell: CellId,
  troop: TroopId = "shield",
  cohesion = 50,
): BattleUnit {
  return {
    id,
    side,
    troop,
    cell,
    cohesion,
    eff: eff(),
    duelEff: eff(),
    maxHp: 10_000,
    hp: 10_000,
    morale: 100,
    alive: true,
    initiative: false,
    stunned: false,
    leadBonus: 0,
  };
}

function roundState(units: BattleUnit[], siege?: SiegeState): RoundState {
  return { round: 0, units, events: [], recordEvents: true, ...(siege ? { siege } : {}) };
}

type Hit = Extract<BattleEvent, { t: "hit" }>;
type Gate = Extract<BattleEvent, { t: "gate" }>;
const hitsOf = (events: BattleEvent[]) => events.filter((e): e is Hit => e.t === "hit");
const gatesOf = (events: BattleEvent[]) => events.filter((e): e is Gate => e.t === "gate");
const isFire = (h: Hit) => h.phase === "initiativeFire" || h.phase === "rangedFire";

describe("공성: 성문 피해", () => {
  it("성문 피해는 공격 측 후열 사격 계산 피해 × 0.25의 합이고, 우회 사격도 들어간다", () => {
    const units = [
      // 수비(a): 레인 3·4 전열, 레인 5 후열 궁대(수비 측 사격)
      unit("a-F3", "a", "F3"),
      unit("a-F4", "a", "F4"),
      unit("a-B5", "a", "B5", "archer"),
      // 공격(b): 레인 4 정면 사격, 레인 2 우회 사격(레인 2에 적이 없다)
      unit("b-B4", "b", "B4", "archer"),
      unit("b-B2", "b", "B2", "archer"),
      unit("b-F5", "b", "F5"),
    ];
    const siege: SiegeState = { wall: 20, gateDamageRatio: 0.25, gateHp: 100_000 };
    const state = roundState(units, siege);
    runRound(state, {}, det.balance, createRng(1));

    const bFire = hitsOf(state.events).filter((h) => isFire(h) && h.src.startsWith("b-"));
    expect(bFire.some((h) => h.bypass)).toBe(true);
    expect(bFire.some((h) => !h.bypass)).toBe(true);
    // 경감 전 피해 = 적용 피해 + 커버로 줄어든 몫.
    const expected = bFire.reduce((s, h) => s + (h.amount + h.covered) * 0.25, 0);
    expect(100_000 - siege.gateHp).toBeCloseTo(expected, 9);

    const gates = gatesOf(state.events);
    expect(gates).toHaveLength(bFire.length);
    expect(gates.every((g) => g.src.startsWith("b-"))).toBe(true);
    expect(gates.at(-1)!.gateHp).toBeCloseTo(siege.gateHp, 9);
  });

  it("수비 측 후열 사격은 성문에 들어가지 않는다", () => {
    const units = [
      unit("a-F4", "a", "F4"),
      unit("a-B4", "a", "B4", "archer"),
      unit("b-F4", "b", "F4"),
    ];
    const siege: SiegeState = { wall: 20, gateDamageRatio: 0.25, gateHp: 300 };
    const state = roundState(units, siege);
    runRound(state, {}, det.balance, createRng(1));
    expect(hitsOf(state.events).some((h) => isFire(h) && h.src === "a-B4")).toBe(true);
    expect(gatesOf(state.events)).toHaveLength(0);
    expect(siege.gateHp).toBe(300);
  });
});

describe("공성: 성벽", () => {
  /** 레인 2 궁대가 레인 3 수비 전열을 우회 사격한다. 이웃(레인 4)의 연대로 커버가 정해진다. */
  function bypassCoverRatio(neighborCohesion: number, wall: number | undefined): number {
    const units = [
      unit("a-F3", "a", "F3"),
      unit("a-F4", "a", "F4", "shield", neighborCohesion),
      unit("b-B2", "b", "B2", "archer"),
    ];
    const siege: SiegeState | undefined =
      wall === undefined ? undefined : { wall, gateDamageRatio: 0.25, gateHp: 100_000 };
    const state = roundState(units, siege);
    runRound(state, {}, det.balance, createRng(1));
    const hit = hitsOf(state.events).find((h) => h.src === "b-B2" && h.dst === "a-F3")!;
    expect(hit.bypass).toBe(true);
    return hit.covered / (hit.amount + hit.covered);
  }

  it("성벽 20이면 연대 커버에 더해 20%p 더 준다", () => {
    const { coverDivisor } = content.balance.cohesion;
    const base = 50 / coverDivisor;
    expect(bypassCoverRatio(50, undefined)).toBeCloseTo(base, 9);
    expect(bypassCoverRatio(50, 20)).toBeCloseTo(base + 0.2, 9);
  });

  it("경감은 상한 0.5를 넘지 않는다", () => {
    const { coverCap } = content.balance.cohesion;
    expect(coverCap).toBe(0.5);
    expect(bypassCoverRatio(100, 20)).toBeCloseTo(coverCap, 9);
  });

  it("공격 측이 받는 우회 피해에는 성벽이 없다", () => {
    const units = [
      unit("b-F3", "b", "F3"),
      unit("b-F4", "b", "F4"),
      unit("a-B2", "a", "B2", "archer"),
    ];
    const state = roundState(units, { wall: 20, gateDamageRatio: 0.25, gateHp: 1000 });
    runRound(state, {}, det.balance, createRng(1));
    const hit = hitsOf(state.events).find((h) => h.src === "a-B2" && h.dst === "b-F3")!;
    const ratio = hit.covered / (hit.amount + hit.covered);
    expect(ratio).toBeCloseTo(50 / content.balance.cohesion.coverDivisor, 9);
  });
});

/** 세 전술 편성의 군대. */
function army(side: Side, tactic: "bulwark" | "wedge" | "wings", ability = 55): ArmyInput {
  return {
    units: content.tactics[tactic].map((slot, i) => ({
      id: `${side}${i}`,
      troop: slot.troop as TroopId,
      cell: slot.cell as CellId,
      ability,
      cohesion: 40,
    })),
    reserves: [{ id: `${side}-r`, troop: "shield", cell: "F1", ability, cohesion: 40 }],
  };
}

describe("공성: 수비 전열 위협", () => {
  it("수비 전열의 eff.thr는 1.1배이고, 중열·후열과 공격 측은 그대로다", () => {
    const input = (siege?: SiegeOptions): BattleInput => ({
      a: army("a", "bulwark"),
      b: army("b", "wedge"),
      ...(siege ? { siege } : {}),
    });
    const plain = startBattle(input(), det, createRng(3));
    const sieged = startBattle(input(siegeOptions()), det, createRng(3));
    for (const [i, p] of plain.units.entries()) {
      const s = sieged.units[i]!;
      const mult = p.side === "a" && p.cell[0] === "F" ? siegeKeys.defenderThrMult : 1;
      expect(s.eff.thr).toBeCloseTo(p.eff.thr * mult, 9);
      expect(s.eff.atk).toBe(p.eff.atk);
    }
    expect(plain.units.some((u) => u.side === "a" && u.cell[0] === "F")).toBe(true);
  });

  it("교체로 전열에 들어온 수비 부대도 1.1배다", () => {
    const run = (siege?: SiegeOptions) => {
      const session = startBattle(
        { a: army("a", "bulwark"), b: army("b", "wedge"), ...(siege ? { siege } : {}) },
        det,
        createRng(3),
      );
      const front = session.units.find((u) => u.side === "a" && u.cell[0] === "F")!;
      stepRound(session, {
        substitutions: [{ side: "a", outUnitId: front.id, inReserveId: "a-r" }],
      });
      return session.units.find((u) => u.id === "a-r")!;
    };
    const plain = run();
    const sieged = run(siegeOptions());
    expect(plain.cell[0]).toBe("F");
    expect(sieged.eff.thr).toBeCloseTo(plain.eff.thr * siegeKeys.defenderThrMult, 9);
  });
});

describe("공성: 승패", () => {
  it("성문이 0이 된 라운드에 공격 측이 gateBroken으로 이긴다", () => {
    const result = simulateBattle(
      { a: army("a", "bulwark"), b: army("b", "wedge"), siege: siegeOptions({ gateHp: 1 }) },
      det,
      createRng(5),
    );
    expect(result.winner).toBe("b");
    expect(result.reason).toBe("gateBroken");
    expect(result.endRound).toBe(1);
  });

  it("같은 라운드에 패주 조건이 겹쳐도 gateBroken이다", () => {
    const session = startBattle(
      { a: army("a", "bulwark"), b: army("b", "wedge"), siege: siegeOptions() },
      det,
      createRng(5),
    );
    // 공격 측(b)이 패주할 만큼 쓰러졌고, 성문도 0이다.
    for (const u of session.units.filter((x) => x.side === "b").slice(0, 8)) u.alive = false;
    session.siege!.gateHp = 0;
    expect(decideAfterRound(session)).toMatchObject({ winner: "b", reason: "gateBroken" });
    // 성문이 남아 있으면 패주로 수비가 이긴다.
    session.siege!.gateHp = 1;
    expect(decideAfterRound(session)).toMatchObject({ winner: "a", reason: "rout" });
  });

  it("8라운드가 끝나면 다른 판정 없이 수비 측이 siegeHeld로 이긴다", () => {
    // 아무도 피해를 주지 않게 해 8라운드를 채운다. 공격 측 전열이 더 넓어도 수비가 이긴다.
    const quiet = {
      ...det,
      balance: {
        ...det.balance,
        damage: { ...det.balance.damage, k: 0 },
        duel: { ...det.balance.duel, k: 0 },
        middle: { ...det.balance.middle, attackMult: 0, healK: 0 },
        morale: { ...det.balance.morale, k: 0, sameLaneOut: 0, generalFallAdjacent: 0 },
      },
    };
    const input: BattleInput = {
      a: { units: army("a", "wedge").units.filter((u) => u.cell !== "F1" && u.cell !== "F7") },
      b: army("b", "bulwark"),
      siege: siegeOptions({ gateHp: 1_000_000 }),
    };
    const plain = simulateBattle({ a: input.a, b: input.b }, quiet, createRng(1));
    expect(plain.winner).toBe("b");
    const result = simulateBattle(input, quiet, createRng(1));
    expect(result.endRound).toBe(content.balance.outcome.maxRounds);
    expect(result.winner).toBe("a");
    expect(result.reason).toBe("siegeHeld");
  });

  it("공성 옵션이 없으면 결과가 이전과 같다", () => {
    const input: BattleInput = { a: army("a", "bulwark"), b: army("b", "wings") };
    const a = simulateBattle(input, content, createRng(11));
    const b = simulateBattle({ ...input }, content, createRng(11));
    expect(b).toEqual(a);
    expect(a.events.some((e) => e.t === "gate")).toBe(false);
  });
});
