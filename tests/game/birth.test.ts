import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { createRng } from "@engine/rng";
import {
  birthSkip,
  childSeed,
  inheritTraits,
  lineageFactors,
  qualityRange,
  yearlyBirths,
} from "@game/birth";
import { lordStats } from "@game/lineage";
import { newGame } from "@game/newGame";
import { endSeason } from "@game/season";
import type { Child, FamilyMember, GameState, TraitId } from "@game/types";

/** 4단계 T43: 출생과 시드. 기획서 16장·16.2절. 새 게임 군주는 잿불(창성: 공격·치명·속도). */

const content = loadContent();
const b = content.campaign.birth;

function spouse(
  affinity: number,
  opts: { traits?: TraitId[]; grudge?: boolean; age?: number; stat?: number } = {},
): FamilyMember {
  const v = opts.stat ?? 40;
  return {
    id: "edel-r9",
    kingdomId: "edel",
    age: opts.age ?? 22,
    profile: {
      name: "배우자",
      traits: opts.traits ?? ["fortress"],
      aura: "finance",
      stats: { hp: v, def: v, thr: v, atk: v, crit: v, mind: v, spd: v, sup: v },
      lead: v,
      neg: v,
    },
    affinity,
    joinedBy: opts.grudge === true ? "hostage" : "courtship",
    ...(opts.grudge === true ? { grudge: true } : {}),
    joinedAt: { year: 0, season: 0, week: 0 },
    marriedAt: { year: 0, season: 0, week: 0 },
  };
}

function child(motherId: string, year: number, n: number): Child {
  const v = 50;
  return {
    id: `${motherId}-c${n}`,
    motherId,
    name: `아이${n}`,
    sex: "f",
    age: 0,
    bornAt: { year, season: 0, week: 0 },
    traits: [],
    seed: {
      stats: { hp: v, def: v, thr: v, atk: v, crit: v, mind: v, spd: v, sup: v },
      lead: v,
      neg: v,
    },
    shownRange: b.shownRange,
  };
}

function withSpouse(m: FamilyMember, children: Child[] = []): GameState {
  const s = newGame(1, content);
  s.clock = { year: 5, season: 0, week: 0 };
  s.family = [m];
  s.children = children;
  return s;
}

const mean = (xs: number[]) => xs.reduce((a, x) => a + x, 0) / xs.length;

describe("출생 판정 제외 (작업 지시서 T43)", () => {
  it("판정 제외 다섯 가지와 혼인 전", () => {
    const m = spouse(50);
    expect(birthSkip(withSpouse(m), m, content)).toBeUndefined();
    // 40세 이상
    const old = spouse(50, { age: b.spouseMaxAge });
    expect(birthSkip(withSpouse(old), old, content)).toBe("age");
    // 아이 4명
    const four = [1, 2, 3, 4].map((n) => child(m.id, 0, n));
    expect(birthSkip(withSpouse(m, four), m, content)).toBe("children");
    // 지난해 출생
    expect(birthSkip(withSpouse(m, [child(m.id, 4, 1)]), m, content)).toBe("lastYear");
    expect(birthSkip(withSpouse(m, [child(m.id, 3, 1)]), m, content)).toBeUndefined();
    // 아이 정원(저택 1단계 6명) 가득: 다른 배우자의 아이로 채운다.
    const others = [1, 2, 3, 4, 5, 6].map((n) => child(`x${n}`, 0, n));
    expect(birthSkip(withSpouse(m, others), m, content)).toBe("capacity");
    // 그해 친밀 40 미만
    const cold = spouse(b.bands[0]!.min - 1);
    expect(birthSkip(withSpouse(cold), cold, content)).toBe("affinity");
    // 혼인 전
    const single = { ...spouse(50) };
    delete single.marriedAt;
    expect(birthSkip(withSpouse(single), single, content)).toBe("unmarried");
  });

  it("봄에 가문 나이가 오르고, 판정이 되면 아이와 소식이 생긴다", () => {
    const s = withSpouse(spouse(100));
    s.clock = { year: 5, season: 3, week: 0 };
    // 확률 55%라 여러 해를 돌려 한 번은 태어나게 한다.
    let cur = s;
    for (let i = 0; i < 40 && (cur.children ?? []).length === 0; i += 1) {
      cur.tribute = 10_000;
      const before = cur.family[0]!.age;
      const next = endSeason(cur, content);
      if (next.clock.season === 0) expect(next.family[0]!.age).toBe(before + 1);
      else expect(next.family[0]!.age).toBe(before);
      cur = next;
    }
    const kids = cur.children ?? [];
    expect(kids).toHaveLength(1);
    expect(kids[0]).toMatchObject({ motherId: "edel-r9", age: 0, shownRange: b.shownRange });
    expect(kids[0]!.bornAt.season).toBe(0);
    expect(cur.news.some((n) => n.textKey === "news.person.birth")).toBe(true);
  });
});

describe("시드 (작업 지시서 T43)", () => {
  it("혈통 계수: 한쪽 특성 1.10, 같은 특성 1.20(확정 유전)", () => {
    const s = withSpouse(spouse(50));
    const apart = lineageFactors(s, spouse(50, { traits: ["fortress"] }), content);
    expect(apart.atk).toBe(b.lineageOne); // 군주(창성)
    expect(apart.hp).toBe(b.lineageOne); // 배우자(성채)
    expect(apart.mind).toBe(1);
    const same = spouse(50, { traits: ["spear"] });
    const f = lineageFactors(s, same, content);
    expect([f.atk, f.crit, f.spd]).toEqual([b.lineageBoth, b.lineageBoth, b.lineageBoth]);
    expect(f.hp).toBe(1);
    for (let i = 0; i < 50; i += 1) {
      expect(inheritTraits(s, same, content, createRng(i))).toEqual(["spear"]);
    }
  });

  it("특성이 다르면 부모 특성마다 50%, 붙은 것 중 하나, 둘 다 실패하면 없다", () => {
    const s = withSpouse(spouse(50));
    const m = spouse(50, { traits: ["fortress"] });
    const n = 4000;
    let none = 0;
    for (let i = 0; i < n; i += 1) {
      const t = inheritTraits(s, m, content, createRng(1000 + i));
      if (t.length === 0) none += 1;
      else expect(["spear", "fortress"]).toContain(t[0]);
    }
    expect(none / n).toBeCloseTo((1 - b.traitInherit) ** 2, 1);
  });

  it("같은 부모에서 친밀 90과 45의 시드 평균 비 ≈ 1.25 / 0.925(±0.05)", () => {
    const s = withSpouse(spouse(50));
    const avg = (affinity: number) => {
      const m = spouse(affinity);
      const [lo, hi] = qualityRange(m, content);
      const xs: number[] = [];
      for (let i = 0; i < 3000; i += 1) {
        const rng = createRng(i * 7 + affinity);
        const seed = childSeed(s, m, rng.uniform(lo, hi), content, rng);
        xs.push(mean(Object.values(seed.stats)));
      }
      return mean(xs);
    };
    const ratio = avg(90) / avg(45);
    expect(Math.abs(ratio - 1.25 / 0.925)).toBeLessThan(0.05);
  });

  it("시드 = 부모 평균 × 계수 × 품질 × 무작위, 상한 100", () => {
    const s = withSpouse(spouse(50));
    const m = spouse(50, { stat: 100, traits: ["spear"] });
    const lord = lordStats(s, content);
    const seed = childSeed(s, m, 1.3, content, createRng(3));
    expect(seed.stats.atk).toBe(b.statCap);
    const plain = childSeed(s, spouse(50), 1, content, createRng(4));
    const avgMind = (lord.stats.mind + 40) / 2;
    expect(plain.stats.mind).toBeGreaterThanOrEqual(avgMind * b.roll[0]);
    expect(plain.stats.mind).toBeLessThanOrEqual(avgMind * b.roll[1]);
  });

  it("원한이 남은 배우자: 품질 0.80~0.90, 아이가 불신을 가질 수 있고 긍정은 없다", () => {
    expect(qualityRange(spouse(90, { grudge: true }), content)).toEqual(b.grudgeQuality);
    const personal = new Set<string | undefined>();
    for (let i = 0; i < 200; i += 1) {
      const s = withSpouse(spouse(60, { grudge: true }));
      yearlyBirths(s, content, createRng(i));
      for (const c of s.children ?? []) personal.add(c.personal);
    }
    expect(personal.has("distrust")).toBe(true);
    expect(personal.has("positive")).toBe(false);
  });

  it("품질 1.20 이상(친밀 85 이상)에서만 긍정 특성이 붙는다", () => {
    const seen = (affinity: number) => {
      const out = new Set<string | undefined>();
      for (let i = 0; i < 200; i += 1) {
        const s = withSpouse(spouse(affinity));
        yearlyBirths(s, content, createRng(i));
        for (const c of s.children ?? []) out.add(c.personal);
      }
      return out;
    };
    expect(seen(90).has("positive")).toBe(true);
    expect(seen(70).has("positive")).toBe(false);
    expect(seen(70).has("distrust")).toBe(false);
  });
});
