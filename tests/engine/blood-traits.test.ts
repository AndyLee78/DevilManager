import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { startBattle, stepRound } from "@engine/battle/simulate";
import type {
  ArmyInput,
  BattleEvent,
  BattleInput,
  BattleSession,
  BloodTrait,
  CellId,
  PowerId,
  PowerOrder,
  Side,
  TroopId,
} from "@engine/battle/types";
import { createRng } from "@engine/rng";

/** T145: 깨어난 혈통 특성 넷의 전투 효과(기획서 16.1, 데이터 명세 5.6). */

const content = loadContent();
const { bloodTraits: T, powers: K, duel: D, damage: DMG } = content.balance;

type Tactic = keyof typeof content.tactics;
/** 모든 부대를 장군이 이끈다. traits의 칸에 선 장군만 특성을 지닌다. */
function army(side: Side, tactic: Tactic, traits: Partial<Record<CellId, BloodTrait>> = {}) {
  return {
    units: content.tactics[tactic].map((s, i) => {
      const cell = s.cell as CellId;
      const bloodTrait = traits[cell];
      return {
        id: `${side}${i}`,
        troop: s.troop as TroopId,
        cell,
        ability: 70,
        cohesion: 60,
        general: {
          id: `g-${side}${i}`,
          ability: 70,
          ...(bloodTrait === undefined ? {} : { bloodTrait }),
        },
      };
    }),
  } satisfies ArmyInput;
}
const start = (i: BattleInput, seed = 1) => startBattle(i, content, createRng(seed));
const of = <E extends BattleEvent["t"]>(s: BattleSession, t: E) =>
  s.events.filter((e): e is Extract<BattleEvent, { t: E }> => e.t === t);
const cellsOf = (row: string, tactic: Tactic = "bulwark") =>
  content.tactics[tactic].map((s) => s.cell as CellId).filter((c) => c[0] === row);
const every = (cells: CellId[], trait: BloodTrait) =>
  Object.fromEntries(cells.map((c) => [c, trait]));
const lane = (cell: CellId) => Number(cell.slice(1));

/** 특성이 있을 때와 없을 때의 한 라운드. 첫 라운드의 난수는 같다. */
function pair(trait: Partial<Record<CellId, BloodTrait>>, order?: PowerOrder, all = false) {
  const powers = order === undefined ? undefined : { loaded: [order.power], uses: 1 };
  const run = (traits: Partial<Record<CellId, BloodTrait>>) => {
    const s = start({
      a: { ...army("a", "bulwark", traits), ...(powers === undefined ? {} : { powers }) },
      b: army("b", "wedge"),
    });
    if (all) for (const u of s.units) u.initiative = true;
    for (const u of s.units) u.hp = u.maxHp / 2;
    const before = s.units.map((u) => ({ ...u }));
    stepRound(s, order === undefined ? {} : { powers: [order] });
    expect(s.lastPowerFailures).toEqual([]);
    return { s, before };
  };
  return { plain: run({}), blood: run(trait) };
}

function hitRatios(plain: BattleSession, blood: BattleSession) {
  const [p, q] = [of(plain, "hit"), of(blood, "hit")];
  expect(q.map((e) => [e.phase, e.src, e.dst])).toEqual(p.map((e) => [e.phase, e.src, e.dst]));
  const unit = (id: string) => plain.units.find((u) => u.id === id)!;
  return p.map((e, i) => ({
    ...e,
    from: unit(e.src),
    to: unit(e.dst),
    ratio: q[i]!.amount / e.amount,
  }));
}

describe("창성: 치명 확률", () => {
  it("이끄는 후열 부대의 치명 확률만 +5%p다", () => {
    const [mine, other] = cellsOf("B") as [CellId, CellId];
    const n = 4000;
    const count = (traits: Partial<Record<CellId, BloodTrait>>) => {
      const crits = { mine: 0, other: 0 };
      for (let seed = 1; seed <= n; seed += 1) {
        const s = start({ a: army("a", "bulwark", traits), b: army("b", "wedge") }, seed);
        stepRound(s);
        for (const e of of(s, "hit")) {
          if (e.phase !== "rangedFire" || !e.crit) continue;
          const cell = s.units.find((u) => u.id === e.src)!;
          if (cell.side === "a" && cell.cell === mine) crits.mine += 1;
          if (cell.side === "a" && cell.cell === other) crits.other += 1;
        }
      }
      return crits;
    };
    const [plain, blood] = [count({}), count({ [mine]: "spear" })];
    // 짝지은 난수라 늘어난 몫의 표준 오차는 sqrt(0.05×0.95/n) ≈ 0.35%p다.
    expect((blood.mine - plain.mine) / n).toBeGreaterThan(T.spear.critChance - 0.015);
    expect((blood.mine - plain.mine) / n).toBeLessThan(T.spear.critChance + 0.015);
    expect(blood.other).toBe(plain.other);
  }, 60_000);

  it("전열과 중열에는 치명타가 없어 듣지 않는다", () => {
    const { plain, blood } = pair(every([...cellsOf("F"), ...cellsOf("M")], "spear"));
    expect(blood.s.events).toEqual(plain.s.events);
  });
});

describe("성채: 결투에서 받는 피해", () => {
  it("받는 피해만 10% 준다. 주는 피해는 그대로다", () => {
    const run = (traits: Partial<Record<CellId, BloodTrait>>) =>
      of(start({ a: army("a", "bulwark", traits), b: army("b", "wedge") }), "duel");
    const plain = run({});
    expect(plain.length).toBeGreaterThan(0);
    const cell = plain[0]!.cell;
    const blood = run({ [cell]: "fortress" });
    const [p, q] = [plain[0]!.exchanges[0]!, blood[0]!.exchanges[0]!];
    expect(100 - q.aHp).toBeCloseTo((100 - p.aHp) * T.fortress.duelTakenMult, 9);
    expect(q.bHp).toBe(p.bHp);
  });

  it("상대의 결투 피해 배율과 곱한다. 라운드의 피해에는 들지 않는다", () => {
    const run = (trait: boolean) => {
      const b = army("b", "wedge");
      const cell = b.units.find((u) => cellsOf("F").includes(u.cell))!.cell;
      const a = army("a", "bulwark", trait ? { [cell]: "fortress" } : {});
      const foe = b.units.map((u) => ({ ...u, duelDamageMult: 1.5 }));
      const s = start({ a, b: { units: foe } });
      return of(s, "duel").find((e) => e.cell === cell)!.exchanges[0]!;
    };
    expect(100 - run(true).aHp).toBeCloseTo((100 - run(false).aHp) * T.fortress.duelTakenMult, 9);
  });
});

describe("기마: 돌격 피해", () => {
  const front = cellsOf("F")[0]!;
  it("이끄는 전열 부대가 전열 충돌에서 주는 피해만 15% 는다", () => {
    const { plain, blood } = pair({ [front]: "riding" });
    const hits = hitRatios(plain.s, blood.s);
    const mine = hits.filter((h) => h.from.side === "a" && h.from.cell === front);
    expect(mine.length).toBeGreaterThan(0);
    for (const h of hits) {
      expect(h.ratio).toBeCloseTo(mine.includes(h) ? T.riding.chargeMult : 1, 9);
    }
  });

  it("중열과 후열에 서면 듣지 않는다", () => {
    const { plain, blood } = pair(every([...cellsOf("M"), ...cellsOf("B")], "riding"));
    expect(blood.s.events).toEqual(plain.s.events);
  });

  it("주도권, 질풍, 피해 배율과 모두 곱한다", () => {
    const flank = cellsOf("F").find((c) => [1, 2, 6, 7].includes(lane(c)))!;
    const run = (full: boolean) => {
      const a = army("a", "bulwark", full ? { [flank]: "riding" } : {});
      const s = start({
        a: {
          units: a.units.map((u) => (full && u.cell === flank ? { ...u, damageMult: 1.1 } : u)),
          powers: { loaded: ["gale"], uses: 1 },
        },
        b: army("b", "wedge"),
      });
      const u = s.units.find((x) => x.side === "a" && x.cell === flank)!;
      u.initiative = full;
      for (const x of s.units) x.stunned = false;
      stepRound(s, full ? { powers: [{ side: "a", power: "gale", lane: lane(flank) }] } : {});
      return of(s, "hit").find((e) => e.phase === "frontClash" && e.src === u.id)!.amount;
    };
    expect(run(true) / run(false)).toBeCloseTo(
      (1 + D.initiativeBonus) * K.gale.chargeMult * T.riding.chargeMult * 1.1,
      6,
    );
  });
});

describe("비술: 그 레인의 권능", () => {
  const middle = cellsOf("M")[0]!;
  const at = lane(middle);
  const strong = T.arcana.powerMult;

  it("공포의 외침은 비술 장군의 레인에 쓸 때만 세진다", () => {
    for (const [target, mult] of [
      [at, strong],
      [at === 4 ? 3 : 4, 1],
    ] as const) {
      const { blood } = pair(
        { [middle]: "arcana" },
        { side: "a", power: "dreadCry", lane: target },
      );
      const [e] = of(blood.s, "power");
      expect(e!.targets.length).toBeGreaterThan(0);
      for (const x of e!.targets) {
        const was = blood.before.find((u) => u.id === x.unit)!.morale;
        expect(was - x.morale).toBeCloseTo(K.dreadCry.morale * mult, 9);
      }
    }
  });

  it("군림은 비술 장군의 레인에 선 아군에게만, 핏빛 계약은 그 레인의 부대에 세진다", () => {
    const { blood } = pair({ [middle]: "arcana" }, { side: "a", power: "dominion" });
    for (const x of of(blood.s, "power")[0]!.targets) {
      const was = blood.before.find((u) => u.id === x.unit)!;
      const mult = lane(was.cell) === at ? strong : 1;
      expect(x.morale - was.morale).toBeCloseTo(K.dominion.morale * mult, 9);
    }
    const unitId = blood.before.find((u) => u.side === "a" && u.cell === middle)!.id;
    const pact = pair({ [middle]: "arcana" }, { side: "a", power: "bloodPact", unitId }).blood;
    const was = pact.before.find((u) => u.id === unitId)!;
    expect(of(pact.s, "power")[0]!.targets[0]!.hp - was.hp).toBeCloseTo(
      was.maxHp * K.bloodPact.hpRatio * strong,
      6,
    );
  });

  it.each([
    ["fireRain", K.fireRain.rangedMult],
    ["ironWall", K.ironWall.takenMult],
    ["gale", K.gale.chargeMult],
  ] as const)("%s의 세기가 20퍼센트 커진다", (power: PowerId, mult) => {
    // 모든 레인에 비술 장군을 세우고, 듣는 레인을 찾아 쓴다.
    const traits = every([...cellsOf("F"), ...cellsOf("M"), ...cellsOf("B")], "arcana");
    let checked = 0;
    for (const l of [1, 2, 3, 4, 5, 6, 7]) {
      const run = (t: typeof traits, use: boolean) => {
        const s = start({
          a: { ...army("a", "bulwark", t), powers: { loaded: [power], uses: 1 } },
          b: army("b", "wedge"),
        });
        for (const u of s.units) u.stunned = false;
        return stepRound(s, use ? { powers: [{ side: "a", power, lane: l }] } : {});
      };
      const used = run(traits, true);
      if (used.lastPowerFailures.length > 0) continue;
      const expected = 1 + (mult - 1) * strong;
      for (const h of hitRatios(run({}, false), used)) {
        if (Math.abs(h.ratio - 1) < 1e-9) continue;
        expect(h.ratio).toBeCloseTo(expected, 9);
        checked += 1;
      }
    }
    expect(checked).toBeGreaterThan(0);
  });

  it("장막은 비술 장군의 레인만 더 어두워지고 이웃 레인은 그대로다", () => {
    const { plain, blood } = pair(
      { [middle]: "arcana" },
      { side: "a", power: "shadowVeil", lane: at },
    );
    const shots = hitRatios(plain.s, blood.s).filter((h) => h.from.side === "b");
    for (const h of shots.filter((x) => x.from.cell[0] === "B")) {
      const more = (1 + (K.shadowVeil.rangedMult - 1) * strong) / K.shadowVeil.rangedMult;
      expect(h.ratio).toBeCloseTo(lane(h.from.cell) === at ? more : 1, 9);
    }
  });

  it("적의 권능과 권능 없는 전투에는 듣지 않는다. 쓰러진 뒤에도 듣지 않는다", () => {
    const none = pair({ [middle]: "arcana" });
    expect(none.blood.s.events).toEqual(none.plain.s.events);
    const run = (trait: boolean, fallen: boolean) => {
      const s = start({
        a: {
          ...army("a", "bulwark", trait ? { [middle]: "arcana" } : {}),
          powers: { loaded: ["dreadCry"], uses: 1 },
        },
        b: { ...army("b", "wedge"), powers: { loaded: ["dreadCry"], uses: 1 } },
      });
      if (fallen) s.units.find((u) => u.side === "a" && u.cell === middle)!.alive = false;
      const side = fallen ? "a" : "b";
      stepRound(s, { powers: [{ side, power: "dreadCry", lane: at }] });
      expect(s.lastPowerFailures).toEqual([]);
      return s.events;
    };
    expect(run(true, false)).toEqual(run(false, false));
    expect(run(true, true)).toEqual(run(false, true));
  });
});

describe("장군이 이끄는 부대에만", () => {
  it("교체로 들어온 부대의 장군도 특성을 가져온다", () => {
    const a = army("a", "bulwark");
    const reserve = {
      id: "r",
      troop: "shield" as TroopId,
      cell: "F1" as CellId,
      ability: 70,
      cohesion: 60,
      general: { id: "gr", ability: 70, bloodTrait: "riding" as const },
    };
    const s = start({ a: { ...a, reserves: [reserve] }, b: army("b", "wedge") });
    stepRound(s, { substitutions: [{ side: "a", outUnitId: a.units[0]!.id, inReserveId: "r" }] });
    expect(s.lastSubstitutionFailures).toEqual([]);
    expect(s.units.find((u) => u.id === "r")!.bloodTrait).toBe("riding");
  });

  it("값은 기획서 16.1절과 같다", () => {
    expect(T).toEqual({
      spear: { critChance: 0.05 },
      fortress: { duelTakenMult: 0.9 },
      arcana: { powerMult: 1.2 },
      riding: { chargeMult: 1.15 },
    });
    expect(DMG.critDivisor).toBeGreaterThan(0);
  });
});
