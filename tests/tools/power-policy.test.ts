import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { finishBattle, startBattle, stepRound } from "@engine/battle/simulate";
import type { ArmyInput, BattleSession, CellId, PowerId, PowerOrder } from "@engine/battle/types";
import { createRng } from "@engine/rng";
import { atRank } from "@game/levels";
import { autoSeason, type AutoWarOptions } from "@game/autoplay";
import { heroInvading, heroSummer } from "../helpers/heroes";
import {
  deceiveCell,
  fightOut,
  POWER_USES,
  powerOrders,
  withDeceive,
} from "../../tools/power-policy";

/** T123: 측정에서만 쓰는 권능의 방법. 게임의 자동 진행에는 들지 않는다. */

const content = loadContent();
const ALL: PowerId[] = ["dreadCry", "bloodPact", "shadowVeil", "dominion"];

function army(side: string, tactic: "bulwark" | "wedge", loaded: PowerId[]): ArmyInput {
  return {
    units: content.tactics[tactic].map((s) => ({
      id: `${side}-${s.cell}`,
      troop: s.troop,
      cell: s.cell as CellId,
      ability: 65,
      cohesion: 60,
    })),
    ...(loaded.length === 0 ? {} : { powers: { loaded, uses: loaded.length } }),
  };
}

function battle(loaded: PowerId[], seed = 5): BattleSession {
  const input = {
    a: army("a", "bulwark", loaded),
    b: army("b", "wedge", []),
    recordEvents: false,
  };
  return startBattle(input, content, createRng(seed));
}

/** 전투의 겉모습. 내용 데이터는 뺀다. */
function look(s: BattleSession): string {
  return JSON.stringify([s.round, s.units, s.reserves, s.subsUsed, s.powersUsed, s.rngState]);
}

describe("권능을 쓰는 방법", () => {
  it.each(POWER_USES)(
    "%s: 거절되는 지시를 내지 않고, 고르는 동안 전투를 바꾸지 않는다",
    (style) => {
      // patient는 느려서 권능 하나로만 본다.
      const loaded: PowerId[] = style === "patient" ? ["shadowVeil"] : ALL;
      for (const seed of style === "patient" ? [1] : [1, 2, 3]) {
        const s = battle(loaded, seed);
        const before = look(s);
        const events = s.events.length;
        const orders = powerOrders(s, "a", style);
        expect(look(s)).toBe(before);
        expect(s.events).toHaveLength(events);
        expect(powerOrders(s, "a", style)).toEqual(orders);
        while (!s.finished) {
          fightOneRound(s, powerOrders(s, "a", style));
          expect(s.lastPowerFailures).toEqual([]);
        }
        expect(new Set(s.powersUsed.map((p) => p.power)).size).toBe(s.powersUsed.length);
      }
    },
  );

  it("first와 aimed는 첫 라운드에만, second는 두 번째 라운드에만 쓴다", () => {
    for (const style of ["first", "aimed"] as const) {
      const s = battle(["shadowVeil", "dreadCry"]);
      fightOut(s, "a", style);
      expect(s.powersUsed.map((p) => p.round)).toEqual([1, 1]);
    }
    const late = battle(["shadowVeil", "dreadCry"]);
    fightOut(late, "a", "second");
    expect(late.powersUsed.map((p) => p.round)).toEqual([2, 2]);
  });

  it.each(["fireRain", "ironWall", "gale"] as const)("출신 권능 %s도 들을 레인에 쓴다", (power) => {
    for (const style of ["first", "aimed"] as const) {
      const s = battle([power]);
      const orders = powerOrders(s, "a", style);
      expect(orders).toHaveLength(1);
      fightOneRound(s, orders);
      expect(s.lastPowerFailures).toEqual([]);
      expect(s.powersUsed).toMatchObject([{ power, round: 1 }]);
    }
  });

  it("기만은 라운드가 아니라 전투 앞에서, 겹친 칸으로 고른다", () => {
    const strong = army("b", "wedge", []);
    for (const u of strong.units) u.ability = 95;
    const input = { a: army("a", "bulwark", ["deception"]), b: strong, recordEvents: false };
    const s = startBattle(input, content, createRng(5));
    expect(powerOrders(s, "a", "first")).toEqual([]);
    const cell = deceiveCell(input, "a", "first", 0, content)!;
    expect(s.duels.map((d) => d.cell)).toContain(cell);
    const used = startBattle(withDeceive(input, "a", cell), content, createRng(5));
    expect(used.powersUsed).toMatchObject([{ power: "deception", cell, round: 0 }]);
    // 이길 결투뿐이면 간단한 규칙은 쓰지 않는다.
    const weak = army("b", "wedge", []);
    for (const u of weak.units) u.ability = 30;
    expect(deceiveCell({ ...input, b: weak }, "a", "first", 0, content)).toBeUndefined();
  });

  it("방법이 없으면 권능을 장전하지 않은 전투와 똑같다", () => {
    const [loaded, empty] = [battle(ALL), battle([])];
    fightOut(loaded, "a");
    fightOut(empty, "a");
    expect(finishBattle(loaded)).toEqual(finishBattle(empty));
  });
});

function fightOneRound(s: BattleSession, powers: PowerOrder[]): void {
  stepRound(s, { powers });
}

describe("자동 진행", () => {
  /** 용사가 쳐들어온 계절. 방어전이 반드시 하나 있다. */
  const run = (war: AutoWarOptions) => {
    const start = heroInvading(heroSummer("declared"));
    return autoSeason(start, "idle", content, undefined, undefined, war).state;
  };

  it("orders를 넘길 때만 권능을 쓴다", () => {
    const none = run({ formation: "fixed" });
    expect(run({ formation: "fixed", orders: () => ({}) })).toEqual(none);
    let used = 0;
    run({
      formation: "fixed",
      orders: (session, side) => {
        const powers = powerOrders(session, side, "first");
        used += powers.length;
        return { powers };
      },
    });
    expect(used).toBeGreaterThan(0);
  });

  it("deceive로 고른 칸은 같은 전투를 다시 열어 지운다(T127)", () => {
    const start = atRank(heroInvading(heroSummer("declared")), "greatDemon", content);
    start.lord.lineage = "shadow";
    start.lord.powers = ["deception", "dreadCry"];
    const run = (cell: "first" | undefined) => {
      const seen: BattleSession[] = [];
      autoSeason(start, "idle", content, undefined, undefined, {
        formation: "fixed",
        deceive: (session) => (cell === undefined ? undefined : session.duels[0]?.cell),
        orders: (session) => {
          if (session.round === 0) seen.push(session);
          return {};
        },
      });
      return seen;
    };
    expect(run(undefined).flatMap((s) => s.powersUsed)).toEqual([]);
    const used = run("first").filter((s) => s.duels.length > 0);
    expect(used.length).toBeGreaterThan(0);
    for (const s of used) {
      expect(s.powersUsed).toMatchObject([
        { power: "deception", cell: s.duels[0]!.cell, round: 0 },
      ]);
      expect(s.duels[0]!.result).toBe("draw");
    }
  });
});
