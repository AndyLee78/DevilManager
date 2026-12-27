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

/** T120: 권능(기획서 5.2, 데이터 명세 5.5). */

const content = loadContent();
const { powers: K } = content.balance;
const ALL: PowerId[] = ["dreadCry", "bloodPact", "shadowVeil", "dominion"];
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

const input = (uses = 1, over: Partial<BattleInput> = {}): BattleInput => ({
  a: army("a", "bulwark", { loaded: ALL, uses }),
  b: army("b", "wedge"),
  ...over,
});
const start = (i: BattleInput, seed = 1) => startBattle(i, content, createRng(seed));
const lane = (cell: CellId) => Number(cell.slice(1));
const of = <T extends BattleEvent["t"]>(s: BattleSession, t: T) =>
  s.events.filter((e): e is Extract<BattleEvent, { t: T }> => e.t === t);
const unit = (s: BattleSession, id: string) => s.units.find((u) => u.id === id)!;
/** 같은 시드로 한 라운드를 권능 없이, 권능과 함께 치른다. */
function pair(order: PowerOrder, i = input()) {
  const plain = stepRound(start(i));
  const used = stepRound(start(i), { powers: [order] });
  return { plain, used };
}

describe("쓰지 않으면 지금과 같다", () => {
  it("장전만 하거나 빈 지시를 주어도 이벤트까지 같고 결과에 칸이 생기지 않는다", () => {
    for (const seed of [1, 2, 3]) {
      const run = (i: BattleInput, orders: RoundOrders) => {
        const s = start(i, seed);
        while (!isFinished(s)) stepRound(s, orders);
        return finishBattle(s);
      };
      const bare = run({ a: army("a", "bulwark"), b: army("b", "wedge") }, {});
      expect(run(input(2), { powers: [] })).toEqual(bare);
      expect(bare).not.toHaveProperty("powersUsed");
    }
  });
});

describe("효과", () => {
  it("공포의 외침은 그 레인의 적 사기만 깎는다", () => {
    const i = input();
    const target = lane(i.b.units[0]!.cell);
    const { plain, used } = pair({ side: "a", power: "dreadCry", lane: target }, i);
    const before = start(i).units;
    const event = of(used, "power")[0]!;
    const hit = before.filter((u) => u.side === "b" && lane(u.cell) === target);
    expect(hit.length).toBeGreaterThan(0);
    expect(event.targets).toEqual(
      hit.map((u) => ({ unit: u.id, hp: u.hp, morale: u.morale - K.dreadCry.morale })),
    );
    expect(event.lanes).toEqual([target]);
    // 이탈이 없는 첫 라운드라 나머지는 그대로다.
    expect(of(plain, "out")).toEqual([]);
    for (const u of plain.units) {
      const drop = hit.some((h) => h.id === u.id) ? K.dreadCry.morale : 0;
      expect(unit(used, u.id).morale).toBeCloseTo(u.morale - drop, 9);
      expect(unit(used, u.id).hp).toBe(u.hp);
    }
  });

  it("사기가 0 이하가 된 적은 그 라운드에 싸우고, 사기 단계에서 이탈한다", () => {
    const s = start(input());
    const target = s.units.find((u) => u.side === "b" && u.cell[0] === "F")!;
    target.morale = K.dreadCry.morale;
    stepRound(s, { powers: [{ side: "a", power: "dreadCry", lane: lane(target.cell) }] });
    expect(target.alive).toBe(false);
    expect(of(s, "out").find((e) => e.unit === target.id)?.cause).toBe("morale");
    expect(of(s, "hit").some((e) => e.src === target.id)).toBe(true);
    s.finished = false;
    expect(finishBattle(s).outUnits.b).toContain(target.id);
  });

  it("핏빛 계약은 최대 체력의 비율만큼 채우고 최대를 넘지 않는다", () => {
    for (const [ratio, after] of [
      [0.4, 0.4 + K.bloodPact.hpRatio],
      [0.9, 1],
    ] as const) {
      const s = start(input());
      const u = unit(s, "a0");
      u.hp = u.maxHp * ratio;
      stepRound(s, { powers: [{ side: "a", power: "bloodPact", unitId: "a0" }] });
      const [event] = of(s, "power");
      expect(event!.targets).toHaveLength(1);
      expect(event!.targets[0]!.hp).toBeCloseTo(u.maxHp * after, 9);
    }
  });

  it("그림자 장막은 고른 레인과 이웃 레인의 적 후열 사격만, 그 라운드에만 줄인다", () => {
    const i = input();
    const { plain, used } = pair({ side: "a", power: "shadowVeil", lane: 4 }, i);
    expect(of(used, "power")[0]).toMatchObject({ lanes: [3, 4, 5], targets: [] });
    const [p, q] = [of(plain, "hit"), of(used, "hit")];
    expect(q.map((e) => [e.src, e.dst])).toEqual(p.map((e) => [e.src, e.dst]));
    let veiled = 0;
    p.forEach((e, n) => {
      const src = unit(plain, e.src);
      const covered = src.side === "b" && src.cell[0] === "B" && [3, 4, 5].includes(lane(src.cell));
      if (covered) veiled += 1;
      expect(q[n]!.amount).toBeCloseTo(e.amount * (covered ? K.shadowVeil.rangedMult : 1), 9);
    });
    expect(veiled).toBeGreaterThan(0);

    // 다음 라운드에는 남지 않는다: 같은 부대 상태에서 이어 치르면 권능 없는 라운드와 같다.
    const next = structuredClone({ ...used, content: undefined }) as unknown as BattleSession;
    next.content = used.content;
    next.input = { ...used.input, a: army("a", "bulwark") };
    stepRound(used);
    stepRound(next);
    expect(used.events).toEqual(next.events);
  });

  it("그림자 장막은 주도권 사격과 성문 피해에도 든다", () => {
    const i = input(1, { siege: { gateHp: 300, wall: 0, defenderThrMult: 1, gateDamageRatio: 1 } });
    const run = (orders: RoundOrders) => {
      const s = start(i);
      for (const u of s.units) u.initiative = true;
      return stepRound(s, orders);
    };
    const plain = run({});
    const used = run({ powers: [{ side: "a", power: "shadowVeil", lane: 4 }] });
    const shot = (s: BattleSession) =>
      of(s, "hit").filter(
        (e) =>
          e.phase === "initiativeFire" &&
          unit(s, e.src).side === "b" &&
          [3, 4, 5].includes(lane(unit(s, e.src).cell)),
      );
    expect(shot(plain).length).toBeGreaterThan(0);
    shot(plain).forEach((e, n) =>
      expect(shot(used)[n]!.amount).toBeCloseTo(e.amount * K.shadowVeil.rangedMult, 9),
    );
    expect(used.siege!.gateHp).toBeGreaterThan(plain.siege!.gateHp);
  });

  it("군림은 산 아군 모두의 사기를 올리고 하락은 막지 않는다(Q-065)", () => {
    const { plain, used } = pair({ side: "a", power: "dominion" });
    for (const u of plain.units) {
      const up = u.side === "a" ? K.dominion.morale : 0;
      expect(unit(used, u.id).morale).toBeCloseTo(u.morale + up, 9);
    }
    expect(of(used, "morale").some((e) => e.unit.startsWith("a"))).toBe(true);
  });

  it("교체로 들어온 부대에도 든다: 권능은 교체 뒤에 듣는다", () => {
    const i = input();
    i.a.reserves = [{ id: "r", troop: "shield", cell: "F1", ability: 70, cohesion: 60 }];
    const s = start(i);
    stepRound(s, {
      substitutions: [{ side: "a", outUnitId: "a0", inReserveId: "r" }],
      powers: [{ side: "a", power: "dominion" }],
    });
    const ids = of(s, "power")[0]!.targets.map((t) => t.unit);
    expect(ids).toContain("r");
    expect(ids).not.toContain("a0");
    const kinds = s.events.filter((e) => e.t !== "duel").map((e) => e.t);
    expect(kinds.slice(0, 3)).toEqual(["sub", "power", "phase"]);
  });

  it("b 진영이 써도 똑같이 상대에게 든다", () => {
    const i: BattleInput = {
      a: army("a", "bulwark"),
      b: army("b", "wedge", { loaded: ALL, uses: 1 }),
    };
    const s = stepRound(start(i), { powers: [{ side: "b", power: "dreadCry", lane: 4 }] });
    expect(of(s, "power")[0]!.targets.every((t) => t.unit.startsWith("a"))).toBe(true);
  });
});

describe("거절", () => {
  const cases: [string, PowerOrder, ArmyInput["powers"]][] = [
    ["notLoaded", { side: "a", power: "dominion" }, { loaded: ["dreadCry"], uses: 1 }],
    ["notLoaded", { side: "a", power: "dominion" }, undefined],
    ["noUsesLeft", { side: "a", power: "dominion" }, { loaded: ALL, uses: 0 }],
    ["invalidTarget", { side: "a", power: "dreadCry" }, { loaded: ALL, uses: 1 }],
    ["invalidTarget", { side: "a", power: "dreadCry", lane: 8 }, { loaded: ALL, uses: 1 }],
    ["invalidTarget", { side: "a", power: "dominion", lane: 1 }, { loaded: ALL, uses: 1 }],
    ["invalidTarget", { side: "a", power: "bloodPact", lane: 1 }, { loaded: ALL, uses: 1 }],
    ["unitMissing", { side: "a", power: "bloodPact", unitId: "b0" }, { loaded: ALL, uses: 1 }],
    ["unitUnhurt", { side: "a", power: "bloodPact", unitId: "a0" }, { loaded: ALL, uses: 1 }],
  ];
  it.each(cases)("%s: %o", (reason, order, powers) => {
    const i = input();
    if (powers === undefined) delete i.a.powers;
    else i.a.powers = powers;
    const s = start(i);
    for (const u of s.units) u.hp = u.maxHp;
    const plain = structuredClone(s.units);
    expect(powerError(s, order)).toBe(reason);
    expect(s.units).toEqual(plain);
    stepRound(s, { powers: [order] });
    expect(s.lastPowerFailures).toEqual([{ order, reason }]);
    expect(s.powersUsed).toEqual([]);
    expect(of(s, "power")).toEqual([]);
  });

  it("빈 레인과 쓰러진 부대", () => {
    const s = start(input());
    for (const u of s.units) if (u.side === "b" && lane(u.cell) === 4) u.alive = false;
    expect(powerError(s, { side: "a", power: "dreadCry", lane: 4 })).toBe("emptyLane");
    for (const u of s.units) if (u.side === "b" && u.cell[0] === "B") u.alive = false;
    expect(powerError(s, { side: "a", power: "shadowVeil", lane: 4 })).toBe("emptyLane");
    unit(s, "a0").alive = false;
    expect(powerError(s, { side: "a", power: "bloodPact", unitId: "a0" })).toBe("unitNotAlive");
  });

  it("거절된 지시는 횟수를 쓰지 않고, 같은 권능은 두 번 쓰지 못한다", () => {
    const s = start(input(2));
    const cry: PowerOrder = { side: "a", power: "dreadCry", lane: 4 };
    stepRound(s, { powers: [{ side: "a", power: "dreadCry", lane: 9 }] });
    expect(powerUsesLeft(s, "a")).toBe(2);
    stepRound(s, { powers: [cry, cry] });
    expect(s.lastPowerFailures.map((f) => f.reason)).toEqual(["alreadyUsed"]);
    expect(powerUsesLeft(s, "a")).toBe(1);
    stepRound(s, { powers: [{ side: "a", power: "dominion" }] });
    expect(powerUsesLeft(s, "a")).toBe(0);
    expect(powerError(s, { side: "a", power: "shadowVeil", lane: 4 })).toBe("noUsesLeft");
    s.finished = false;
    expect(finishBattle(s).powersUsed).toEqual([
      { ...cry, round: 2 },
      { side: "a", power: "dominion", round: 3 },
    ]);
  });
});

it("이벤트만으로 되살린 체력과 사기가 세션과 같다", () => {
  for (const seed of [1, 2, 3, 4]) {
    const s = start(input(4), seed);
    const seen = new Map(s.units.map((u) => [u.id, { hp: u.hp, morale: u.morale }]));
    const plan: PowerOrder[][] = [
      [{ side: "a", power: "shadowVeil", lane: 2 }],
      [{ side: "a", power: "bloodPact", unitId: "a0" }],
      [
        { side: "a", power: "dreadCry", lane: 4 },
        { side: "a", power: "dominion" },
      ],
    ];
    let from = s.events.length;
    while (!isFinished(s)) {
      stepRound(s, { powers: plan.shift() ?? [] });
      for (const e of s.events.slice(from)) {
        if (e.t === "power") {
          for (const t of e.targets) seen.set(t.unit, { hp: t.hp, morale: t.morale });
        } else if (e.t === "hit") seen.get(e.dst)!.hp -= e.amount;
        else if (e.t === "heal") seen.get(e.dst)!.hp += e.amount;
        else if (e.t === "morale") seen.get(e.unit)!.morale += e.delta;
      }
      from = s.events.length;
      for (const u of s.units) {
        expect(seen.get(u.id)!.hp).toBeCloseTo(u.hp, 6);
        expect(seen.get(u.id)!.morale).toBeCloseTo(u.morale, 6);
      }
    }
    expect(s.powersUsed.length).toBeGreaterThanOrEqual(3);
  }
});
