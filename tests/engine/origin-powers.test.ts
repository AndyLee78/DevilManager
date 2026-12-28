import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { powerError, powerUsesLeft } from "@engine/battle/powers";
import { finishBattle, isFinished, startBattle, stepRound } from "@engine/battle/simulate";
import type {
  ArmyInput,
  BattleEvent,
  BattleInput,
  BattleSession,
  CellId,
  PowerId,
  PowerOrder,
  RoundOrders,
  Side,
  TroopId,
} from "@engine/battle/types";
import { createRng } from "@engine/rng";

/** T126: 출신 권능 넷(기획서 5.1, 데이터 명세 5.5). */

const content = loadContent();
const { powers: K, duel: D } = content.balance;
const ORIGIN: PowerId[] = ["fireRain", "ironWall", "deception", "gale"];
type Tactic = keyof typeof content.tactics;

function army(side: Side, tactic: Tactic, powers?: ArmyInput["powers"]): ArmyInput {
  return {
    units: content.tactics[tactic].map((s, i) => ({
      id: `${side}${i}`,
      troop: s.troop as TroopId,
      cell: s.cell as CellId,
      ability: 70,
      cohesion: 60,
    })),
    ...(powers === undefined ? {} : { powers }),
  };
}
const input = (over: Partial<BattleInput> = {}, uses = 1): BattleInput => ({
  a: army("a", "bulwark", { loaded: ORIGIN, uses }),
  b: army("b", "wedge"),
  ...over,
});
const start = (i: BattleInput, seed = 1) => startBattle(i, content, createRng(seed));
const lane = (cell: CellId) => Number(cell.slice(1));
const of = <T extends BattleEvent["t"]>(s: BattleSession, t: T) =>
  s.events.filter((e): e is Extract<BattleEvent, { t: T }> => e.t === t);
const unit = (s: BattleSession, id: string) => s.units.find((u) => u.id === id)!;

/** 같은 시드로 한 라운드를 권능 없이, 권능과 함께 치르고 피해를 짝지어 견준다. */
function ratios(order: PowerOrder, i = input(), all = false) {
  const run = (orders: RoundOrders) => {
    const s = start(i);
    if (all) for (const u of s.units) u.initiative = true;
    return stepRound(s, orders);
  };
  const [plain, used] = [run({}), run({ powers: [order] })];
  expect(used.lastPowerFailures).toEqual([]);
  const [p, q] = [of(plain, "hit"), of(used, "hit")];
  expect(q.map((e) => [e.phase, e.src, e.dst])).toEqual(p.map((e) => [e.phase, e.src, e.dst]));
  const hits = p.map((e, n) => ({
    ...e,
    from: unit(plain, e.src),
    to: unit(plain, e.dst),
    ratio: q[n]!.amount / e.amount,
  }));
  return { plain, used, hits };
}

describe("한 라운드 동안 듣는 셋", () => {
  it("불비는 고른 레인의 아군 후열 사격만 올린다. 주도권 사격과 성문에도 든다", () => {
    const i: BattleInput = {
      a: army("a", "bulwark"),
      b: army("b", "wedge", { loaded: ORIGIN, uses: 1 }),
      siege: { gateHp: 900, wall: 0, defenderThrMult: 1, gateDamageRatio: 1 },
    };
    const at = lane(i.b.units.find((u) => u.cell[0] === "B")!.cell);
    const { plain, used, hits } = ratios({ side: "b", power: "fireRain", lane: at }, i, true);
    const boosted = hits.filter(
      (h) => h.from.side === "b" && h.from.cell[0] === "B" && lane(h.from.cell) === at,
    );
    expect(new Set(boosted.map((h) => h.phase))).toEqual(new Set(["initiativeFire", "rangedFire"]));
    for (const h of hits) {
      expect(h.ratio).toBeCloseTo(boosted.includes(h) ? K.fireRain.rangedMult : 1, 9);
    }
    expect(used.siege!.gateHp).toBeLessThan(plain.siege!.gateHp);
  });

  it("철벽은 고른 레인의 아군 전열이 받는 피해를 모두 줄인다", () => {
    const at = lane(input().a.units.find((u) => u.cell[0] === "F")!.cell);
    const { plain, hits } = ratios({ side: "a", power: "ironWall", lane: at });
    const front = plain.units.find((u) => u.side === "a" && u.cell === `F${at}`)!;
    expect(hits.some((h) => h.dst === front.id)).toBe(true);
    for (const h of hits) {
      expect(h.ratio).toBeCloseTo(h.dst === front.id ? K.ironWall.takenMult : 1, 9);
    }
  });

  it("질풍은 측면 레인의 아군 전열이 충돌에서 주는 피해만 올린다", () => {
    const i = input({ a: army("a", "wings", { loaded: ORIGIN, uses: 1 }) });
    const front = i.a.units.find((u) => u.cell[0] === "F" && [1, 2, 6, 7].includes(lane(u.cell)))!;
    const { hits } = ratios({ side: "a", power: "gale", lane: lane(front.cell) }, i);
    expect(hits.some((h) => h.src === front.id)).toBe(true);
    for (const h of hits) {
      expect(h.ratio).toBeCloseTo(h.src === front.id ? K.gale.chargeMult : 1, 9);
    }
  });

  it("다음 라운드에는 남지 않고, 이벤트에는 레인만 적힌다", () => {
    for (const power of ["fireRain", "ironWall", "gale"] as const) {
      const i = input({ a: army("a", "wings", { loaded: ORIGIN, uses: 1 }) });
      const s = start(i);
      const order = Array.from({ length: 7 }, (_, n) => ({
        side: "a" as const,
        power,
        lane: n + 1,
      })).find((o) => powerError(s, o) === undefined)!;
      stepRound(s, { powers: [order] });
      expect(of(s, "power")).toMatchObject([{ power, lanes: [order.lane], targets: [] }]);
      const next = structuredClone({ ...s, content: undefined }) as unknown as BattleSession;
      next.content = s.content;
      next.input = { ...s.input, a: army("a", "wings") };
      stepRound(s);
      stepRound(next);
      expect(s.events).toEqual(next.events);
    }
  });
});

describe("기만", () => {
  const overlaps = (s: BattleSession) => of(s, "duel").map((e) => e.cell);

  it("그 결투만 겨루지 않고 무승부가 된다. 무승부의 체력은 치르고 주도권과 기절은 없다", () => {
    // 힘이 다르면 무승부가 아닌 결투가 난다.
    const strong = army("b", "wedge");
    for (const u of strong.units) u.ability = 95;
    const plain = start(input({ b: strong }));
    const cells = overlaps(plain);
    expect(cells.length).toBeGreaterThan(1);
    const cell = cells.find((c) => of(plain, "duel").find((e) => e.cell === c)!.result !== "draw")!;
    const a = army("a", "bulwark", { loaded: ORIGIN, uses: 1, deceive: cell });
    const s = start(input({ a, b: strong }));
    expect(cell).toBeDefined();
    expect(overlaps(s)).toEqual(cells);
    for (const e of of(s, "duel")) {
      if (e.cell !== cell) {
        expect(e.exchanges.length).toBeGreaterThan(0);
        expect(e).not.toHaveProperty("deceived");
        continue;
      }
      expect(e).toMatchObject({ exchanges: [], result: "draw", rout: false, deceived: "a" });
      for (const id of [e.a, e.b]) {
        const [u, was] = [unit(s, id), unit(plain, id)];
        expect(u.hp).toBeCloseTo(u.maxHp * (1 - D.drawHpRatio), 9);
        expect([u.initiative, u.stunned]).toEqual([false, false]);
        expect(u.maxHp).toBe(was.maxHp);
      }
    }
    expect(s.duels.find((d) => d.cell === cell)).toEqual({ cell, result: "draw", rout: false });
  });

  it("횟수를 쓰고, 결투가 끝난 뒤에는 라운드 지시로 쓸 수 없다", () => {
    const cell = overlaps(start(input()))[0]!;
    const powers = { loaded: ORIGIN, uses: 2, deceive: cell };
    const s = start(input({ a: army("a", "bulwark", powers) }));
    expect(s.powersUsed).toEqual([{ side: "a", power: "deception", cell, round: 0 }]);
    expect(powerUsesLeft(s, "a")).toBe(1);
    const fresh = start(input({}, 2));
    const late: PowerOrder = { side: "a", power: "deception", cell };
    expect(powerError(fresh, late)).toBe("onlyBefore");
    stepRound(fresh, { powers: [late] });
    expect(fresh.lastPowerFailures).toEqual([{ order: late, reason: "onlyBefore" }]);
    expect(powerUsesLeft(fresh, "a")).toBe(2);
    while (!isFinished(s)) stepRound(s);
    expect(finishBattle(s).powersUsed).toHaveLength(1);
  });

  it("들을 수 없으면 까닭을 남기고, 권능이 없는 전투와 똑같이 싸운다", () => {
    const plain = start(input());
    const used = overlaps(plain);
    const empty = (["F1", "M1", "B1", "M4", "B4"] as CellId[]).find((c) => !used.includes(c))!;
    const cases: [string, NonNullable<ArmyInput["powers"]>][] = [
      ["noDuel", { loaded: ORIGIN, uses: 1, deceive: empty }],
      ["notLoaded", { loaded: ["gale"], uses: 1, deceive: used[0]! }],
      ["noUsesLeft", { loaded: ORIGIN, uses: 0, deceive: used[0]! }],
    ];
    for (const [reason, powers] of cases) {
      const s = start(input({ a: army("a", "bulwark", powers) }));
      expect(s.lastPowerFailures).toMatchObject([{ reason, order: { cell: powers.deceive } }]);
      expect(s.powersUsed).toEqual([]);
      expect(s.events).toEqual(plain.events);
      expect(s.units).toEqual(plain.units);
    }
  });
});

describe("거절", () => {
  it("가운데 레인의 질풍, 아군이 없는 레인, 엉뚱한 겨눔", () => {
    const s = start(input());
    const error = (o: Omit<PowerOrder, "side">) => powerError(s, { side: "a", ...o });
    for (const l of [3, 4, 5]) expect(error({ power: "gale", lane: l })).toBe("invalidTarget");
    for (const power of ["fireRain", "ironWall", "gale"] as const) {
      expect(error({ power })).toBe("invalidTarget");
      expect(error({ power, unitId: "a0" })).toBe("invalidTarget");
      expect(error({ power, lane: 1, cell: "F1" })).toBe("invalidTarget");
    }
    for (const u of s.units) if (u.side === "a") u.alive = false;
    expect(error({ power: "fireRain", lane: 4 })).toBe("noAlly");
    expect(error({ power: "ironWall", lane: 4 })).toBe("noAlly");
    expect(error({ power: "gale", lane: 2 })).toBe("noAlly");
  });
});
