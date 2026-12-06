import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { createRng } from "@engine/rng";
import { assignGeneral } from "@game/barracks";
import {
  adultStats,
  projectChild,
  rollAptitude,
  setEducation,
  yearlyEducation,
} from "@game/education";
import { newGame } from "@game/newGame";
import type { Result } from "@game/result";
import type { Child, EduPolicy, GameState, TraitId } from "@game/types";

/** 4단계 T44: 교육, 적성 발현, 성년 의식. 기획서 8.3절. */

const content = loadContent();
const e = content.campaign.education;

function must(r: Result<GameState>): GameState {
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

let seq = 0;
function kid(age: number, opts: { traits?: TraitId[]; seed?: number } = {}): Child {
  seq += 1;
  const v = opts.seed ?? 50.37;
  return {
    id: `edel-r9-c${seq}`,
    motherId: "edel-r9",
    name: `아이${seq}`,
    sex: "m",
    age,
    bornAt: { year: 0, season: 0, week: 0 },
    traits: opts.traits ?? [],
    seed: {
      stats: { hp: v, def: v, thr: v, atk: v, crit: v, mind: v, spd: v, sup: v },
      lead: v,
      neg: v,
    },
    shownRange: content.campaign.birth.shownRange,
  };
}

function withChildren(...children: Child[]): GameState {
  const s = newGame(1, content);
  s.children = children;
  return s;
}

/** 봄 처리를 해마다 돌려 아이가 성년이 될 때까지. policy가 있으면 해마다 방침을 다시 준다. */
function raise(s: GameState, policy: EduPolicy | null): GameState {
  let cur = s;
  for (let year = 1; (cur.children ?? []).length > 0; year += 1) {
    const c = cur.children![0]!;
    if (policy !== null && c.age >= e.ages[0] && c.age <= e.ages[1]) {
      cur = must(setEducation(cur, c.id, policy, content));
    }
    cur.clock = { year, season: 0, week: 0 };
    yearlyEducation(cur, content, createRng(year));
    expect(year).toBeLessThan(30);
  }
  return cur;
}

describe("교육과 성년 능력 (작업 지시서 T44)", () => {
  it("12년 모두 교육받은 아이는 시드 + 방침 보너스, 한 해도 안 받은 아이는 시드 × 0.7", () => {
    const seed = 50.37;
    const taught = raise(withChildren(kid(5, { seed })), "front");
    const g = taught.player.generals.at(-1)!;
    expect(g.origin).toBe("family");
    expect(g.stats.hp).toBeCloseTo(seed + 12 * e.focusBonus, 10);
    expect(g.stats.def).toBeCloseTo(seed + 12 * e.focusBonus, 10);
    expect(g.stats.mind).toBeCloseTo(seed, 10);
    expect(g.lead).toBeCloseTo(seed, 10);

    const left = raise(withChildren(kid(5, { seed })), null);
    const h = left.player.generals.at(-1)!;
    for (const v of Object.values(h.stats)) expect(v).toBeCloseTo(seed * e.base, 10);
    expect(h.neg).toBeCloseTo(seed * e.base, 10);
  });

  it("성년 능력은 100을 넘지 않는다. 통솔·교섭 방침은 그 능력에만", () => {
    const c = kid(18, { seed: 99 });
    c.education = Array.from({ length: 12 }, (_, i) => ({ age: 6 + i, policy: "lead" as const }));
    const a = adultStats(c, content);
    expect(a.lead).toBe(content.campaign.birth.statCap);
    expect(a.stats.hp).toBeCloseTo(99, 10);
  });

  it("성년 의식: 장군 명부, 군주 경험 +150, 초상, 소식, 아이 목록에서 빠진다", () => {
    const s = withChildren(kid(17));
    const xp = s.lord.xp;
    const generals = s.player.generals.length;
    s.clock = { year: 3, season: 0, week: 0 };
    const news = yearlyEducation(s, content, createRng(1));
    expect(s.children).toHaveLength(0);
    expect(s.player.generals).toHaveLength(generals + 1);
    const g = s.player.generals.at(-1)!;
    expect(g).toMatchObject({
      age: e.adultAge,
      origin: "family",
      adaptWeeksLeft: 0,
      retired: false,
    });
    expect(g.portraitId).toBeDefined();
    expect(s.lord.xp).toBe(xp + e.lordXp);
    expect(news.map((n) => n.textKey)).toContain("news.person.comingOfAge");
  });

  it("성년 의식 뒤 부대에 배속하면 연대 −12, 적응 12주가 그대로 적용된다", () => {
    const s = withChildren(kid(17));
    s.clock = { year: 3, season: 0, week: 0 };
    yearlyEducation(s, content, createRng(1));
    const g = s.player.generals.at(-1)!;
    const unit = s.player.units[0]!;
    const next = must(assignGeneral(s, unit.id, g.id, content));
    const u = next.player.units.find((x) => x.id === unit.id)!;
    expect(u.generalId).toBe(g.id);
    expect(u.cohesion).toBe(Math.max(0, unit.cohesion + content.campaign.roster.assignGeneralCoh));
    expect(next.player.generals.find((x) => x.id === g.id)!.adaptWeeksLeft).toBe(
      content.campaign.attach.adaptWeeks,
    );
  });

  it("방침: 교육기 밖 거부, 슬롯(2명) 초과 거부, 거두면 다른 아이에게 줄 수 있다", () => {
    const [a, b, c, baby] = [kid(8), kid(9), kid(10), kid(5)];
    let s = withChildren(a, b, c, baby);
    const err = (r: Result<GameState>) => (r.ok ? undefined : r.error);
    expect(err(setEducation(s, baby.id, "front", content))).toBe("notSchoolAge");
    expect(err(setEducation(s, "nobody", "front", content))).toBe("unknownChild");
    s = must(setEducation(s, a.id, "front", content));
    s = must(setEducation(s, b.id, "middle", content));
    expect(err(setEducation(s, c.id, "back", content))).toBe("eduSlots");
    // 이미 방침이 있는 아이의 방침을 바꾸는 것은 슬롯을 늘리지 않는다.
    s = must(setEducation(s, b.id, "back", content));
    s = must(setEducation(s, a.id, null, content));
    s = must(setEducation(s, c.id, "back", content));
    expect(s.children!.filter((x) => x.eduPolicy !== undefined).map((x) => x.id)).toEqual([
      b.id,
      c.id,
    ]);
  });

  it("봄마다 나이 +1, 보이는 범위 −1.5(최소 0), 12세에 적성이 정해지고 소식이 온다", () => {
    const s = withChildren(kid(11));
    s.clock = { year: 3, season: 0, week: 0 };
    const news = yearlyEducation(s, content, createRng(5));
    const c = s.children![0]!;
    expect(c.age).toBe(12);
    expect(c.shownRange).toBe(content.campaign.birth.shownRange - e.shownStep);
    expect(c.aptitude).toBeDefined();
    expect(news[0]).toMatchObject({ textKey: "news.person.aptitude", params: { row: c.aptitude } });
    c.shownRange = 1;
    yearlyEducation(s, content, createRng(6));
    expect(s.children![0]!.shownRange).toBe(0);
  });

  it("측면 적성은 혈통 「기마」에서만 나온다", () => {
    const rows = new Set<string>();
    for (let i = 0; i < 500; i += 1) rows.add(rollAptitude(kid(12), content, createRng(i)));
    expect(rows.has("flank")).toBe(false);
    const riders = new Set<string>();
    for (let i = 0; i < 500; i += 1) {
      riders.add(rollAptitude(kid(12, { traits: ["riding"] }), content, createRng(i)));
    }
    expect(riders.has("flank")).toBe(true);
  });
});

describe("projectChild 누출 (작업 지시서 T44)", () => {
  it("화면용 결과에 seed 정확값이 없고, 칸이 시드를 담는다", () => {
    const c = kid(7, { seed: 61.234 });
    c.seed.stats.atk = 47.891;
    const view = projectChild(c);
    expect(Object.keys(view)).not.toContain("seed");
    const text = JSON.stringify(view);
    for (const v of [61.234, 47.891]) expect(text).not.toContain(String(v));
    const [lo, hi] = view.seedBand.atk;
    expect(lo).toBeLessThanOrEqual(47.891);
    expect(hi).toBeGreaterThan(47.891);
    expect(hi - lo).toBe(2 * c.shownRange);
  });
});
