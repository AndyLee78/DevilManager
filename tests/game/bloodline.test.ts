import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { createRng } from "@engine/rng";
import { rollBirth } from "@game/birth";
import { bloodCandidates, rollBloodTrial } from "@game/bloodline";
import { comingOfAge, rollAptitude } from "@game/education";
import { armyFrom } from "@game/expedition";
import { parseSave, serializeGame } from "@game/save";
import type { Child, FamilyMember, GameState, GeneralState, RankId, TraitId } from "@game/types";

/** T146: 혈통 각성(기획서 16.1절). 저장은 잿불(창성) 군주, 마왕, 어머니 하나가 창성이다. */

const content = loadContent();
const rule = content.campaign.bloodline;
const text = readFileSync("tests/fixtures/saves/v26-grown.json", "utf8");

function load(rank: RankId = "greatDemon"): GameState {
  const r = parseSave(text, content);
  if (!r.ok) throw new Error(r.error);
  r.state.lord.rank = rank;
  return r.state;
}
const mother = (s: GameState, traits: TraitId[]): FamilyMember => {
  const m = s.family.find((x) => x.id === "arden-r1")!;
  m.profile.traits = traits;
  return m;
};
const N = 2000;
/** 아이를 n번 낳아 깨어난 몫. */
function share(rank: RankId, traits: TraitId[], n = N): number {
  const s = load(rank);
  const m = mother(s, traits);
  let hit = 0;
  for (let i = 0; i < n; i += 1) {
    s.children = [];
    const { child, news } = rollBirth(s, m, 1, content, createRng(i))!;
    if (child.bloodTrait === undefined) {
      expect(news.textKey).toBe("news.person.birth");
      continue;
    }
    hit += 1;
    expect(child.traits).toEqual([child.bloodTrait]);
    expect(news).toMatchObject({ textKey: "news.person.birthBlood", params: { trait: "spear" } });
  }
  return hit / n;
}

describe("출생", () => {
  it("대악마부터 부모가 같은 특성이면 25%로 깨어난다", () => {
    // 표준 오차 sqrt(0.25×0.75/2000) ≈ 1%p
    for (const rank of ["greatDemon", "overlord"] as const) {
      const p = share(rank, ["spear", "arcana"]);
      expect(p).toBeGreaterThan(rule.chance - 0.04);
      expect(p).toBeLessThan(rule.chance + 0.04);
    }
  });

  it("등급이 모자라거나 특성이 다르면 깨어나지 않는다", () => {
    expect(share("archdemon", ["spear"], 300)).toBe(0);
    expect(share("greatDemon", ["fortress"], 300)).toBe(0);
  });

  it("판정은 아이의 나머지를 바꾸지 않는다", () => {
    const born = (rank: RankId) => {
      const s = load(rank);
      // 군주의 능력은 등급마다 다르므로 시드는 빼고 본다.
      const { bloodTrait, seed, ...rest } = rollBirth(
        s,
        mother(s, ["spear"]),
        1,
        content,
        createRng(5),
      )!.child;
      void [bloodTrait, seed];
      return rest;
    };
    expect(born("greatDemon")).toEqual(born("archdemon"));
  });
});

describe("어른이 된 뒤", () => {
  const child = (trait: TraitId, awake: boolean): Child => ({
    ...load().children![0]!,
    traits: [trait],
    education: [],
    ...(awake ? { bloodTrait: trait } : {}),
  });
  const grown = (c: Child): GeneralState =>
    comingOfAge(c, content, { year: 30, season: 0, week: 0 });

  it.each([
    ["spear", "B", "B"],
    ["fortress", "F", "F"],
    ["riding", "flank", "F"],
  ] as const)("%s은 그 열의 적성이 정해진다", (trait, aptitude, row) => {
    for (let i = 0; i < 50; i += 1) {
      const c = child(trait, true);
      c.aptitude = rollAptitude(c, content, createRng(i));
      expect(c.aptitude).toBe(aptitude);
      expect(grown(c)).toMatchObject({ naturalRow: row, traits: [trait], bloodTrait: trait });
    }
  });

  it("비술은 적성을 정하지 않고 정신이 10 오른다. 상한은 넘지 않는다", () => {
    const rows = new Set(
      Array.from({ length: 200 }, (_, i) =>
        rollAptitude(child("arcana", true), content, createRng(i)),
      ),
    );
    expect(rows.size).toBeGreaterThan(1);
    const [plain, awake] = [child("arcana", false), child("arcana", true)];
    plain.seed.stats.mind = awake.seed.stats.mind = 50;
    expect(grown(awake).stats.mind - grown(plain).stats.mind).toBeCloseTo(rule.arcanaMind, 9);
    awake.seed.stats.mind = 1000;
    expect(grown(awake).stats.mind).toBe(content.campaign.birth.statCap);
  });

  it("깨어나지 않은 자식도 혈통 특성은 간직한다. 특성이 없으면 칸이 없다", () => {
    expect(grown(child("spear", false))).toMatchObject({ traits: ["spear"] });
    expect(grown(child("spear", false)).bloodTrait).toBeUndefined();
    expect("traits" in grown({ ...child("spear", false), traits: [] })).toBe(false);
  });
});

/** 첫 부대를 이끄는 장군을 바꿔 끼운다. */
function leading(over: Partial<GeneralState>, rank: RankId = "greatDemon") {
  const s = load(rank);
  const g = s.player.generals.find((x) => x.origin === "family")!;
  Object.assign(g, over);
  for (const u of s.player.units) if (u.generalId === g.id) delete u.generalId;
  const unit = s.player.units[0]!;
  unit.generalId = g.id;
  return { s, g, unit };
}

describe("시련 던전을 이긴 뒤", () => {
  const spear: Partial<GeneralState> = {
    origin: "prince",
    traits: ["arcana", "spear"],
    loyalty: 60,
  };

  it("군주와 같은 특성을 지닌 왕자와 가문의 자식만 판정한다", () => {
    for (const origin of ["prince", "family"] as const) {
      const { s, g, unit } = leading({ ...spear, origin });
      expect(bloodCandidates(s, [unit.id], content)).toEqual([g]);
      expect(bloodCandidates(s, [], content)).toEqual([]);
    }
    for (const origin of ["retainer", "surrendered", "exile", "awakened"] as const) {
      const { s, unit } = leading({ ...spear, origin });
      expect(bloodCandidates(s, [unit.id], content)).toEqual([]);
    }
  });

  it("등급, 특성, 태업, 이미 깨어난 피, 은퇴를 본다", () => {
    const none = [
      leading(spear, "archdemon"),
      leading({ ...spear, traits: ["arcana"] }),
      leading({ ...spear, loyalty: 5 }),
      leading({ ...spear, bloodTrait: "spear" }),
      leading({ ...spear, retired: true }),
    ];
    for (const { s, unit } of none) expect(bloodCandidates(s, [unit.id], content)).toEqual([]);
  });

  it("25%로 깨어나고, 열의 적성과 소식이 붙는다. 두 번 깨어나지 않는다", () => {
    let hit = 0;
    const base = leading({ ...spear, naturalRow: "M" });
    const before = structuredClone(base.g);
    const s = base.s;
    const at = s.player.generals.indexOf(base.g);
    for (let i = 0; i < N; i += 1) {
      s.player.generals[at] = structuredClone(before);
      const { awakened, news } = rollBloodTrial(s, [base.unit.id], content, createRng(i));
      if (awakened.length === 0) {
        expect(news).toEqual([]);
        continue;
      }
      hit += 1;
      expect(awakened[0]).toMatchObject({ id: base.g.id, bloodTrait: "spear", naturalRow: "B" });
      expect(news[0]).toMatchObject({ textKey: "news.person.bloodAwakened" });
      expect(rollBloodTrial(s, [base.unit.id], content, createRng(i)).awakened).toEqual([]);
    }
    expect(hit / N).toBeGreaterThan(rule.chance - 0.04);
    expect(hit / N).toBeLessThan(rule.chance + 0.04);
  });

  it("전투 입력에 실리고 저장했다 읽어도 남는다", () => {
    const { s, g, unit } = leading({ ...spear, bloodTrait: "spear" });
    const f = { cells: { F1: unit.id }, reserves: [] };
    const army = armyFrom([unit], s.player.generals, f, undefined, [], content);
    expect(army.units[0]!.general).toMatchObject({ id: g.id, bloodTrait: "spear" });
    const back = parseSave(serializeGame(s), content);
    if (!back.ok) throw new Error(back.error);
    expect(back.state.player.generals.find((x) => x.id === g.id)!.bloodTrait).toBe("spear");
  });
});
