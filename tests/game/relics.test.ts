import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import type { ArmyInput, BattleResult } from "@engine/battle/types";
import { assignGeneral } from "@game/barracks";
import { declareExpedition } from "@game/expedition";
import { resolveHeroes } from "@game/heroes";
import { atRank } from "@game/levels";
import { dismissUnits, sellUnit } from "@game/market";
import { newGame } from "@game/newGame";
import { assignRelic, relicEffect, takeRelic, withRelics } from "@game/relics";
import type { Result } from "@game/result";
import { parseSave, serializeGame } from "@game/save";
import { withTraditions } from "@game/traditions";
import type { GameState } from "@game/types";
import { heroInvading, heroSummer } from "../helpers/heroes";

/** T131: 용사의 유물(기획서 21.2절, Q-083, 데이터 명세 13.2.13). 모든 전투에 실리는지는 workshop.test.ts. */

const content = loadContent();
const { parties } = content.campaign.heroRaid;

function must<T>(r: Result<T>): T {
  if (!r.ok) throw new Error(r.error);
  return r.state;
}
const error = (r: Result<GameState>) => (r.ok ? undefined : r.error);
const holder = (s: GameState, relic: string) => s.player.units.find((u) => u.relic === relic)?.id;
const unit = (s: GameState, id: string) => s.player.units.find((u) => u.id === id)!;

function owning(...relics: string[]): GameState {
  const s = atRank(newGame(3, content), "demon", content);
  delete s.prologue;
  for (const r of relics) takeRelic(s, r);
  return s;
}

/** 용사와의 방어전을 이기거나 진 결과. */
function repel(party: "A" | "B", winner: "a" | "b" = "a", s = heroSummer("declared", party)) {
  const outcome: BattleResult = {
    winner,
    reason: "rout",
    rounds: 5,
    outUnits: { a: [], b: [] },
    fielded: { a: ["p-u1"], b: [] },
    stood: { a: ["p-u1"], b: [] },
    reservesUsed: { a: [], b: [] },
    fallenGenerals: [],
  } as unknown as BattleResult;
  return must(resolveHeroes(heroInvading(s), outcome, content));
}

describe("데이터", () => {
  it("파티마다 유물이 하나이고, 효과는 전통보다 크지 않다", () => {
    const k = content.campaign.traditions;
    for (const { relic } of parties) {
      expect(Object.keys(relic)).toHaveLength(1);
      if ("morale" in relic) expect(relic.morale).toBeLessThanOrEqual(k.underWalls.morale);
      else expect(relic.damage).toBeLessThanOrEqual(k.vengeance.damage);
    }
  });
});

describe("얻기", () => {
  it.each(["A", "B"] as const)("%s 파티를 격퇴하면 그 파티의 유물을 얻고 연대기에 남는다", (p) => {
    const s = repel(p);
    expect(s.player.relics).toEqual([p]);
    expect(holder(s, p)).toBeUndefined();
    const events = s.chronicle.events.filter((e) => e.kind === "relic");
    expect(events).toMatchObject([{ relic: p, when: s.clock }]);
  });

  it("지면 얻지 못한다", () => {
    const s = repel("A", "b");
    expect(s.player.relics).toBeUndefined();
    expect(s.chronicle.events.some((e) => e.kind === "relic")).toBe(false);
  });

  it("같은 파티를 다시 격퇴해도 하나이고, 붙인 곳은 그대로다", () => {
    let s = must(assignRelic(repel("A"), "A", "p-u2"));
    const raid = heroSummer("declared", "A").heroRaid!;
    s = repel("A", "a", { ...s, clock: { year: 9, season: 1, week: 0 }, heroRaid: raid });
    expect(s.player.relics).toEqual(["A"]);
    expect(holder(s, "A")).toBe("p-u2");
    expect(s.chronicle.events.filter((e) => e.kind === "relic")).toHaveLength(1);
  });
});

describe("붙이기와 옮기기", () => {
  it("붙이고, 옮기고, 창고에 둔다. 큰 결정과 공물을 쓰지 않는다", () => {
    const s0 = owning("A");
    const before = structuredClone(s0);
    const s1 = must(assignRelic(s0, "A", "p-u1"));
    expect(s0).toEqual(before);
    expect(holder(s1, "A")).toBe("p-u1");
    expect([s1.decisionsLeft, s1.tribute]).toEqual([s0.decisionsLeft, s0.tribute]);
    const s2 = must(assignRelic(s1, "A", "p-u2"));
    expect(s2.player.units.filter((u) => u.relic === "A").map((u) => u.id)).toEqual(["p-u2"]);
    const s3 = must(assignRelic(s2, "A", null));
    expect(s3).toEqual(s0);
    expect(must(assignRelic(s3, "A", null))).toBe(s3);
  });

  it("한 부대에 하나다: 새로 붙이면 있던 것은 창고로 간다", () => {
    const s = must(assignRelic(must(assignRelic(owning("A", "B"), "A", "p-u1")), "B", "p-u1"));
    expect(unit(s, "p-u1").relic).toBe("B");
    expect(holder(s, "A")).toBeUndefined();
    expect(s.player.relics).toEqual(["A", "B"]);
  });

  it("거절: 없는 유물, 없는 부대, 용병", () => {
    const s = owning("A");
    unit(s, "p-u3").mercenary = { kingdomId: "bern", fee: 1, seasons: 2, seasonsLeft: 2 };
    expect(error(assignRelic(s, "B", "p-u1"))).toBe("noRelic");
    expect(error(assignRelic(s, "A", "p-u99"))).toBe("unknownUnit");
    expect(error(assignRelic(s, "A", "p-u3"))).toBe("mercenary");
  });

  it("거절: 원정에 나간 부대의 것은 떼지도 붙이지도 못한다", () => {
    const s = must(assignRelic(owning("A", "B"), "A", "p-u1"));
    const f = s.player.formation;
    const ids = Object.values(f.cells) as string[];
    expect(ids).toContain("p-u1");
    const out = must(declareExpedition(s, { kind: "kingdom", id: "bern" }, ids, [], content));
    expect(error(assignRelic(out, "A", null))).toBe("unitAway");
    expect(error(assignRelic(out, "B", "p-u1"))).toBe("unitAway");
    const home = out.player.units.find((u) => !ids.includes(u.id));
    if (home !== undefined) {
      expect(error(assignRelic(out, "A", home.id))).toBe("unitAway");
      expect(holder(must(assignRelic(out, "B", home.id)), "B")).toBe(home.id);
    }
  });
});

describe("부대가 떠날 때", () => {
  it("판 부대의 유물은 창고로 돌아와 다른 부대에 붙일 수 있다", () => {
    const s = must(assignRelic(owning("A"), "A", "p-u1"));
    const sold = must(sellUnit(s, "p-u1", content));
    expect(sold.player.relics).toEqual(["A"]);
    expect(holder(sold, "A")).toBeUndefined();
    expect(holder(must(assignRelic(sold, "A", "p-u2")), "A")).toBe("p-u2");
  });

  it("어떤 까닭으로 부대가 없어져도 같다", () => {
    const s = must(assignRelic(owning("A"), "A", "p-u1"));
    dismissUnits(s, new Set(["p-u1"]), content);
    expect([s.player.relics, holder(s, "A")]).toEqual([["A"], undefined]);
  });

  it("장군을 떼어도 유물은 부대에 남는다", () => {
    const s = must(assignRelic(owning("A"), "A", "p-u1"));
    expect(holder(must(assignGeneral(s, "p-u1", null, content)), "A")).toBe("p-u1");
  });
});

describe("전통과 유물을 함께", () => {
  const damage = (relicEffect("A", content) as { damage: number }).damage;
  const morale = (relicEffect("B", content) as { morale: number }).morale;
  const k = content.campaign.traditions;
  const army = (): ArmyInput => ({
    units: ["p-u1", "p-u2"].map((id, i) => ({
      id,
      troop: "shield",
      cell: i === 0 ? "F3" : "F4",
      ability: 60,
      cohesion: 100,
      rankBonus: 3,
    })),
    reserves: [{ id: "p-u3", troop: "shield", cell: "F5", ability: 60, cohesion: 100 }],
  });
  function veteran(relic: "A" | "B"): GameState {
    const s = must(assignRelic(owning("A", "B"), relic, "p-u1"));
    unit(s, "p-u1").cohesion = 100;
    unit(s, "p-u1").traditions = (["underWalls", "unbroken", "heroHunter"] as const).map((id) => ({
      id,
      at: { ...s.clock },
    }));
    return s;
  }
  const foe = { siege: true, heroes: true };

  it("피해의 비율은 곱하지 않고 더한다. 사기와 이탈하는 선은 전통의 값이다", () => {
    const s = veteran("A");
    const [u, other] = withRelics(withTraditions(army(), s, foe, content), s, content).units;
    expect(u!.damageMult).toBeCloseTo(1 + k.heroHunter.damage + damage);
    expect(u!.rankBonus).toBe(3 + k.underWalls.morale);
    expect(u!.breakMorale).toBe(k.unbroken.breakMorale);
    expect(other).toEqual(army().units[1]);
  });

  it("사기는 등급 오라, 전통, 유물을 모두 더한다. 피해는 전통의 값이다", () => {
    const s = veteran("B");
    const [u] = withRelics(withTraditions(army(), s, foe, content), s, content).units;
    expect(u!.rankBonus).toBe(3 + k.underWalls.morale + morale);
    expect(u!.damageMult).toBeCloseTo(1 + k.heroHunter.damage);
  });

  it("전통이 없거나 잠들어도 유물은 듣고, 예비대에도 실린다", () => {
    const s = must(assignRelic(owning("B"), "B", "p-u3"));
    unit(s, "p-u3").cohesion = 0;
    const got = withRelics(withTraditions(army(), s, foe, content), s, content);
    expect(got.reserves![0]!.rankBonus).toBe(morale);
    expect(got.units).toEqual(army().units);
  });

  it("유물이 창고에만 있으면 군대를 그대로 돌려준다", () => {
    const a = army();
    expect(withRelics(a, owning("A", "B"), content)).toBe(a);
  });
});

it("유물과 붙인 곳이 저장을 오간다", () => {
  const s = must(assignRelic(repel("A"), "A", "p-u2"));
  const back = parseSave(serializeGame(s), content);
  if (!back.ok) throw new Error(back.error);
  expect(back.state).toEqual(s);
});
