import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { t } from "@content/text";
import type { BattleResult, Side } from "@engine/battle/types";
import { createRng } from "@engine/rng";
import { autoRun } from "@game/autoplay";
import {
  CONQUEST_STEPS,
  conquer,
  conquestChoices,
  conquestNetIncome,
  conquestPreview,
  generalFate,
  type ConquestStep,
} from "@game/conquest";
import { conquestOutlook } from "@game/conquestOutlook";
import { advanceWeek, declareExpedition, resolveExpeditionBattle } from "@game/expedition";
import { mapView, seasonForecast } from "@game/forecast";
import { sendScout } from "@game/intel";
import { atRank } from "@game/levels";
import { newGame } from "@game/newGame";
import type { Result } from "@game/result";
import { parseSave, serializeGame } from "@game/save";
import { endSeason } from "@game/season";
import { isAdjacent, territoryIncome } from "@game/territory";
import type { GameState } from "@game/types";
import { ConquestCards } from "@ui/campaign/ConquestCards";

/** 3단계 T32: 점령 처리. 기획서 18.1절. */

const content = loadContent();
const c = content.campaign.conquest;
const TARGET = "edel";
const def = content.kingdoms.find((k) => k.id === TARGET)!;

function must(r: Result<GameState>): GameState {
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

function fake(winner: Side): BattleResult {
  return {
    winner,
    reason: "rout",
    endRound: 4,
    duels: [],
    survivors: { a: 11, b: 11 },
    outUnits: { a: [], b: [] },
    fallenGenerals: [],
    events: [],
  };
}

/** 악마 등급으로 원정해 야전과 공성을 이기고 점령 선택(conquest)에 선다. */
function atConquest(seed = 3, tweak?: (s: GameState) => GameState): GameState {
  let s = atRank(newGame(seed, content), "demon", content);
  if (tweak !== undefined) s = tweak(s);
  const cells = Object.values(s.player.formation.cells) as string[];
  s = must(
    declareExpedition(
      s,
      { kind: "kingdom", id: TARGET },
      cells,
      s.player.formation.reserves,
      content,
    ),
  );
  while (s.expeditions[0]!.phase !== "battle") s = must(advanceWeek(s, "continue", content));
  s = must(resolveExpeditionBattle(s, fake("a"), content));
  s = must(advanceWeek(s, "continue", content));
  s = must(resolveExpeditionBattle(s, fake("b"), content));
  expect(s.expeditions[0]!.phase).toBe("conquest");
  return s;
}

describe("점령 처리 (작업 지시서 T32)", () => {
  const base = atConquest();

  it("순서: 선택 → 위협도 → 왕국군 → 장군 → 왕족 → 영지 → 속국 초기값", () => {
    expect(CONQUEST_STEPS).toEqual([
      "choice",
      "threat",
      "army",
      "generals",
      "royals",
      "territory",
      "vassalInit",
    ]);
    const seen: {
      step: ConquestStep;
      threat: number;
      units: number;
      generals: number;
      t: boolean;
      unrest?: number;
    }[] = [];
    must(
      conquer(base, "vassal", content, (step, s) => {
        const t = s.territories[TARGET];
        seen.push({
          step,
          threat: s.lord.threat,
          units: s.kingdoms[TARGET]!.units.length,
          generals: s.kingdoms[TARGET]!.generals.length,
          t: t !== undefined,
          ...(t?.unrest === undefined ? {} : { unrest: t.unrest }),
        });
      }),
    );
    expect(seen.map((x) => x.step)).toEqual([...CONQUEST_STEPS]);
    const at = (step: ConquestStep) => seen.find((x) => x.step === step)!;
    expect(at("choice").threat).toBe(base.lord.threat);
    expect(at("threat").threat).toBe(base.lord.threat + c.threat.vassal);
    expect(at("generals").t).toBe(false);
    expect(at("territory").t).toBe(true);
    expect(at("territory").unrest).toBeUndefined();
    expect(at("vassalInit").unrest).toBe(c.vassalStartUnrest);

    const ruin: { step: ConquestStep; units: number; generals: number; t: boolean }[] = [];
    must(
      conquer(base, "ruin", content, (step, s) => {
        ruin.push({
          step,
          units: s.kingdoms[TARGET]!.units.length,
          generals: s.kingdoms[TARGET]!.generals.length,
          t: s.territories[TARGET] !== undefined,
        });
      }),
    );
    const r = (step: ConquestStep) => ruin.find((x) => x.step === step)!;
    // 왕국군 해산은 장군 판정보다 먼저, 장군은 영지보다 먼저.
    expect(r("threat").units).toBeGreaterThan(0);
    expect(r("army").units).toBe(0);
    expect(r("army").generals).toBeGreaterThan(0);
    expect(r("generals").generals).toBe(0);
    expect(r("generals").t).toBe(false);
    expect(r("territory").t).toBe(true);
  });

  it("멸망: 해산, 노획, 위협도 +8, 영지 100%, 등급 4, 점령 경험, 회군", () => {
    const s = must(conquer(base, "ruin", content));
    const k = s.kingdoms[TARGET]!;
    expect(k.units).toHaveLength(0);
    expect(k.generals).toHaveLength(0);
    // 해산된 부대는 이적 시장의 해산 부대가 된다(5단계 T53).
    expect(s.market.disbanded.map((d) => d.unit.id)).toEqual(
      base.kingdoms[TARGET]!.units.map((u) => u.id),
    );
    expect(s.lord.threat).toBe(base.lord.threat + c.threat.ruin);
    const loot = def.production * c.ruinLootSeasons;
    expect(s.log.at(-1)).toEqual({ when: s.clock, kind: "conquest.loot", amount: loot });
    expect(s.tribute).toBe(base.tribute + loot);
    expect(s.territories[TARGET]).toEqual({
      kingdomId: TARGET,
      status: "ruined",
      since: base.clock,
      garrison: [],
    });
    expect(territoryIncome(s, content)).toEqual([[TARGET, def.production]]);
    expect(s.intel[TARGET]!.level).toBe(4);
    expect(s.lord.xp).toBe(base.lord.xp + content.campaign.xp.conquest[def.size]);
    expect(["return", "done"]).toContain(s.expeditions[0]!.phase);
    // 게임 rng는 그대로다(장군 운명은 갈라 쓴다).
    expect(s.rngState).toEqual(base.rngState);
  });

  it("멸망: 투항 장군은 충성 40의 플레이어 장군이 되고 초상을 지닌다", () => {
    // 장군을 늘려 투항이 확실히 나오게 한다.
    const many = structuredClone(base);
    const g0 = many.kingdoms[TARGET]!.generals[0]!;
    many.kingdoms[TARGET]!.generals = Array.from({ length: 20 }, (_, i) => ({
      ...g0,
      id: `${TARGET}-g${i + 1}`,
    }));
    const s = must(conquer(many, "ruin", content));
    const got = s.player.generals.filter((g) => g.origin === "surrendered");
    expect(got.length).toBeGreaterThan(0);
    for (const g of got) {
      expect(g.loyalty).toBe(c.surrenderLoyalty);
      expect(g.portraitId).toBe(g0.portraitId);
      expect(g.id.startsWith(`${TARGET}-g`)).toBe(true);
    }
  });

  it("속국: 왕국군과 장군이 남고 위협도 +4, 불만 40, 세율 50%, 수입 50%", () => {
    const s = must(conquer(base, "vassal", content));
    expect(s.kingdoms[TARGET]).toEqual(base.kingdoms[TARGET]);
    expect(s.lord.threat).toBe(base.lord.threat + c.threat.vassal);
    expect(s.territories[TARGET]).toMatchObject({ status: "vassal", unrest: 40, tax: 0.5 });
    expect(territoryIncome(s, content)).toEqual([[TARGET, def.production * 0.5]]);
    expect(s.player.generals).toEqual(base.player.generals);
  });

  it("왕족(T38): 멸망하면 명부가 비고, 속국은 명부가 그대로다", () => {
    expect(base.kingdoms[TARGET]!.royals.length).toBeGreaterThan(0);
    expect(must(conquer(base, "ruin", content)).kingdoms[TARGET]!.royals).toEqual([]);
    expect(must(conquer(base, "vassal", content)).kingdoms[TARGET]!.royals).toEqual(
      base.kingdoms[TARGET]!.royals,
    );
  });

  it("구애(T39): 멸망하면 그 왕국과의 구애가 끝나고, 속국이면 이어진다", () => {
    const royal = base.kingdoms[TARGET]!.royals[0]!;
    const courting = structuredClone(base);
    courting.courtship = {
      kingdomId: TARGET,
      royalId: royal.id,
      progress: 1,
      need: 4,
      gift: 20,
      missed: 0,
      vassal: false,
      startedAt: { ...base.clock },
    };
    const ruined = must(conquer(courting, "ruin", content));
    expect(ruined.courtship).toBeNull();
    expect(ruined.news.some((n) => n.textKey === "news.person.courtshipEnded")).toBe(true);
    expect(must(conquer(courting, "vassal", content)).courtship).toEqual(courting.courtship);
  });

  it("점령 선택 미리보기가 실제 처리와 같다", () => {
    for (const choice of ["ruin", "vassal"] as const) {
      const p = conquestPreview(TARGET, choice, content);
      const s = must(conquer(base, choice, content));
      expect(s.lord.threat - base.lord.threat).toBe(p.threat);
      expect(territoryIncome(s, content)[0]![1]).toBe(p.seasonIncome);
      expect(s.tribute - base.tribute).toBe(p.loot);
    }
  });

  it("점령 선택 중에는 회군·계속이 안 되고, 점령은 점령 단계에서만 된다", () => {
    expect(advanceWeek(base, "retreat", content)).toEqual({
      ok: false,
      error: "conquestPending",
    });
    const after = must(conquer(base, "ruin", content));
    expect(conquer(after, "ruin", content)).toEqual({ ok: false, error: "noConquest" });
  });

  it("배신한 왕조는 멸망만 고를 수 있다", () => {
    const b = structuredClone(base);
    b.territories[TARGET] = {
      kingdomId: TARGET,
      status: "vassal",
      since: b.clock,
      garrison: [],
      betrayed: true,
    };
    expect(conquestChoices(b, TARGET)).toEqual(["ruin"]);
    expect(conquer(b, "vassal", content)).toEqual({ ok: false, error: "betrayedRuinOnly" });
    const s = must(conquer(b, "ruin", content));
    expect(s.territories[TARGET]!.betrayed).toBe(true);
  });

  it("세이브를 거쳐도 영지와 위협도가 남는다", () => {
    const s = must(conquer(base, "vassal", content));
    const back = must(parseSave(serializeGame(s), content));
    expect(back.territories).toEqual(s.territories);
    expect(back.lord.threat).toBe(s.lord.threat);
  });
});

describe("영지 이후 (작업 지시서 T32)", () => {
  const ruined = must(conquer(atConquest(), "ruin", content));

  it("계절 정산에 영지 수입이 들어가고 예상과 같다", () => {
    const f = seasonForecast(ruined, content);
    expect(f.lines.find((l) => l.kind === "income.territory" && !l.booked)?.amount).toBe(
      def.production,
    );
    let s = ruined;
    while (s.expeditions.some((e) => e.phase !== "done")) {
      s = must(advanceWeek(s, "continue", content));
    }
    const before = seasonForecast(s, content).endBalance;
    const next = endSeason(s, content);
    const got = next.log.filter((l) => l.kind === "income.territory");
    expect(got.at(-1)!.amount).toBe(def.production);
    // 평의회 계절 과제 보상(T58)은 예상에 들지 않는다(이뤘는지는 계절 끝에 판정한다).
    const council = next.log
      .filter((l) => l.kind === "council.reward" && l.when.season === s.clock.season)
      .reduce((a, l) => a + l.amount, 0);
    expect(next.tribute - council).toBe(before);
  });

  it("멸망 전에 보낸 정찰대는 도착해도 사진을 찍지 않는다(발각돼도 멈추지 않는다)", () => {
    const s = structuredClone(ruined);
    // 같은 계절 첫머리에 보낸 정찰대가 멸망 뒤에 도착하는 상황. 발각으로 두어 편성 다시 짜기를 부른다.
    s.pendingScouts = [{ kingdomId: TARGET, kind: "scout", arriveWeek: 0, detected: true }];
    let next = s;
    while (next.expeditions.some((e) => e.phase !== "done")) {
      next = must(advanceWeek(next, "continue", content));
    }
    const after = endSeason(next, content);
    expect(after.pendingScouts).toHaveLength(0);
    // 정찰대가 없던 것과 리포트가 같다.
    const plain = structuredClone(next);
    plain.pendingScouts = [];
    expect(after.intel[TARGET]).toEqual(endSeason(plain, content).intel[TARGET]);
  });

  it("멸망한 왕국은 다음 계절부터 왕국 AI와 소식에서 빠지고, 리포트는 등급 4로 남는다", () => {
    let s = ruined;
    for (let i = 0; i < 4; i += 1) s = endSeason(s, content);
    expect(s.kingdoms[TARGET]!.units).toHaveLength(0);
    expect(s.kingdoms[TARGET]!.generals).toHaveLength(0);
    const later = s.news.filter(
      (n) => n.when.season !== ruined.clock.season || n.when.year !== ruined.clock.year,
    );
    expect(later.some((n) => n.params.kingdom === TARGET && n.kind === "trend")).toBe(false);
    expect(s.intel[TARGET]!.level).toBe(4);
    // 정찰할 수 없다.
    const copy = structuredClone(s);
    expect(sendScout(copy, TARGET, "scout", content, createRng(1))).toBe("ownTerritory");
  });

  it("영지와 길로 이어진 왕국에 원정할 수 있게 된다", () => {
    const start = atRank(newGame(3, content), "demon", content);
    expect(isAdjacent(start, "edel", content)).toBe(true);
    expect(isAdjacent(start, "bern", content)).toBe(true);
    expect(isAdjacent(start, "kron", content)).toBe(false);
    const cells = Object.values(start.player.formation.cells) as string[];
    expect(declareExpedition(start, { kind: "kingdom", id: "kron" }, cells, [], content)).toEqual({
      ok: false,
      error: "notAdjacent",
    });
    expect(mapView(start, content).nodes.find((n) => n.id === "kron")!.locked).toBe("notAdjacent");

    const withBern = structuredClone(start);
    withBern.territories.bern = {
      kingdomId: "bern",
      status: "vassal",
      since: start.clock,
      garrison: [],
    };
    expect(isAdjacent(withBern, "kron", content)).toBe(true);
    expect(isAdjacent(withBern, "bern", content)).toBe(false);
    expect(
      declareExpedition(withBern, { kind: "kingdom", id: "bern" }, cells, [], content),
    ).toEqual({ ok: false, error: "ownTerritory" });
    expect(
      declareExpedition(withBern, { kind: "kingdom", id: "kron" }, cells, [], content).ok,
    ).toBe(true);
    const node = mapView(withBern, content).nodes.find((n) => n.id === "bern")!;
    expect(node.territory).toBe("vassal");
    expect(node.locked).toBeUndefined();
  });

  it("위협도는 해마다 봄에 5 줄고 0 아래로 내려가지 않는다", () => {
    let s = structuredClone(ruined);
    s.lord.threat = 7;
    const year = s.clock.year;
    while (s.clock.year === year) s = endSeason(s, content);
    expect(s.clock.season).toBe(0);
    expect(s.lord.threat).toBe(2);
    const y2 = s.clock.year;
    while (s.clock.year === y2) s = endSeason(s, content);
    expect(s.lord.threat).toBe(0);
  });

  it("세월 넘기기가 점령 선택에서 멈추지 않는다", () => {
    const s = autoRun(atConquest(), 1, "idle", content).state;
    expect(s.expeditions[0]?.phase ?? "done").not.toBe("conquest");
  });
});

describe("장군 운명 비율", () => {
  it("투항 30 / 망명 40 / 소멸 30을 차례로 나눈다", () => {
    expect(generalFate(0, content)).toBe("surrender");
    expect(generalFate(0.2999, content)).toBe("surrender");
    expect(generalFate(0.3, content)).toBe("exile");
    expect(generalFate(0.6999, content)).toBe("exile");
    expect(generalFate(0.7, content)).toBe("vanish");
    expect(generalFate(0.9999, content)).toBe("vanish");
  });
});

/** 3단계 T34 완료 기준: 점령 선택 화면의 순수입 예상이 다음 계절 끝 실제 정산과 같다(시설 변화가 없을 때). */
describe("점령 선택의 계절 순수입 예상 (작업 지시서 T34)", () => {
  const SETTLE = new Set([
    "income.home",
    "income.territory",
    "upkeep.units",
    "upkeep.salary",
    "upkeep.facilities",
  ]);

  for (const seed of [3, 8]) {
    for (const choice of ["ruin", "vassal"] as const) {
      it(`시드 ${seed} · ${choice}: 예상 = 다음 정산`, () => {
        const base = atConquest(seed);
        const forecast = conquestNetIncome(base, choice, content);
        expect(forecast).toBeDefined();
        let s = must(conquer(base, choice, content));
        const after = s.clock;
        while (s.expeditions.some((e) => e.phase !== "done")) {
          s = must(advanceWeek(s, "continue", content));
        }
        const settled = () =>
          s.log.filter(
            (e) =>
              SETTLE.has(e.kind) &&
              e.when.year * 4 + e.when.season >= after.year * 4 + after.season,
          );
        if (settled().length === 0) s = endSeason(s, content);
        const entries = settled();
        const first = entries[0]!.when;
        const sum = entries
          .filter((e) => e.when.year === first.year && e.when.season === first.season)
          .reduce((a, e) => a + e.amount, 0);
        expect(sum).toBeCloseTo(forecast!, 6);
      });
    }
  }

  it("멸망 예상에는 투항한 장군의 봉급이 들어간다", () => {
    const base = atConquest(3);
    const s = must(conquer(base, "ruin", content));
    const joined = s.player.generals.length - base.player.generals.length;
    const vassal = conquestNetIncome(base, "vassal", content)!;
    const ruin = conquestNetIncome(base, "ruin", content)!;
    const e = content.campaign.economy;
    expect(ruin - vassal).toBeCloseTo(def.production * (1 - c.vassalTax) - e.salary * joined, 6);
  });

  it("배신한 왕조에는 속국 예상이 없다", () => {
    const base = atConquest(3, (s) => {
      s.kingdoms[TARGET]!.betrayed = true;
      return s;
    });
    expect(conquestNetIncome(base, "vassal", content)).toBeUndefined();
    expect(conquestNetIncome(base, "ruin", content)).toBeDefined();
  });
});

/** T66(개선 기획서 I-06): 장기 결과의 안내가 실제 처리와 같다. */
describe("점령 선택의 장기 결과", () => {
  it("속국을 주둔 없이 두면 안내한 계절 안에 불만이 문턱에 닿는다", () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const base = atConquest(seed);
      const r = conquestOutlook(base, TARGET, "vassal", content).revolt!;
      let s = must(conquer(base, "vassal", content));
      expect(s.territories[TARGET]!.unrest).toBe(r.start);
      while (s.expeditions.some((e) => e.phase !== "done")) {
        s = must(advanceWeek(s, "continue", content));
      }
      let seasons = 0;
      while ((s.territories[TARGET]?.unrest ?? 100) < r.threshold) {
        s = endSeason(s, content);
        seasons += 1;
      }
      expect(seasons).toBeGreaterThanOrEqual(r.soonest);
      expect(seasons).toBeLessThanOrEqual(r.latest);
    }
  });

  it("멸망하면 왕족 명부가 비고 해가 지나도 태어나지 않는다. 속국은 이어진다", () => {
    const base = atConquest();
    const alive = base.kingdoms[TARGET]!.royals.length;
    expect(alive).toBeGreaterThan(0);
    expect(must(conquer(base, "vassal", content)).kingdoms[TARGET]!.royals).toHaveLength(alive);
    let s = must(conquer(base, "ruin", content));
    for (let i = 0; i < 80; i += 1) s = endSeason(s, content);
    expect(s.kingdoms[TARGET]!.royals).toEqual([]);
  });

  it("리포트에 적힌 왕족 수만 보이고, 숨은 명부와 연대가 달라도 안내가 같다", () => {
    const base = atConquest();
    const snap = base.intel[TARGET]!.snapshot;
    const before = (["ruin", "vassal"] as const).map((x) =>
      conquestOutlook(base, TARGET, x, content),
    );
    if (snap.level < 2 || !("adultPrincesses" in snap)) throw new Error("level 2 report expected");
    expect(before[0]!.royals.seen).toEqual({
      adults: snap.adultPrincesses.length,
      minors: snap.minorRoyals.length,
    });
    const other = structuredClone(base);
    other.kingdoms[TARGET]!.royals = [];
    for (const u of other.kingdoms[TARGET]!.units) u.cohesion = 99;
    expect(
      (["ruin", "vassal"] as const).map((x) => conquestOutlook(other, TARGET, x, content)),
    ).toEqual(before);
    delete other.intel[TARGET];
    expect(conquestOutlook(other, TARGET, "ruin", content).royals.seen).toBeUndefined();
  });

  it("카드 두 장에 왕족과 장기 위험이 나란히 있다", () => {
    const base = atConquest();
    const html = renderToStaticMarkup(
      createElement(ConquestCards, { exp: base.expeditions[0]!, game: base }),
    );
    expect(html.split(t("ui.conquest.long")).length - 1).toBeGreaterThanOrEqual(2);
    expect(html).toContain(t("ui.conquest.royals.ruin"));
    expect(html).toContain(t("ui.conquest.long.lost"));
  });
});
