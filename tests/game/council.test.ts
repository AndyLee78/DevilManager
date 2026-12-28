import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import type { AnnualTaskId } from "@content/schema";
import type { BattleResult, Side } from "@engine/battle/types";
import { createRng } from "@engine/rng";
import { annualTaskDone, chooseAnnual, drawAnnual, judgeCouncil } from "@game/council";
import { advanceWeek, declareExpedition, resolveExpeditionBattle } from "@game/expedition";
import { buildCost } from "@game/facilities";
import { atRank, generalSlots } from "@game/levels";
import { buyUnit, marketAbilityCap, rollMarket } from "@game/market";
import { migrateV10toV11 } from "@game/migrations/v10to11";
import { migrateV16toV17 } from "@game/migrations/v16to17";
import { newGame } from "@game/newGame";
import type { Result } from "@game/result";
import { parseSave, serializeGame } from "@game/save";
import { applyDecision, endSeason } from "@game/season";
import type { CouncilBase, FamilyMember, GameState } from "@game/types";
import { unitAbility } from "@game/units";
import { kingdomMarket } from "@game/world";

/** 5단계 T58: 마계 평의회. 계절 과제와 신임은 T73에서 없앴다(Q-041). 기획서 5.3절, 작업 지시서 5단계 부록 A. 데이터 명세 11.9절. */

const content = loadContent();
const cc = content.campaign.council;

function must(r: Result<GameState>): GameState {
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

function fake(winner: Side, out: Record<Side, string[]> = { a: [], b: [] }): BattleResult {
  return {
    winner,
    reason: "rout",
    endRound: 4,
    duels: [],
    survivors: { a: 11, b: 11 },
    outUnits: out,
    fielded: { a: [], b: [] },
    stood: { a: [], b: [] },
    fallenGenerals: [],
    events: [],
  };
}

function vassal(s: GameState, id: string, unrest: number): void {
  s.territories[id] = {
    kingdomId: id,
    status: "vassal",
    since: { ...s.clock },
    garrison: [],
    unrest,
    tax: 0.5,
  };
}

/** 연간 과제 판정(그해 겨울 끝). */
function annual(
  id: AnnualTaskId,
  edit: (after: GameState) => void,
  base: CouncilBase = {},
  failed = false,
): boolean {
  const after = newGame(3, content);
  after.clock.season = 3;
  edit(after);
  return annualTaskDone(id, base, failed, after, content);
}

describe("연간 과제 판정 (작업 지시서 T58 부록 A)", () => {
  it("vassalSea: 올해 새로 속국이 된 해상 왕국", () => {
    expect(content.kingdoms.find((k) => k.id === "sael")!.cultures).toContain(cc.goals.seaCulture);
    expect(annual("vassalSea", (a) => vassal(a, "sael", 0), { vassals: [] })).toBe(true);
    expect(annual("vassalSea", (a) => vassal(a, "sael", 0), { vassals: ["sael"] })).toBe(false);
    expect(annual("vassalSea", (a) => vassal(a, "edel", 0), { vassals: [] })).toBe(false);
  });

  it("twoVeterans: 연말에 연대 80 부대 둘", () => {
    expect(
      annual("twoVeterans", (a) => {
        a.player.units[0]!.cohesion = 80;
        a.player.units[1]!.cohesion = 85;
      }),
    ).toBe(true);
    expect(
      annual("twoVeterans", (a) => {
        for (const u of a.player.units) u.cohesion = 50;
        a.player.units[0]!.cohesion = 80;
      }),
    ).toBe(false);
  });

  it("adultGeneral: 올해 새로 든 가문 출신 장군", () => {
    const grow = (a: GameState) =>
      a.player.generals.push({
        ...structuredClone(a.player.generals[0]!),
        id: "p-kid",
        origin: "family",
      });
    expect(annual("adultGeneral", grow, { familyGenerals: [] })).toBe(true);
    expect(annual("adultGeneral", grow, { familyGenerals: ["p-kid"] })).toBe(false);
  });

  it("newTerritory: 영지 수가 늘었다", () => {
    expect(annual("newTerritory", (a) => vassal(a, "bern", 0), { territories: 0 })).toBe(true);
    expect(annual("newTerritory", (a) => vassal(a, "bern", 0), { territories: 1 })).toBe(false);
  });

  it("marriage: 올해의 혼인", () => {
    const wed = (year: number) => (a: GameState) => {
      const royal = Object.values(a.kingdoms)
        .flatMap((k) => k.royals)
        .find((r) => r.profile)!;
      const m: FamilyMember = {
        id: royal.id,
        kingdomId: "edel",
        age: 20,
        profile: royal.profile!,
        affinity: 80,
        joinedBy: "courtship",
        policy: { gift: false, event: false },
        joinedAt: { ...a.clock },
        marriedAt: { ...a.clock, year },
      };
      a.family = [m];
    };
    const s = newGame(3, content);
    expect(annual("marriage", wed(s.clock.year))).toBe(true);
    expect(annual("marriage", wed(s.clock.year - 1))).toBe(false);
  });

  it("middleWin: 올해의 중견국 야전 승리 표시", () => {
    expect(
      annual("middleWin", (a) =>
        a.council.marks.push({ mark: "middleWin", when: { ...a.clock, season: 1 } }),
      ),
    ).toBe(true);
    expect(
      annual("middleWin", (a) =>
        a.council.marks.push({
          mark: "middleWin",
          when: { ...a.clock, year: a.clock.year - 1, season: 1 },
        }),
      ),
    ).toBe(false);
  });

  it("treasury: 연말 공물 1,500 이상", () => {
    expect(cc.goals.treasury).toBe(1500);
    expect(annual("treasury", (a) => (a.tribute = 1500))).toBe(true);
    expect(annual("treasury", (a) => (a.tribute = 1499))).toBe(false);
  });

  it("lowThreat: 계절 끝마다 위협도 50 아래여야 하고, 한 번이라도 넘으면 실패", () => {
    const s = newGame(3, content);
    s.council.annual = [{ id: "lowThreat", base: {} }];
    const after = structuredClone(s);
    after.lord.threat = 49;
    judgeCouncil(s, after, content);
    expect(after.council.annual[0]!.failed).toBeUndefined();
    after.lord.threat = 50;
    judgeCouncil(s, after, content);
    expect(after.council.annual[0]!.failed).toBe(true);
    expect(annual("lowThreat", (a) => (a.lord.threat = 10), {}, true)).toBe(false);
    expect(annual("lowThreat", (a) => (a.lord.threat = 10), {}, false)).toBe(true);
  });

  it("fullSlots: 계절 끝마다 장군이 붙은 부대가 장군 슬롯 수 이상", () => {
    const s = newGame(3, content);
    s.council.annual = [{ id: "fullSlots", base: {} }];
    const slots = generalSlots(s, content);
    s.player.units.forEach((u, i) => {
      if (i < slots) u.generalId = s.player.generals[0]!.id;
      else delete u.generalId;
    });
    const after = structuredClone(s);
    judgeCouncil(s, after, content);
    expect(after.council.annual[0]!.failed).toBeUndefined();
    delete s.player.units[0]!.generalId;
    judgeCouncil(s, after, content);
    expect(after.council.annual[0]!.failed).toBe(true);
  });
});

describe("과제 뽑기 (작업 지시서 T58)", () => {
  it("연간 과제는 셋, 위협도와 영토 과제는 함께 나오거나 함께 빠진다", () => {
    for (let i = 0; i < 200; i += 1) {
      const got = drawAnnual(createRng([i, 7, 11, 13]), content);
      expect(got).toHaveLength(cc.annual.offer);
      expect(new Set(got).size).toBe(got.length);
      expect(got.includes("lowThreat")).toBe(got.includes("newTerritory"));
    }
  });

  it("같은 시드는 같은 과제를 낸다", () => {
    const a = newGame(9, content);
    const b = newGame(9, content);
    expect(a.council).toEqual(b.council);
    expect(a.council.offer).toHaveLength(3);
    let x = a;
    let y = b;
    for (let i = 0; i < 6; i += 1) {
      x = endSeason(x, content);
      y = endSeason(y, content);
      expect(x.council).toEqual(y.council);
    }
    // 평의회는 게임 rng를 쓰지 않는다.
    const plain = structuredClone(a);
    plain.council.offer = [];
    expect(endSeason(plain, content).rngState).toEqual(endSeason(a, content).rngState);
  });

  it("연간 과제는 봄에만, 제시된 것만, 하나만 고른다", () => {
    const s = newGame(3, content);
    const [t1, t2, t3] = s.council.offer as [AnnualTaskId, AnnualTaskId, AnnualTaskId];
    const other = cc.annual.tasks.find((t) => !s.council.offer.includes(t))!;
    expect(chooseAnnual(s, other)).toEqual({ ok: false, error: "councilNotOffered" });
    const one = must(chooseAnnual(s, t1));
    expect(one.decisionsLeft).toBe(s.decisionsLeft);
    expect(chooseAnnual(one, t1)).toEqual({ ok: false, error: "councilChosen" });
    expect(chooseAnnual(one, t2)).toEqual({ ok: false, error: "councilChoiceDone" });
    const summer = structuredClone(s);
    summer.clock.season = 1;
    expect(chooseAnnual(summer, t1)).toEqual({ ok: false, error: "councilNotSpring" });
    // 기준값은 고를 때 적는다.
    vassal(s, "bern", 0);
    expect(must(chooseAnnual(s, t3)).council.annual[0]!.base.territories).toBe(1);
  });
});

describe("보상 (작업 지시서 T58, T73)", () => {
  /** 겨울 끝에 treasury를 이룬(또는 못 이룬) 판. */
  function winter(tribute: number) {
    const s = newGame(3, content);
    s.clock.season = 3;
    s.council.annual = [{ id: "treasury", base: {} }];
    s.tribute = tribute;
    return { s, next: endSeason(s, content) };
  }

  it("연간 과제를 이루면 경험과 특전 하나, 새 봄에 새 과제 셋이 나온다", () => {
    const won = winter(5000);
    const control = structuredClone(won.s);
    control.council.annual = [];
    const plain = endSeason(control, content);
    expect(won.next.lord.xp - plain.lord.xp).toBe(cc.annual.xp);
    expect(won.next.tribute).toBe(plain.tribute);
    expect(won.next.council.perks).toHaveLength(1);
    expect(cc.perks).toContain(won.next.council.perks[0]);
    expect(won.next.council.last).toEqual([{ id: "treasury", done: true }]);
    expect(won.next.clock.season).toBe(0);
    expect(won.next.council.annual).toEqual([]);
    expect(won.next.council.offer).toHaveLength(3);
  });

  it("못 이뤄도 벌이 없다: 과제를 고르지 않은 판과 경험, 공물, 특전이 같다", () => {
    const lost = winter(0);
    const control = structuredClone(lost.s);
    control.council.annual = [];
    const plain = endSeason(control, content);
    expect(lost.next.council.last).toEqual([{ id: "treasury", done: false }]);
    expect({ ...lost.next, council: plain.council }).toEqual(plain);
    expect(lost.next.council.perks).toEqual([]);
  });

  it("연간 과제는 봄에만 새로 나오고 다른 계절에는 그대로다", () => {
    const s = newGame(3, content);
    const summer = endSeason(s, content);
    expect(summer.council.offer).toEqual(s.council.offer);
    expect(summer.council.last).toEqual([]);
  });
});

describe("특전 (작업 지시서 T58)", () => {
  it("시설 설계도: 다음 건설비 −30%, 한 번 쓰면 사라진다", () => {
    const s = newGame(3, content);
    s.tribute = 10000;
    const plain = buildCost(s, "training", content);
    s.council.perks = ["blueprint"];
    expect(buildCost(s, "training", content)).toBe(Math.floor(plain * (1 - cc.blueprintDiscount)));
    const built = must(applyDecision(s, { kind: "build", facility: "training" }, content));
    expect(built.tribute).toBe(s.tribute - Math.floor(plain * 0.7));
    expect(built.council.perks).toEqual([]);
  });

  it("희귀 매물 우선권: 다음 시장에 상한 +5 매물 하나. 상한을 넘어도 사고, 왕국은 사지 않는다", () => {
    const s = atRank(newGame(3, content), "fiend", content);
    s.tribute = 100000;
    const cap = marketAbilityCap(s, content)!;
    const plain = structuredClone(s);
    rollMarket(plain, content);
    s.council.perks = ["rareListing"];
    rollMarket(s, content);
    const rare = s.market.listings.filter((l) => l.rare === true);
    expect(rare).toHaveLength(1);
    expect(s.council.perks).toEqual([]);
    expect(unitAbility(rare[0]!.unit, content)).toBeGreaterThan(cap);
    expect(rare[0]!.unit.foundStat).toBe(cap + cc.rareListingOverCap);
    expect(rare[0]!.contract).toBeUndefined();
    // 다른 매물은 그대로다.
    expect(s.market.listings.filter((l) => l.rare !== true)).toEqual(plain.market.listings);
    const bought = must(buyUnit(s, rare[0]!.id, content));
    expect(bought.player.units).toHaveLength(s.player.units.length + 1);
    // 왕국 시장은 희귀 매물을 집지 않는다.
    const only = structuredClone(s);
    only.market.listings = rare;
    const sure = structuredClone(content);
    sure.campaign.market.kingdom.buy = 1;
    for (const k of sure.kingdoms) k.cultures = [rare[0]!.culture];
    kingdomMarket(only, sure, createRng([1, 2, 3, 4]), only.clock);
    expect(only.market.listings).toEqual(rare);
  });

  it("세이브에 남는다", () => {
    const s = newGame(3, content);
    s.council.perks = ["blueprint"];
    s.council.marks = [{ mark: "middleWin", when: { ...s.clock } }];
    s.council.annual = [{ id: "lowThreat", base: { territories: 0 }, failed: true }];
    expect(must(parseSave(serializeGame(s), content)).council).toEqual(s.council);
  });
});

describe("전투 표시 (작업 지시서 T58)", () => {
  function atBattle(): { s: GameState; cells: string[] } {
    let s = atRank(newGame(3, content), "demon", content);
    const cells = Object.values(s.player.formation.cells) as string[];
    s = must(
      declareExpedition(
        s,
        { kind: "kingdom", id: "edel" },
        cells,
        s.player.formation.reserves,
        content,
      ),
    );
    while (s.expeditions[0]!.phase !== "battle") s = must(advanceWeek(s, "continue", content));
    return { s, cells };
  }
  const marks = (s: GameState) => s.council.marks.map((m) => m.mark).sort();

  it("중견국 야전 승리만 middleWin. 약소국이거나 지면 없다", () => {
    const { s } = atBattle();
    expect(marks(must(resolveExpeditionBattle(s, fake("a"), content)))).toEqual([]);
    const middle = structuredClone(s);
    middle.expeditions[0]!.targetId = "harmat";
    expect(marks(must(resolveExpeditionBattle(middle, fake("a"), content)))).toEqual(["middleWin"]);
    expect(marks(must(resolveExpeditionBattle(middle, fake("b"), content)))).toEqual([]);
  });
});

describe("세이브 10 → 11 (작업 지시서 T58)", () => {
  it("평의회 시작값을 넣고, 두 번 적용해도 같다", () => {
    const raw = { saveVersion: 10 };
    const once = migrateV10toV11(raw);
    expect(raw).toEqual({ saveVersion: 10 });
    expect(once.council).toEqual({
      trust: 50,
      season: null,
      offer: [],
      annual: [],
      perks: [],
      marks: [],
      last: [],
    });
    expect(migrateV10toV11(once)).toEqual(once);
  });
});

describe("세이브 16 → 17: 계절 과제와 신임을 없앤다 (T73)", () => {
  /** 세이브 16의 평의회를 가진 판. 신임 80으로 연간 과제 둘을 골랐다. */
  function old(): Record<string, unknown> {
    const s = newGame(3, content);
    const when = { ...s.clock };
    return {
      ...JSON.parse(serializeGame(s)),
      saveVersion: 16,
      council: {
        trust: 85,
        season: { id: "cohesion60", base: { below60: ["p-u1"], unrest: { bern: 30 } } },
        offer: ["treasury", "marriage", "fullSlots"],
        annual: [
          { id: "treasury", base: { territories: 1, unrest: {}, below60: [] } },
          { id: "fullSlots", base: {}, failed: true },
        ],
        perks: ["blueprint"],
        marks: [
          { mark: "fieldWin", when },
          { mark: "middleWin", when },
          { mark: "cleanWin", when },
        ],
        last: [
          { kind: "season", id: "foundUnit", done: true },
          { kind: "annual", id: "marriage", done: false },
        ],
      },
    };
  }

  it("연간 과제 둘과 특전은 남고, 계절 과제·신임·그 표시는 사라진다", () => {
    const raw = old();
    const text = JSON.stringify(raw);
    const s = must(parseSave(text, content));
    expect(s.council).toEqual({
      offer: ["treasury", "marriage", "fullSlots"],
      annual: [
        { id: "treasury", base: { territories: 1 } },
        { id: "fullSlots", base: {}, failed: true },
      ],
      perks: ["blueprint"],
      marks: [{ mark: "middleWin", when: s.clock }],
      last: [{ id: "marriage", done: false }],
    });
    const once = migrateV16toV17(raw);
    expect(JSON.stringify(raw)).toBe(text);
    expect(migrateV16toV17(once)).toEqual(once);
  });

  it("낮은 신임으로 저장한 판도 불러온 뒤에는 수입을 떼이지 않고 특전을 쓴다", () => {
    const raw = old();
    (raw.council as Record<string, unknown>).trust = 10;
    const s = must(parseSave(JSON.stringify(raw), content));
    const plain = buildCost(newGame(3, content), "training", content);
    expect(buildCost(s, "training", content)).toBe(Math.floor(plain * (1 - cc.blueprintDiscount)));
    expect(endSeason(s, content).log.some((l) => l.kind.startsWith("council"))).toBe(false);
  });

  it("골라 둔 과제 둘은 겨울 끝에 모두 판정한다", () => {
    const s = must(parseSave(JSON.stringify(old()), content));
    s.clock.season = 3;
    s.tribute = 5000;
    expect(endSeason(s, content).council.last).toEqual([
      { id: "treasury", done: true },
      { id: "fullSlots", done: false },
    ]);
  });
});
