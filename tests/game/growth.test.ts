import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { t } from "@content/text";
import { createRng } from "@engine/rng";
import { adultStats, yearlyEducation } from "@game/education";
import { childGrowth, generalGrowth } from "@game/growth";
import { newGame } from "@game/newGame";
import { parseSave, serializeGame } from "@game/save";
import type { Child, EduPolicy, GameState } from "@game/types";
import { FamilyScreen } from "@ui/campaign/FamilyScreen";
import { GrowthHistory } from "@ui/campaign/GrowthHistory";
import { RosterScreen } from "@ui/campaign/RosterScreen";

/** T68(개선 기획서 I-08): 성장 이력. */

const content = loadContent();
const e = content.campaign.education;
const V = 51.234;

/** 2년 차 여름에 태어난 아이. */
function newborn(): Child {
  return {
    id: "edel-r9-c1",
    motherId: "edel-r9",
    name: "아이",
    sex: "f",
    age: 0,
    bornAt: { year: 2, season: 1, week: 3 },
    traits: [],
    seed: {
      stats: { hp: V, def: V, thr: V, atk: V, crit: V, mind: V, spd: V, sup: V },
      lead: V,
      neg: V,
    },
    shownRange: content.campaign.birth.shownRange,
  };
}

/** 봄마다 실제 처리를 돌린다. plan은 나이마다의 방침(없으면 방치). until 나이가 되면 멈춘다. */
function raise(plan: (age: number) => EduPolicy | undefined, until: number): GameState {
  const s = newGame(1, content);
  s.children = [newborn()];
  s.clock = { year: 2, season: 1, week: 3 };
  for (let age = 0; age < until; age += 1) {
    const c = s.children?.[0];
    if (c === undefined) break;
    const policy = plan(age);
    if (policy === undefined) delete c.eduPolicy;
    else c.eduPolicy = policy;
    s.clock = { year: s.clock.year + 1, season: 0, week: 0 };
    yearlyEducation(s, content, createRng(s.clock.year));
  }
  return s;
}

const plan = (age: number): EduPolicy | undefined =>
  age < 6 ? undefined : age < 9 ? "front" : age < 11 ? undefined : age < 15 ? "lead" : "back";

describe("성장 이력 (T68)", () => {
  it("아이: 이어진 방침과 방치를 구간으로 묶고, 앞으로 올 해를 알린다", () => {
    const s = raise(plan, 11);
    const g = childGrowth(s, s.children![0]!, content);
    expect(g.steps).toEqual([
      { kind: "born", at: { year: 2, season: 1, week: 3 } },
      {
        kind: "school",
        from: 6,
        to: 8,
        policy: "front",
        gains: e.policyStats.front.map((stat) => ({ stat, amount: 3 * e.focusBonus })),
      },
      { kind: "school", from: 9, to: 10, policy: null, gains: [] },
      { kind: "aptitude", age: e.aptitudeAge, year: 2 + e.aptitudeAge },
      { kind: "adult", age: e.adultAge, year: 2 + e.adultAge, done: false },
    ]);
    expect([g.taught, g.schoolYears]).toEqual([3, 12]);
  });

  it("적성 발현은 12세 교육보다 앞에 온다", () => {
    const s = raise(() => "middle", 15);
    const steps = childGrowth(s, s.children![0]!, content).steps;
    expect(steps.map((x) => (x.kind === "school" ? [x.from, x.to] : x.kind))).toEqual([
      "born",
      [6, 11],
      "aptitude",
      [12, 14],
      "adult",
    ]);
  });

  it("알린 해에 실제로 적성이 드러나고 성년이 된다", () => {
    const early = raise(plan, 3);
    const told = childGrowth(early, early.children![0]!, content).steps;
    const year = (kind: "aptitude" | "adult") => {
      const x = told.find((y) => y.kind === kind);
      return x !== undefined && "year" in x ? x.year : undefined;
    };
    const twelve = raise(plan, e.aptitudeAge);
    expect(twelve.children![0]!.aptitude).toBeDefined();
    expect(twelve.clock.year).toBe(year("aptitude"));
    const grown = raise(plan, e.adultAge);
    expect(grown.children).toHaveLength(0);
    expect(grown.clock.year).toBe(year("adult"));
  });

  it("성년 뒤에도 장군에게 이력이 남고, 적힌 비율과 보너스가 실제 성년 능력과 같다", () => {
    const before = raise(plan, e.adultAge - 1);
    const s = raise(plan, e.adultAge);
    const g = s.player.generals.at(-1)!;
    const growth = generalGrowth(g, content)!;
    expect(growth.steps.at(-1)).toEqual({
      kind: "adult",
      age: e.adultAge,
      year: s.clock.year,
      done: true,
    });
    expect(growth.steps.find((x) => x.kind === "aptitude")).toMatchObject({
      row: before.children![0]!.aptitude,
    });
    for (const stat of ["hp", "atk", "spd", "mind"] as const) {
      const bonus = growth.bonus.find((x) => x.stat === stat)?.amount ?? 0;
      expect(g.stats[stat]).toBeCloseTo(V * growth.potential + bonus, 10);
    }
    expect(g.lead).toBeCloseTo(
      V * growth.potential + growth.bonus.find((x) => x.stat === "lead")!.amount,
      10,
    );
    const child = { ...newborn(), education: g.upbringing!.education! };
    expect(adultStats(child, content).stats).toEqual(g.stats);
  });

  it("세이브에 남고, 14에서 온 장군에게는 이력이 없다", () => {
    const s = raise(plan, e.adultAge);
    const back = parseSave(serializeGame(s), content);
    if (!back.ok) throw new Error(back.error);
    expect(back.state.player.generals.at(-1)!.upbringing).toEqual(
      s.player.generals.at(-1)!.upbringing,
    );
    const old = structuredClone(s) as unknown as Record<string, unknown>;
    old.saveVersion = 14;
    delete (old as unknown as GameState).player.generals.at(-1)!.upbringing;
    const loaded = parseSave(JSON.stringify(old), content);
    if (!loaded.ok) throw new Error(loaded.error);
    expect(generalGrowth(loaded.state.player.generals.at(-1)!, content)).toBeUndefined();
  });

  it("화면: 가문의 아이와 명부의 장군에 이력이 있고, 시드 정확값은 없다", () => {
    const young = raise(plan, 13);
    const family = renderToStaticMarkup(createElement(FamilyScreen, { game: young }));
    expect(family).toContain(t("ui.growth.title"));
    expect(family).toContain(t("ui.growth.neglected"));
    expect(family).not.toContain("51.2");
    const grown = raise(plan, e.adultAge);
    const roster = renderToStaticMarkup(createElement(RosterScreen, { game: grown }));
    expect(roster.split(t("ui.growth.title")).length - 1).toBe(1);
    const html = renderToStaticMarkup(
      createElement(GrowthHistory, {
        growth: generalGrowth(grown.player.generals.at(-1)!, content)!,
      }),
    );
    expect(html).toContain(t("ui.growth.adult", { age: e.adultAge, year: grown.clock.year }));
  });
});
