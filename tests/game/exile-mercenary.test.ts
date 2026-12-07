import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { createRng } from "@engine/rng";
import { applyAftermath } from "@game/expedition";
import { loyaltyFromWin } from "@game/generals";
import { atRank } from "@game/levels";
import {
  buyExile,
  buyUnit,
  exilePrice,
  extendMercenary,
  hireMercenary,
  mercenaryShare,
  rollMarket,
  sellUnit,
  unitValue,
  yearlyKingdomExiles,
} from "@game/market";
import { migrateV8toV9 } from "@game/migrations/v8to9";
import { newGame } from "@game/newGame";
import type { Result } from "@game/result";
import { parseSave, serializeGame } from "@game/save";
import { endSeason, trainUnit } from "@game/season";
import type { GameState, GeneralState, MarketListing, RankId } from "@game/types";
import { generalAbility, statsFromAbility } from "@game/units";

/** 5단계 T54: 망명 장군과 용병 계약. 기획서 12장, 6.1절, 10.2절, 20장. 데이터 명세 11.5절. */

const content = loadContent();
const m = content.campaign.market;

function must(r: Result<GameState>): GameState {
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

function at(rank: RankId, seed = 3): GameState {
  const s = atRank(newGame(seed, content), rank, content);
  s.tribute = 100000;
  rollMarket(s, content);
  return s;
}

/** 용병 매물 하나를 시장 앞에 넣는다. */
function mercListing(s: GameState, seasons = 2, cohesion = 45): MarketListing {
  const listing: MarketListing = {
    id: "merc-1",
    kingdomId: "sael",
    culture: "sea",
    source: "generated",
    contract: { seasons },
    unit: {
      id: "merc-1",
      name: "시험 용병",
      troop: "shield",
      stats: statsFromAbility("shield", 50, content),
      foundStat: 50,
      cohesion,
      aptitudeBonus: {},
      drill: null,
      generalId: "g-x",
    },
  };
  s.market.listings.unshift(listing);
  return listing;
}

/** 용병 하나를 고용한 상태와 그 부대 id. */
function withMerc(seasons = 2): { s: GameState; id: string } {
  const s0 = at("fiend");
  mercListing(s0, seasons);
  const s = must(hireMercenary(s0, "merc-1", content));
  return { s, id: s.player.units.at(-1)!.id };
}

describe("용병 계약 (작업 지시서 T54)", () => {
  it("고용: 연대 그대로, 장군은 따라오지 않고, 돈은 계절 끝에 낸다. 사기로는 살 수 없다", () => {
    const s0 = at("fiend");
    const l = mercListing(s0, 3, 47);
    expect(buyUnit(s0, l.id, content)).toEqual({ ok: false, error: "mercenaryListing" });
    const s = must(hireMercenary(s0, l.id, content));
    const u = s.player.units.at(-1)!;
    expect(u.cohesion).toBe(47);
    expect(u.generalId).toBeUndefined();
    expect(u.mercenary).toEqual({
      fee: unitValue(l.unit, content) * m.mercenary.feeMult,
      seasons: 3,
      seasonsLeft: 3,
      kingdomId: "sael",
    });
    expect(s.tribute).toBe(s0.tribute);
    expect(s.decisionsLeft).toBe(s0.decisionsLeft);
    expect(s.market.listings.some((x) => x.id === l.id)).toBe(false);
  });

  it("용병 매물이 아니면 고용할 수 없고, 정원을 넘으면 거부한다", () => {
    const s = at("fiend");
    const plain = mercListing(s);
    delete plain.contract;
    expect(hireMercenary(s, plain.id, content)).toEqual({ ok: false, error: "notMercenary" });
    plain.contract = { seasons: 2 };
    const filler = s.player.units[0]!;
    while (s.player.units.length < 99) {
      s.player.units.push({ ...structuredClone(filler), id: `fill-${s.player.units.length}` });
    }
    expect(hireMercenary(s, plain.id, content)).toEqual({ ok: false, error: "barracksFull" });
  });

  it("계절 끝마다 계약금을 내고 남은 계절이 준다", () => {
    const { s, id } = withMerc(3);
    const fee = s.player.units.find((u) => u.id === id)!.mercenary!.fee;
    const next = endSeason(s, content);
    expect(next.log).toContainEqual({ when: s.clock, kind: "upkeep.mercenary", amount: -fee });
    expect(next.player.units.find((u) => u.id === id)!.mercenary!.seasonsLeft).toBe(2);
    // 용병이 없을 때보다 정확히 계약금만큼 덜 남는다.
    const without = structuredClone(s);
    without.player.units = without.player.units.filter((u) => u.id !== id);
    const base = endSeason(without, content);
    const upkeep = content.campaign.economy.unitUpkeep;
    expect(next.tribute).toBeCloseTo(base.tribute - fee - upkeep);
  });

  it("만료되면 돌아가고, 편성에서도 빠진다", () => {
    const { s, id } = withMerc(2);
    const f = s.player.formation;
    const cell = Object.keys(f.cells)[0] as keyof typeof f.cells;
    f.reserves.push(f.cells[cell]!);
    f.cells[cell] = id;
    const one = endSeason(s, content);
    expect(one.player.units.some((u) => u.id === id)).toBe(true);
    const two = endSeason(one, content);
    expect(two.player.units.some((u) => u.id === id)).toBe(false);
    expect(Object.values(two.player.formation.cells)).not.toContain(id);
    expect(Object.keys(two.player.formation.cells)).toHaveLength(11);
    expect(two.news.some((n) => n.textKey === "news.transfer.mercenaryDone")).toBe(true);
  });

  it("마지막 계절에만 같은 값으로 연장한다", () => {
    const { s, id } = withMerc(2);
    expect(extendMercenary(s, id)).toEqual({ ok: false, error: "contractNotEnding" });
    expect(extendMercenary(s, s.player.units[0]!.id)).toEqual({
      ok: false,
      error: "notMercenary",
    });
    const one = endSeason(s, content);
    const before = one.player.units.find((u) => u.id === id)!.mercenary!;
    expect(before.seasonsLeft).toBe(1);
    const ext = must(extendMercenary(one, id));
    const after = ext.player.units.find((u) => u.id === id)!.mercenary!;
    expect(after).toEqual({ ...before, seasonsLeft: 3 });
    expect(ext.decisionsLeft).toBe(one.decisionsLeft);
    const two = endSeason(ext, content);
    expect(two.player.units.find((u) => u.id === id)!.mercenary!.seasonsLeft).toBe(2);
  });

  it("파산하면 즉시 이탈한다", () => {
    const { s, id } = withMerc(4);
    s.tribute = -100000;
    const next = endSeason(s, content);
    expect(next.player.units.some((u) => u.id === id)).toBe(false);
    expect(next.news.some((n) => n.textKey === "news.transfer.mercenaryFled")).toBe(true);
  });

  it("원정 중에 파산하면 다음 전투 전에 원정 편성에서 빠지고 예비대가 들어선다", () => {
    const { s, id } = withMerc(4);
    const f = s.player.formation;
    const cell = Object.keys(f.cells)[0] as keyof typeof f.cells;
    // 출전 칸에 용병을 넣고 원정 하나를 직접 둔다.
    const reserve = f.reserves[0]!;
    s.expeditions = [
      {
        targetKind: "kingdom",
        targetId: "edel",
        units: [...Object.values(f.cells).filter((x) => x !== f.cells[cell]), id],
        reserves: [reserve],
        phase: "march",
        weeksLeftInPhase: 1,
        path: ["home", "edel"],
        crossedSeason: false,
        weeksOut: 3,
        formation: { cells: { ...f.cells, [cell]: id }, reserves: [reserve] },
        home: false,
      },
    ];
    s.tribute = -100000;
    const next = endSeason(s, content);
    const e = next.expeditions[0]!;
    expect(e.units).not.toContain(id);
    expect(e.formation.cells[cell]).toBe(reserve);
    expect(e.units).toContain(reserve);
    expect(e.reserves).toEqual([]);
    expect(e.formation.reserves).toEqual([]);
  });

  it("연대는 훈련과 승리로 오르지 않고, 패주로는 내린다", () => {
    const { s, id } = withMerc();
    const t = structuredClone(s);
    const u = s.player.units.find((x) => x.id === id)!;
    u.drill = "front";
    trainUnit(u, 12, content);
    expect(u.cohesion).toBe(45);
    applyAftermath([u], new Set([id]), new Set(), true, false, content, 5);
    expect(u.cohesion).toBe(45);
    applyAftermath([u], new Set(), new Set([id]), true, false, content);
    expect(u.cohesion).toBe(45);
    applyAftermath([u], new Set([id]), new Set(), false, true, content);
    expect(u.cohesion).toBe(45 + content.campaign.battleAftermath.routCoh);
    // 계절 끝 훈련도 같다.
    t.player.units.find((x) => x.id === id)!.drill = "formation";
    expect(endSeason(t, content).player.units.find((x) => x.id === id)!.cohesion).toBe(45);
  });

  it("용병은 팔 수 없다", () => {
    const { s, id } = withMerc();
    expect(sellUnit(s, id, content)).toEqual({ ok: false, error: "mercenary" });
  });

  it("용병 매물 비율: 기본 20%, 해상·상업 왕국이 인접하면 40%", () => {
    const s = at("demon");
    const trade = content.kingdoms.filter((k) =>
      k.cultures.some((c) => m.mercenary.tradeCultures.includes(c)),
    );
    expect(trade.length).toBeGreaterThan(0);
    const near = (x: GameState) =>
      trade.some((k) =>
        content.map.edges.some(
          (e) =>
            (e.a === k.id && (e.b === "home" || x.territories[e.b] !== undefined)) ||
            (e.b === k.id && (e.a === "home" || x.territories[e.a] !== undefined)),
        ),
      );
    // 해상·상업 왕국이 인접하지 않으면 기본 비율이다(해상·상업 문화를 비운 콘텐츠로 본다).
    const plain = {
      ...content,
      campaign: {
        ...content.campaign,
        market: { ...m, mercenary: { ...m.mercenary, tradeCultures: [] } },
      },
    };
    expect(mercenaryShare(s, plain)).toBe(m.mercenary.share);
    expect(mercenaryShare(s, content)).toBe(near(s) ? m.mercenary.tradeShare : m.mercenary.share);
    // 해상·상업 왕국 옆 나라를 속국으로 두면 인접한다.
    const t = trade[0]!;
    const edge = content.map.edges.find(
      (e) =>
        (e.a === t.id || e.b === t.id) &&
        content.kingdoms.some((k) => k.id === (e.a === t.id ? e.b : e.a)),
    )!;
    const neighbor = edge.a === t.id ? edge.b : edge.a;
    s.territories[neighbor] = {
      kingdomId: neighbor,
      status: "vassal",
      since: { ...s.clock },
      garrison: [],
      unrest: 0,
      tax: 0.5,
    };
    expect(mercenaryShare(s, content)).toBe(m.mercenary.tradeShare);

    // 매물에 계약이 붙는다(2~4계절).
    let mercs = 0;
    for (let seed = 1; seed <= 30; seed += 1) {
      for (const l of at("demon", seed).market.listings) {
        if (l.contract === undefined) continue;
        mercs += 1;
        expect(l.contract.seasons).toBeGreaterThanOrEqual(2);
        expect(l.contract.seasons).toBeLessThanOrEqual(4);
      }
    }
    expect(mercs).toBeGreaterThan(0);
  });
});

describe("망명 장군 (작업 지시서 T54)", () => {
  function withExile(): { s: GameState; id: string } {
    for (let seed = 1; seed <= 60; seed += 1) {
      const s = at("demon", seed);
      if (s.market.exiles.length > 0) return { s, id: s.market.exiles[0]!.id };
    }
    throw new Error("no exile in 60 seeds");
  }

  it("계절마다 매물에 오르고(50%, T60 측정 뒤 25%에서 올림), 능력은 등급 상한 아래, 충성 40", () => {
    let n = 0;
    const seeds = 200;
    for (let seed = 1; seed <= seeds; seed += 1) {
      const s = at("demon", seed);
      expect(s.market.exiles.length).toBeLessThanOrEqual(1);
      for (const x of s.market.exiles) {
        n += 1;
        expect(x.general.origin).toBe("exile");
        expect(x.general.loyalty).toBe(40);
        expect(generalAbility(x.general, content)).toBeLessThanOrEqual(m.abilityCap.demon!);
      }
    }
    expect(n / seeds).toBeGreaterThan(0.4);
    expect(n / seeds).toBeLessThan(0.6);
  });

  it("들이면 명부에 충성 40으로 오르고 값을 낸다", () => {
    const { s, id } = withExile();
    const price = exilePrice(s, s.market.exiles[0]!, content);
    const next = must(buyExile(s, id, content));
    const g = next.player.generals.at(-1)!;
    expect(next.player.generals).toHaveLength(s.player.generals.length + 1);
    expect(g.origin).toBe("exile");
    expect(g.loyalty).toBe(40);
    expect(g.portraitId).toBeDefined();
    expect(new Set(next.player.generals.map((x) => x.id)).size).toBe(next.player.generals.length);
    expect(next.tribute).toBeCloseTo(s.tribute - price);
    expect(next.log.at(-1)!.kind).toBe("market.exile");
    expect(next.market.exiles).toEqual([]);
    expect(buyExile(next, id, content)).toEqual({ ok: false, error: "unknownListing" });
    const poor = structuredClone(s);
    poor.tribute = 0;
    expect(buyExile(poor, id, content)).toEqual({ ok: false, error: "notEnoughTribute" });
  });

  it("이긴 전투마다 이끈 장군의 충성 +3(상한 100), 충성이 없는 장군은 그대로", () => {
    const s = at("fiend");
    const exile: GeneralState = {
      ...structuredClone(s.player.generals[0]!),
      id: "p-gx",
      origin: "exile",
      loyalty: 40,
    };
    s.player.generals.push(exile);
    const [u1, u2] = s.player.units;
    u1!.generalId = "p-gx";
    const retainer = s.player.generals[0]!;
    u2!.generalId = retainer.id;
    loyaltyFromWin(s, [u1!.id, u2!.id], content);
    expect(exile.loyalty).toBe(43);
    expect(retainer.loyalty).toBeUndefined();
    // 출전하지 않은 부대의 장군은 오르지 않는다.
    loyaltyFromWin(s, [u2!.id], content);
    expect(exile.loyalty).toBe(43);
    exile.loyalty = 99;
    loyaltyFromWin(s, [u1!.id], content);
    expect(exile.loyalty).toBe(100);
  });

  it("통솔 훈련(합동 훈련) 계절마다 충성 +5", () => {
    const s = at("fiend");
    const cells = s.player.formation.cells;
    // 같은 레인 두 칸에 합동 훈련을 둔다.
    const lane = ["1", "2", "3", "4", "5", "6", "7"].find(
      (n) => ["F", "M", "B"].filter((r) => cells[`${r}${n}` as keyof typeof cells]).length >= 2,
    )!;
    const ids = ["F", "M", "B"]
      .map((r) => cells[`${r}${lane}` as keyof typeof cells])
      .filter((x): x is string => x !== undefined)
      .slice(0, 2);
    for (const u of s.player.units) if (ids.includes(u.id)) u.drill = "joint";
    s.player.generals.push({
      ...structuredClone(s.player.generals[0]!),
      id: "p-gx",
      origin: "exile",
      loyalty: 40,
    });
    s.player.units.find((u) => u.id === ids[0])!.generalId = "p-gx";
    const next = endSeason(s, content);
    expect(next.player.generals.find((g) => g.id === "p-gx")!.loyalty).toBe(45);
    // 다른 방침이면 오르지 않는다.
    s.player.units.find((u) => u.id === ids[0])!.drill = "front";
    expect(endSeason(s, content).player.generals.find((g) => g.id === "p-gx")!.loyalty).toBe(40);
  });

  it("왕국은 빈 장군 자리를 해마다 30%로 망명 장군으로 채운다", () => {
    const base = newGame(5, content);
    let filled = 0;
    let tries = 0;
    for (let i = 0; i < 300; i += 1) {
      const s = structuredClone(base);
      const k = s.kingdoms.edel!;
      const def = content.kingdoms.find((d) => d.id === "edel")!;
      const max = content.campaign.kingdomSizes[def.size].generals[1];
      // 자리를 하나 비운다(은퇴하면 부대에서 떨어지고 명부에 남는다).
      while (k.generals.filter((g) => !g.retired).length >= max) {
        const g = k.generals.find((x) => !x.retired)!;
        g.retired = true;
        for (const u of k.units) if (u.generalId === g.id) delete u.generalId;
      }
      const before = k.generals.length;
      yearlyKingdomExiles(s, content, createRng(i));
      tries += 1;
      if (s.kingdoms.edel!.generals.length > before) {
        filled += 1;
        const g = s.kingdoms.edel!.generals.at(-1)!;
        expect(g.origin).toBe("exile");
        expect(g.loyalty).toBe(40);
        expect(s.kingdoms.edel!.units.filter((u) => u.generalId === g.id).length).toBeLessThan(2);
      }
    }
    expect(filled / tries).toBeGreaterThan(0.2);
    expect(filled / tries).toBeLessThan(0.4);
    // 자리가 다 찼으면 채우지 않는다.
    const full = structuredClone(base);
    const k = full.kingdoms.edel!;
    const def = content.kingdoms.find((d) => d.id === "edel")!;
    const max = content.campaign.kingdomSizes[def.size].generals[1];
    while (k.generals.length < max) {
      k.generals.push({ ...structuredClone(k.generals[0]!), id: `edel-gz${k.generals.length}` });
    }
    for (let i = 0; i < 50; i += 1) {
      const s = structuredClone(full);
      yearlyKingdomExiles(s, content, createRng(i));
      expect(s.kingdoms.edel!.generals).toHaveLength(max);
    }
  });
});

describe("세이브 8 → 9 (작업 지시서 T54)", () => {
  it("망명 장군 칸을 넣고, 입력을 바꾸지 않으며, 두 번 적용해도 같다", () => {
    const raw = { saveVersion: 8, market: { listings: [], disbanded: [] } };
    const once = migrateV8toV9(raw);
    expect(raw.market).toEqual({ listings: [], disbanded: [] });
    expect(once.market).toEqual({ listings: [], disbanded: [], exiles: [] });
    expect(migrateV8toV9(once)).toEqual(once);
  });

  it("용병 계약과 망명 장군은 저장하고 불러와도 남는다", () => {
    const { s } = withMerc(3);
    s.player.generals[0]!.loyalty = 47;
    s.player.generals[0]!.origin = "exile";
    const back = must(parseSave(serializeGame(s), content));
    expect(back.player.units).toEqual(s.player.units);
    expect(back.player.generals).toEqual(s.player.generals);
    expect(back.market).toEqual(s.market);
  });
});
