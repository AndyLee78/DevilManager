import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { createRng } from "@engine/rng";
import { projectReport } from "@game/intel";
import { newGame } from "@game/newGame";
import { cultureTrait, royalAbility, traitStats, yearlyRoyals } from "@game/royals";
import { endSeason } from "@game/season";
import type { GameState, IntelLevel, NewsItem } from "@game/types";

/** 4단계 T38: 왕족 명부. 기획서 15.2절. */

const content = loadContent();
const r = content.campaign.royals;
const off = content.balance.unit.offStatMult;

/** 봄 처리만 years번 돌린다(시계도 한 해씩 넘긴다). */
function years(state: GameState, n: number): { state: GameState; news: NewsItem[] } {
  const s = structuredClone(state);
  const news: NewsItem[] = [];
  for (let i = 0; i < n; i += 1) {
    s.clock = { year: s.clock.year + 1, season: 0, week: 0 };
    news.push(...yearlyRoyals(s, content, createRng(s.seed).fork(`royals:${s.clock.year}`)));
  }
  return { state: s, news };
}

function keysDeep(v: unknown, out = new Set<string>()): Set<string> {
  if (Array.isArray(v)) v.forEach((x) => keysDeep(x, out));
  else if (v !== null && typeof v === "object") {
    for (const [k, x] of Object.entries(v)) {
      out.add(k);
      keysDeep(x, out);
    }
  }
  return out;
}

function checkProfile(s: GameState) {
  for (const def of content.kingdoms) {
    const [lo, hi] = r.mainAbility[def.size];
    // 혈족 문화가 없는 왕국은 사람마다 네 특성 중 하나(T50, Q-031).
    const fixed = cultureTrait(def.cultures, content);
    for (const royal of s.kingdoms[def.id]!.royals) {
      if (royal.profile === undefined) continue;
      const p = royal.profile;
      const own = fixed ?? p.traits[0]!;
      const mains = new Set(traitStats(own, content));
      expect(royal.sex).toBe("f");
      expect(royal.age).toBeGreaterThanOrEqual(r.adultAge);
      expect(p.traits[0]).toBe(own);
      expect(p.traits.length).toBeLessThanOrEqual(2);
      if (p.traits.length === 2) expect(p.traits[1]).not.toBe(own);
      expect(r.auras).toContain(p.aura);
      const ability = royalAbility(p, content);
      expect(ability).toBeGreaterThanOrEqual(lo);
      expect(ability).toBeLessThanOrEqual(hi);
      expect(Number.isInteger(ability)).toBe(true);
      for (const [stat, v] of Object.entries(p.stats)) {
        expect(v).toBe(mains.has(stat as never) ? ability : ability * off);
      }
      expect(p.lead).toBe(ability * off);
      expect(p.neg).toBe(ability * off);
    }
  }
}

describe("왕족 명부 (작업 지시서 T38)", () => {
  it("시작: 왕국마다 성년 공주 0~2명(18~26세), 성년 전 왕족 1~3명(0~17세)", () => {
    for (let seed = 1; seed <= 40; seed += 1) {
      const s = newGame(seed, content);
      for (const def of content.kingdoms) {
        const list = s.kingdoms[def.id]!.royals;
        const adults = list.filter((x) => x.age >= r.adultAge);
        const minors = list.filter((x) => x.age < r.adultAge);
        expect(adults.length).toBeGreaterThanOrEqual(r.start.adultPrincesses[0]);
        expect(adults.length).toBeLessThanOrEqual(r.start.adultPrincesses[1]);
        for (const a of adults) {
          expect(a.sex).toBe("f");
          expect(a.age).toBeGreaterThanOrEqual(r.start.adultAge[0]);
          expect(a.age).toBeLessThanOrEqual(r.start.adultAge[1]);
          expect(a.profile).toBeDefined();
        }
        expect(minors.length).toBeGreaterThanOrEqual(r.start.minors[0]);
        expect(minors.length).toBeLessThanOrEqual(r.start.minors[1]);
        for (const m of minors) {
          expect(m.age).toBeLessThanOrEqual(r.start.minorAge[1]);
          // 성년 전에는 나이만 있다.
          expect(m.profile).toBeUndefined();
        }
        expect(new Set(list.map((x) => x.id)).size).toBe(list.length);
      }
      checkProfile(s);
    }
  });

  it("혈족 문화가 없는 왕국(사엘·메리단·오스테라·이스파렌)의 공주는 네 혈통 특성 중 하나다 (T50, Q-031)", () => {
    const seen = new Set<string>();
    for (let seed = 1; seed <= 40; seed += 1) {
      const s = newGame(seed, content);
      for (const id of ["sael", "meridan", "ostera", "isparen"]) {
        for (const royal of s.kingdoms[id]!.royals) {
          if (royal.profile !== undefined) seen.add(royal.profile.traits[0]!);
        }
      }
    }
    expect([...seen].sort()).toEqual(["arcana", "fortress", "riding", "spear"]);
  });

  it("같은 시드면 같은 명부이고, 명부는 다른 내용과 게임 rng를 바꾸지 않는다", () => {
    expect(JSON.stringify(newGame(5, content))).toBe(JSON.stringify(newGame(5, content)));
    const s = newGame(5, content);
    expect(s.rngState).toEqual(newGame(5, content, "ember").rngState);
  });

  it("성년(18세)에 공주만 신상이 생기고 소식이 온다. 규모별 범위 안이다", () => {
    for (let seed = 1; seed <= 30; seed += 1) {
      const { state, news } = years(newGame(seed, content), 25);
      checkProfile(state);
      for (const k of Object.values(state.kingdoms)) {
        for (const royal of k.royals) {
          expect(royal.profile !== undefined).toBe(royal.sex === "f" && royal.age >= r.adultAge);
        }
      }
      for (const n of news.filter((x) => x.textKey === "news.person.royalAdult")) {
        expect(n).toMatchObject({ kind: "person", confirmed: true, wrong: false });
      }
    }
  });

  it("30세가 되면 명부에서 빠지고, 공주는 소식으로 알린다", () => {
    const s = newGame(2, content);
    const k = s.kingdoms.edel!;
    k.royals = [
      {
        id: "edel-r90",
        sex: "f",
        age: r.leaveAge - 1,
        profile: structuredClone(
          newGame(1, content).kingdoms.edel!.royals.find((x) => x.profile !== undefined)
            ?.profile ?? {
            name: "리아",
            traits: ["riding"],
            aura: "finance",
            stats: { hp: 1, def: 1, thr: 1, atk: 1, crit: 1, mind: 1, spd: 1, sup: 1 },
            lead: 1,
            neg: 1,
          },
        ),
      },
      { id: "edel-r91", sex: "m", age: r.leaveAge - 1 },
      { id: "edel-r92", sex: "f", age: r.adultAge - 1 },
    ];
    const { state, news } = years(s, 1);
    const ids = state.kingdoms.edel!.royals.map((x) => x.id);
    expect(ids).not.toContain("edel-r90");
    expect(ids).not.toContain("edel-r91");
    expect(ids).toContain("edel-r92");
    const left = news.filter((x) => x.textKey === "news.person.royalLeft");
    expect(left.map((x) => x.params.kingdom)).toEqual(["edel"]);
    expect(left[0]!.params.name).toBe(k.royals[0]!.profile!.name);
    expect(
      news.some((x) => x.textKey === "news.person.royalAdult" && x.params.kingdom === "edel"),
    ).toBe(true);
  });

  it("멸망한 왕조에서는 태어나지 않는다", () => {
    const s = newGame(3, content);
    s.territories.bern = {
      kingdomId: "bern",
      status: "ruined",
      since: { ...s.clock },
      garrison: [],
    };
    s.kingdoms.bern!.royals = [];
    const { state } = years(s, 30);
    expect(state.kingdoms.bern!.royals).toEqual([]);
  });

  it("왕족 id는 떠난 뒤에도 다시 쓰지 않는다", () => {
    const { state } = years(newGame(8, content), 40);
    for (const k of Object.values(state.kingdoms)) {
      const nums = k.royals.map((x) => Number(x.id.split("-r")[1]));
      for (const n of nums) expect(n).toBeLessThanOrEqual(k.royalSeq);
      expect(new Set(nums).size).toBe(nums.length);
    }
  });

  it("계절 끝: 봄으로 넘어갈 때만 나이를 먹고, 게임 rng는 그대로다", () => {
    let s = newGame(4, content);
    const ages = () => Object.values(s.kingdoms).flatMap((k) => k.royals.map((x) => x.age));
    const start = ages();
    for (let i = 0; i < 3; i += 1) s = endSeason(s, content);
    expect(ages()).toEqual(start);
    s = endSeason(s, content);
    expect(s.clock.season).toBe(0);
    const k = Object.values(s.kingdoms)[0]!;
    expect(k.royals.length).toBeGreaterThan(0);
  });
});

describe("리포트의 왕족 (데이터 명세 8.5 누출 테스트 확장)", () => {
  it("등급 0~1은 왕족이 없고, 2~3은 존재와 나이만, 4에 이름·특성·오라·능력 구간", () => {
    const levels: IntelLevel[] = [0, 1, 2, 3, 4];
    for (let seed = 1; seed <= 70; seed += 1) {
      const s = years(newGame(seed, content), seed % 7).state;
      for (const k of Object.values(s.kingdoms)) {
        const names = k.royals.flatMap((x) => (x.profile === undefined ? [] : [x.profile.name]));
        for (const level of levels) {
          const view = projectReport(k, level, content, createRng(seed));
          const text = JSON.stringify(view);
          const keys = keysDeep(JSON.parse(text));
          if (level < 2) {
            expect(keys.has("adultPrincesses")).toBe(false);
            expect(keys.has("minorRoyals")).toBe(false);
          }
          if (level < 4) {
            for (const key of ["traits", "aura", "profile", "sex", "lead", "neg"]) {
              expect(keys.has(key), `${level}:${key}`).toBe(false);
            }
            // 이름은 따옴표째로 찾는다(다른 이름 「타타나」 안의 「타나」 같은 부분 일치는 누출이 아니다).
            for (const name of names) {
              expect(text.includes(`"${name}"`), `${level}:${name}`).toBe(false);
            }
          }
          if (view.level === 2 || view.level === 3) {
            expect(view.adultPrincesses).toEqual(
              k.royals
                .filter((x) => x.profile !== undefined)
                .map((x) => ({ royalId: x.id, age: x.age })),
            );
            expect(view.minorRoyals).toEqual(
              k.royals
                .filter((x) => x.age < r.adultAge)
                .map((x) => r.adultAge - x.age)
                .sort((a, b) => a - b),
            );
          }
          if (view.level === 4) {
            for (const p of view.adultPrincesses) {
              const royal = k.royals.find((x) => x.id === p.royalId)!;
              expect(p.name).toBe(royal.profile!.name);
              expect(p.traits).toEqual(royal.profile!.traits);
              const ability = royalAbility(royal.profile!, content);
              expect(p.abilityBand[1] - p.abilityBand[0]).toBe(10);
              expect(ability).toBeGreaterThanOrEqual(p.abilityBand[0]);
              expect(ability).toBeLessThanOrEqual(p.abilityBand[1]);
            }
          }
        }
      }
    }
  });
});
