import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import type { AnnualTaskId, SeasonTaskId } from "@content/schema";
import type { BattleResult, Side } from "@engine/battle/types";
import { createRng } from "@engine/rng";
import {
  annualPicks,
  annualTaskDone,
  chooseAnnual,
  drawAnnual,
  inspectorActive,
  judgeCouncil,
  seasonTaskDone,
} from "@game/council";
import { advanceWeek, declareExpedition, resolveExpeditionBattle } from "@game/expedition";
import { buildCost } from "@game/facilities";
import { seasonForecast } from "@game/forecast";
import { atRank, generalSlots } from "@game/levels";
import { buyUnit, marketAbilityCap, rollMarket } from "@game/market";
import { migrateV10toV11 } from "@game/migrations/v10to11";
import { newGame } from "@game/newGame";
import type { Result } from "@game/result";
import { parseSave, serializeGame } from "@game/save";
import { applyDecision, endSeason } from "@game/season";
import type { CouncilBase, FamilyMember, GameState, IntelReport } from "@game/types";
import { unitAbility } from "@game/units";
import { kingdomMarket } from "@game/world";

/** 5단계 T58: 마계 평의회. 기획서 5.3절, 작업 지시서 5단계 부록 A. 데이터 명세 11.9절. */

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
    fallenGenerals: [],
    events: [],
  };
}

function report(s: GameState, kingdomId: string, takenLevel: 1 | 2 | 3 | 4): IntelReport {
  return {
    kingdomId,
    level: takenLevel,
    takenAt: { ...s.clock },
    takenLevel,
    detected: false,
    snapshot: { level: 0, powerGauge: 5 },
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

/** 계절 과제 판정. before를 고쳐 after를 만든다. */
function season(
  id: SeasonTaskId,
  edit: (after: GameState, before: GameState) => void,
  base: CouncilBase = {},
): boolean {
  const before = newGame(3, content);
  const after = structuredClone(before);
  edit(after, before);
  return seasonTaskDone(id, base, before, after, content);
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

describe("계절 과제 판정 (작업 지시서 T58 부록 A)", () => {
  it("scout3: 이번 계절에 찍은 등급 3 이상 리포트", () => {
    expect(season("scout3", (a) => (a.intel.bern = report(a, "bern", 3)))).toBe(true);
    expect(season("scout3", (a) => (a.intel.bern = report(a, "bern", 2)))).toBe(false);
    expect(
      season("scout3", (a) => {
        a.intel.bern = report(a, "bern", 3);
        a.intel.bern.takenAt = { year: a.clock.year - 1, season: 3, week: 0 };
      }),
    ).toBe(false);
  });

  it("scoutTwo: 이번 계절에 서로 다른 왕국 둘", () => {
    expect(
      season("scoutTwo", (a) => {
        a.intel.bern = report(a, "bern", 1);
        a.intel.edel = report(a, "edel", 1);
      }),
    ).toBe(true);
    expect(season("scoutTwo", (a) => (a.intel.bern = report(a, "bern", 3)))).toBe(false);
  });

  for (const mark of ["dungeonClear", "fieldWin", "cleanWin"] as const) {
    it(`${mark}: 이번 계절의 전투 표시`, () => {
      expect(season(mark, (a) => a.council.marks.push({ mark, when: { ...a.clock } }))).toBe(true);
      expect(season(mark, () => undefined)).toBe(false);
      expect(
        season(mark, (a) =>
          a.council.marks.push({ mark, when: { ...a.clock, season: 1 as const } }),
        ),
      ).toBe(false);
    });
  }

  it("cohesion60: 계절 첫머리에 60 아래였던 부대가 60에 닿는다", () => {
    const s = newGame(3, content);
    const id = s.player.units[0]!.id;
    const base = { below60: [id] };
    expect(season("cohesion60", (a) => (a.player.units[0]!.cohesion = 60), base)).toBe(true);
    expect(season("cohesion60", (a) => (a.player.units[0]!.cohesion = 59), base)).toBe(false);
    // 처음부터 60 이상이던 부대는 세지 않는다.
    expect(season("cohesion60", (a) => (a.player.units[0]!.cohesion = 90), {})).toBe(false);
  });

  for (const [id, kind] of [
    ["foundUnit", "found.unit"],
    ["buyUnit", "market.buy"],
    ["sellUnit", "market.sell"],
  ] as const) {
    it(`${id}: 이번 계절 공물 내역의 ${kind}`, () => {
      expect(season(id, (a) => a.log.push({ when: { ...a.clock }, kind, amount: -100 }))).toBe(
        true,
      );
      expect(
        season(id, (a) =>
          a.log.push({ when: { year: a.clock.year - 1, season: 3, week: 0 }, kind, amount: -1 }),
        ),
      ).toBe(false);
    });
  }

  it("cutSupply: 이번 계절에 보급로가 끊긴 왕국", () => {
    expect(season("cutSupply", (a) => (a.kingdoms.sael!.supplyCutUntil = { ...a.clock }))).toBe(
      true,
    );
    expect(season("cutSupply", () => undefined)).toBe(false);
  });

  it("calmVassal: 속국 하나의 불만이 계절 첫머리보다 10 낮다", () => {
    const base = { unrest: { bern: 30 } };
    expect(season("calmVassal", (a) => vassal(a, "bern", 20), base)).toBe(true);
    expect(season("calmVassal", (a) => vassal(a, "bern", 21), base)).toBe(false);
  });

  it("trainAll: 출전 11칸 부대 모두 훈련 방침(계절 끝 처리 전 기준)", () => {
    const yes = (b: GameState) => {
      for (const id of Object.values(b.player.formation.cells)) {
        b.player.units.find((u) => u.id === id)!.drill = "front";
      }
    };
    const before = newGame(3, content);
    yes(before);
    expect(seasonTaskDone("trainAll", {}, before, before, content)).toBe(true);
    const id = Object.values(before.player.formation.cells)[0]!;
    before.player.units.find((u) => u.id === id)!.drill = null;
    expect(seasonTaskDone("trainAll", {}, before, before, content)).toBe(false);
  });

  it("calmVassal은 속국이 없으면 나오지 않고, 나머지 과제는 모두 나온다", () => {
    const seen = new Set<string>();
    let s = newGame(3, content);
    for (let i = 0; i < 80; i += 1) {
      seen.add(s.council.season!.id);
      s = endSeason(s, content);
    }
    expect(seen.has("calmVassal")).toBe(false);
    expect(seen.size).toBe(cc.season.tasks.length - 1);
  });
});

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
        a.council.marks.push({ mark: "fieldWin", when: { ...a.clock, season: 1 } }),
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
    expect(a.council.season).not.toBeNull();
    let x = a;
    let y = b;
    for (let i = 0; i < 6; i += 1) {
      x = endSeason(x, content);
      y = endSeason(y, content);
      expect(x.council).toEqual(y.council);
    }
    // 평의회는 게임 rng를 쓰지 않는다.
    const plain = structuredClone(a);
    plain.council.season = null;
    expect(endSeason(plain, content).rngState).toEqual(endSeason(a, content).rngState);
  });

  it("연간 과제는 봄에만, 제시된 것만, 하나(신임 80 이상이면 둘) 고른다", () => {
    const s = newGame(3, content);
    const [t1, t2, t3] = s.council.offer as [AnnualTaskId, AnnualTaskId, AnnualTaskId];
    const other = cc.annual.tasks.find((t) => !s.council.offer.includes(t))!;
    expect(chooseAnnual(s, other, content)).toEqual({ ok: false, error: "councilNotOffered" });
    const one = must(chooseAnnual(s, t1, content));
    expect(one.decisionsLeft).toBe(s.decisionsLeft);
    expect(chooseAnnual(one, t1, content)).toEqual({ ok: false, error: "councilChosen" });
    expect(chooseAnnual(one, t2, content)).toEqual({ ok: false, error: "councilChoiceDone" });
    const summer = structuredClone(s);
    summer.clock.season = 1;
    expect(chooseAnnual(summer, t1, content)).toEqual({ ok: false, error: "councilNotSpring" });
    // 기준값은 고를 때 적는다.
    vassal(s, "bern", 0);
    expect(must(chooseAnnual(s, t3, content)).council.annual[0]!.base.territories).toBe(1);
  });
});

describe("보상과 신임 (작업 지시서 T58)", () => {
  /** 계절 과제를 이룬 판과 못 이룬 판. */
  function seasonPair() {
    const s = newGame(3, content);
    s.council.season = { id: "foundUnit", base: {} };
    const won = structuredClone(s);
    won.log.push({ when: { ...s.clock }, kind: "found.unit", amount: 0 });
    return { lost: endSeason(s, content), won: endSeason(won, content), s };
  }

  it("계절 과제를 이루면 경험 30, 공물 40, 신임 +3. 못 이뤄도 벌은 없다", () => {
    const { lost, won, s } = seasonPair();
    expect(won.lord.xp - lost.lord.xp).toBe(cc.season.xp);
    expect(won.tribute - lost.tribute).toBe(cc.season.tribute);
    expect(won.log.filter((l) => l.kind === "council.reward")).toHaveLength(1);
    expect(won.council.trust).toBe(s.council.trust + 3);
    expect(lost.council.trust).toBe(s.council.trust);
    expect(won.council.last).toEqual([{ kind: "season", id: "foundUnit", done: true }]);
    expect(lost.council.last).toEqual([{ kind: "season", id: "foundUnit", done: false }]);
  });

  /** 겨울 끝에 treasury를 이룬(또는 못 이룬) 판. */
  function winter(trust: number, tribute: number) {
    const s = newGame(3, content);
    s.clock.season = 3;
    s.council.season = null;
    s.council.trust = trust;
    s.council.annual = [{ id: "treasury", base: {} }];
    s.tribute = tribute;
    return { s, next: endSeason(s, content) };
  }

  it("연간 과제를 이루면 경험 200, 특전 하나, 신임 +10. 못 이루면 신임 −10", () => {
    const won = winter(50, 5000);
    const control = structuredClone(won.s);
    control.council.annual = [];
    expect(won.next.lord.xp - endSeason(control, content).lord.xp).toBe(cc.annual.xp);
    expect(won.next.council.trust).toBe(60);
    expect(won.next.council.perks).toHaveLength(1);
    expect(cc.perks).toContain(won.next.council.perks[0]);
    // 새 봄: 고른 과제는 비고 새 과제 셋이 나온다.
    expect(won.next.clock.season).toBe(0);
    expect(won.next.council.annual).toEqual([]);
    expect(won.next.council.offer).toHaveLength(3);
    const lost = winter(50, 0);
    expect(lost.next.council.trust).toBe(40);
    expect(lost.next.council.perks).toEqual([]);
    // 신임은 0~100에 머문다.
    expect(winter(5, 0).next.council.trust).toBe(0);
    expect(winter(95, 5000).next.council.trust).toBe(100);
  });

  it("신임 30 경계: 29면 감찰관이 수입의 10%를 걷고 특전이 막힌다. 30이면 없다", () => {
    const s = newGame(3, content);
    s.council.trust = 29;
    expect(inspectorActive(s, content)).toBe(true);
    const f = seasonForecast(s, content);
    const income = f.lines
      .filter((l) => l.kind === "income.home" || l.kind === "income.territory")
      .reduce((a, l) => a + l.amount, 0);
    const cut = -Math.floor(income * cc.inspectorCut);
    expect(cut).toBeLessThan(0);
    expect(f.lines.find((l) => l.kind === "council.inspector")!.amount).toBe(cut);
    const next = endSeason(s, content);
    expect(next.log.find((l) => l.kind === "council.inspector")!.amount).toBe(cut);

    const ok30 = structuredClone(s);
    ok30.council.trust = 30;
    expect(inspectorActive(ok30, content)).toBe(false);
    expect(endSeason(ok30, content).log.some((l) => l.kind === "council.inspector")).toBe(false);

    // 특전: 29에서는 설계도가 듣지 않고, 연간 과제를 이뤄도 받지 못한다.
    s.council.perks = ["blueprint"];
    ok30.council.perks = ["blueprint"];
    const plain = buildCost(newGame(3, content), "training", content);
    expect(buildCost(s, "training", content)).toBe(plain);
    expect(buildCost(ok30, "training", content)).toBe(Math.floor(plain * 0.7));
    expect(winter(15, 5000).next.council.perks).toEqual([]);
    // 이뤄서 30에 닿으면 받는다(신임을 먼저 올린다).
    expect(winter(20, 5000).next.council.perks).toHaveLength(1);
  });

  it("신임 80 경계: 79면 연간 과제 하나, 80이면 둘", () => {
    const s = newGame(3, content);
    const [t1, t2] = s.council.offer as [AnnualTaskId, AnnualTaskId];
    s.council.trust = 79;
    expect(annualPicks(s, content)).toBe(1);
    expect(chooseAnnual(must(chooseAnnual(s, t1, content)), t2, content)).toEqual({
      ok: false,
      error: "councilChoiceDone",
    });
    s.council.trust = 80;
    expect(annualPicks(s, content)).toBe(2);
    const two = must(chooseAnnual(must(chooseAnnual(s, t1, content)), t2, content));
    expect(two.council.annual.map((a) => a.id)).toEqual([t1, t2]);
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
    s.council.marks = [{ mark: "fieldWin", when: { ...s.clock } }];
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

  it("야전 승리, 패주 없으면 cleanWin, 중견국이면 middleWin. 지면 없다", () => {
    const { s, cells } = atBattle();
    expect(marks(must(resolveExpeditionBattle(s, fake("a"), content)))).toEqual([
      "cleanWin",
      "fieldWin",
    ]);
    expect(
      marks(must(resolveExpeditionBattle(s, fake("a", { a: [cells[0]!], b: [] }), content))),
    ).toEqual(["fieldWin"]);
    expect(marks(must(resolveExpeditionBattle(s, fake("b"), content)))).toEqual([]);
    const middle = structuredClone(s);
    middle.expeditions[0]!.targetId = "harmat";
    expect(marks(must(resolveExpeditionBattle(middle, fake("a"), content)))).toContain("middleWin");
  });

  it("던전 클리어와 보급로 끊기가 그 계절 과제로 판정된다", () => {
    let s = atRank(newGame(4, content), "fiend", content);
    vassal(s, "bern", 0);
    const cells = Object.values(s.player.formation.cells) as string[];
    s = must(
      declareExpedition(
        s,
        { kind: "dungeon", id: "saelSeaRoad" },
        cells,
        s.player.formation.reserves,
        content,
      ),
    );
    for (let i = 0; i < 20 && s.expeditions[0]!.phase !== "battle"; i += 1) {
      s = must(advanceWeek(s, "continue", content));
    }
    s = must(resolveExpeditionBattle(s, fake("a"), content));
    expect(marks(s)).toEqual(["cleanWin", "dungeonClear"]);
    expect(seasonTaskDone("dungeonClear", {}, s, s, content)).toBe(true);
    expect(seasonTaskDone("cutSupply", {}, s, s, content)).toBe(true);
  });
});

describe("세이브 10 → 11 (작업 지시서 T58)", () => {
  it("평의회 시작값을 넣고, 두 번 적용해도 같다", () => {
    const raw = { saveVersion: 10 };
    const once = migrateV10toV11(raw, content);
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
    expect(migrateV10toV11(once, content)).toEqual(once);
  });
});
