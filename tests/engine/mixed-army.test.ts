import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { expectedDuel } from "@engine/battle/duel";
import { routLimits, routWinner, shouldStopForEqualRout } from "@engine/battle/outcome";
import { coverRatio, runRound } from "@engine/battle/round";
import { simulateBattle, startBattle, stepRound } from "@engine/battle/simulate";
import type {
  ArmyInput,
  BattleEvent,
  BattleInput,
  BattleUnit,
  CellId,
  Side,
  TroopId,
  UnitInput,
} from "@engine/battle/types";
import { createRng } from "@engine/rng";

/** T113: 섞인 군대와 소수 정예(데이터 명세 9.2.1). */

const content = loadContent();
const { balance } = content;
type Tactic = keyof typeof content.tactics;

function army(side: Side, tactic: Tactic, each: (i: number) => Partial<UnitInput> = () => ({})) {
  return {
    units: content.tactics[tactic].map((s, i) => ({
      id: `${side}${i}`,
      troop: s.troop as TroopId,
      cell: s.cell as CellId,
      ability: 70,
      cohesion: 60,
      ...each(i),
    })),
  } satisfies ArmyInput;
}

function bare(id: string, side: Side, cell: CellId, over: Partial<BattleUnit> = {}): BattleUnit {
  const eff = { hp: 100, def: 50, thr: 50, atk: 60, crit: 0, mind: 50, spd: 50, sup: 50 };
  return {
    id,
    side,
    troop: cell.startsWith("B") ? "archer" : "shield",
    cell,
    cohesion: 60,
    eff,
    duelEff: { ...eff },
    maxHp: 10_000,
    hp: 10_000,
    morale: 100,
    alive: true,
    initiative: false,
    stunned: false,
    leadBonus: 0,
    ...over,
  };
}

const field = (a: number, b: number) => [
  ...Array.from({ length: a }, (_, i) => bare(`a${i}`, "a", `F${(i % 7) + 1}` as CellId)),
  ...Array.from({ length: b }, (_, i) => bare(`b${i}`, "b", `F${(i % 7) + 1}` as CellId)),
];

describe("비워 두거나 기본값이면 지금과 같다", () => {
  const run = (input: BattleInput, seed: number) => simulateBattle(input, content, createRng(seed));

  it("배율 1, 기준 4, 나라 이름만 붙인 전투가 이벤트까지 같다", () => {
    for (const [a, b] of [
      ["bulwark", "wings"],
      ["wedge", "bulwark"],
      ["wings", "wedge"],
    ] as const) {
      for (let seed = 1; seed <= 8; seed += 1) {
        const plain = run({ a: army("a", a), b: army("b", b) }, seed);
        const tag = (i: number) => ({ origin: `n${i % 3}`, duelDamageMult: 1 });
        const same = { foreignCoverMult: 1, routAtOrBelow: balance.outcome.routAtOrBelow };
        expect(
          run({ a: { ...army("a", a, tag), ...same }, b: { ...army("b", b, tag), ...same } }, seed),
        ).toEqual(plain);
      }
    }
  });
});

describe("섞인 군대의 연대 커버", () => {
  /** b의 후열이 빈 레인 4에서 옆 레인의 a를 우회로 쏜다. 돌려주는 값은 그 사격의 커버 비율이다. */
  function cover(origins: [string?, string?, string?], mult?: number): number {
    const tag = (o?: string) => (o === undefined ? {} : { origin: o });
    const units = [
      bare("dst", "a", "F3", tag(origins[0])),
      bare("n1", "a", "F2", tag(origins[1])),
      bare("n2", "a", "M2", tag(origins[2])),
      bare("shot", "b", "B4"),
    ];
    const state = {
      round: 0,
      units,
      events: [] as BattleEvent[],
      recordEvents: true,
      ...(mult === undefined ? {} : { foreignCoverMult: { a: mult } }),
    };
    runRound(state, {}, balance, createRng(1));
    const hit = state.events.find((e) => e.t === "hit" && e.src === "shot" && e.bypass);
    if (hit?.t !== "hit") throw new Error("우회 사격이 없다");
    expect(hit.dst).toBe("dst");
    return hit.covered / (hit.covered + hit.amount);
  }

  it("나라가 다른 이웃의 연대는 절반만, 같은 나라는 그대로 센다", () => {
    expect(cover(["x", "x", "x"], 0.5)).toBeCloseTo(coverRatio([60, 60], balance), 10);
    expect(cover(["x", "x", "y"], 0.5)).toBeCloseTo(coverRatio([60, 30], balance), 10);
    expect(cover(["x", "y", "z"], 0.5)).toBeCloseTo(coverRatio([30, 30], balance), 10);
    expect(coverRatio([30, 30], balance)).toBeLessThan(coverRatio([60, 60], balance));
  });

  it("배율이 없으면 나라가 달라도 그대로다", () => {
    expect(cover(["x", "y", "z"])).toBeCloseTo(coverRatio([60, 60], balance), 10);
  });

  it("군대 입력의 배율이 전투에 닿고, 준 진영만 덜 막는다", () => {
    const covered = (mult?: number) => {
      // 가운데 레인을 비워 상대의 궁대가 옆 레인으로 우회해 쏘게 한다.
      const open = army("a", "bulwark", (i) => ({ origin: `n${i % 3}` }));
      const mixed = { units: open.units.filter((u) => !u.cell.endsWith("4")) };
      const archer: UnitInput = {
        id: "b-shot",
        troop: "archer",
        cell: "B4",
        ability: 70,
        cohesion: 60,
      };
      const sum = { a: 0, b: 0 };
      for (let seed = 1; seed <= 10; seed += 1) {
        const s = startBattle(
          {
            a: { ...mixed, ...(mult === undefined ? {} : { foreignCoverMult: mult }) },
            b: { units: [...army("b", "bulwark").units.filter((u) => u.cell !== "B4"), archer] },
          },
          content,
          createRng(seed),
        );
        // 첫 라운드의 우회 사격은 두 경우가 같은 난수를 쓴다.
        stepRound(s);
        for (const e of s.events) {
          if (e.t === "hit") sum[e.dst.startsWith("a") ? "a" : "b"] += e.covered;
        }
      }
      return sum;
    };
    const full = covered();
    const half = covered(0.5);
    expect(half.a).toBeGreaterThan(0);
    expect(half.a).toBeLessThan(full.a);
    expect(half.b).toBeCloseTo(full.b, 6);
  });
});

describe("진영마다 다른 패주 기준", () => {
  const limits = { a: 4, b: 2 };

  it("군대에 없으면 balance의 값이다", () => {
    expect(routLimits({ a: {}, b: { routAtOrBelow: 2 } }, balance)).toEqual({
      a: balance.outcome.routAtOrBelow,
      b: 2,
    });
  });

  it.each([
    [11, 3, undefined],
    [11, 2, "a"],
    [5, 6, undefined],
    // 남은 수가 더 많아도 제 기준 아래로 준 쪽이 진다.
    [4, 3, "b"],
    [3, 3, "b"],
    [4, 2, "a"],
    [1, 2, "b"],
  ] as const)("내 부대 %i, 용사 %i명이면 승자는 %s", (a, b, winner) => {
    const units = field(a, b);
    const got = routWinner(units, balance, limits);
    expect(got?.winner).toBe(winner);
    if (winner !== undefined) expect(got?.reason).toBe("rout");
    expect(shouldStopForEqualRout(units, balance, limits)).toBe(false);
  });

  it("둘 다 기준 이하이면서 동수면 늦은 판정으로 넘긴다", () => {
    const units = field(2, 2);
    expect(routWinner(units, balance, limits)).toBeUndefined();
    expect(shouldStopForEqualRout(units, balance, limits)).toBe(true);
  });

  it("네 명으로 시작한 군대가 첫 라운드에 바로 패주하지 않는다", () => {
    const few = { units: army("b", "wings", () => ({ ability: 95 })).units.slice(0, 4) };
    const first = (extra: Partial<ArmyInput>) => {
      const s = startBattle(
        { a: army("a", "bulwark"), b: { ...few, ...extra } },
        content,
        createRng(1),
      );
      stepRound(s);
      return s;
    };
    expect(first({}).finished).toBe(true);
    const s = first({ routAtOrBelow: 2 });
    expect(s.units.filter((u) => u.side === "b" && u.alive).length).toBeGreaterThan(2);
    expect(s.finished).toBe(false);
  });
});

describe("결투 피해 배율", () => {
  const last = (e: BattleEvent) => (e.t === "duel" ? e.exchanges[0]! : { aHp: 0, bHp: 0 });

  it("주는 피해만 1.5배가 된다", () => {
    const first = (mult?: number) => {
      const s = startBattle(
        {
          a: { units: army("a", "bulwark").units.slice(0, 1) },
          b: {
            units: army("b", "bulwark", () =>
              mult === undefined ? {} : { duelDamageMult: mult },
            ).units.slice(0, 1),
          },
        },
        content,
        createRng(3),
      );
      return last(s.events.find((e) => e.t === "duel")!);
    };
    const plain = first();
    const strong = first(1.5);
    expect(100 - strong.aHp).toBeCloseTo((100 - plain.aHp) * 1.5, 8);
    expect(strong.bHp).toBeCloseTo(plain.bHp, 8);
  });

  it("비길 결투를 이기게 하고, 배치 화면의 예상도 같은 배율을 쓴다", () => {
    const a = bare("a", "a", "F4");
    const b = bare("b", "b", "F4");
    expect(expectedDuel(a, b, balance).result).toBe("draw");
    expect(expectedDuel(a, { ...b, duelDamageMult: 1.5 }, balance).result).toBe("bWin");
    expect(expectedDuel({ ...a, duelDamageMult: 1.5 }, b, balance).result).toBe("aWin");
  });
});

describe("교체로 들어온 부대", () => {
  it("나라와 결투 배율을 그대로 지닌다", () => {
    const s = startBattle(
      {
        a: {
          ...army("a", "bulwark"),
          reserves: [
            {
              id: "r",
              troop: "shield",
              cell: "F1",
              ability: 70,
              cohesion: 60,
              origin: "bern",
              duelDamageMult: 1.5,
            },
          ],
        },
        b: army("b", "wedge"),
      },
      content,
      createRng(1),
    );
    stepRound(s, { substitutions: [{ side: "a", outUnitId: "a0", inReserveId: "r" }] });
    expect(s.units.find((u) => u.id === "r")).toMatchObject({
      origin: "bern",
      duelDamageMult: 1.5,
    });
  });
});

describe("체력 배율(T117 용사)", () => {
  it("최대 체력에만 곱하고, 없으면 1과 같다", () => {
    const at = (hpMult?: number) => {
      const a = army("a", "bulwark");
      const units = a.units.map((u, i) => (i === 0 && hpMult !== undefined ? { ...u, hpMult } : u));
      return startBattle({ a: { ...a, units }, b: army("b", "wedge") }, content, createRng(1));
    };
    const plain = at().units;
    const twice = at(2).units;
    expect(at(1).units).toEqual(plain);
    expect(twice[0]!.maxHp).toBeCloseTo(plain[0]!.maxHp * 2);
    expect(twice[0]!.hp).toBeCloseTo(plain[0]!.hp * 2);
    expect({ ...twice[0]!, hp: 0, maxHp: 0 }).toEqual({ ...plain[0]!, hp: 0, maxHp: 0 });
    expect(twice.slice(1)).toEqual(plain.slice(1));
  });
});
