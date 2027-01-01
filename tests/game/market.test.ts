import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { declareExpedition } from "@game/expedition";
import { barracksCapacity } from "@game/facilities";
import { atRank } from "@game/levels";
import {
  buySoldiers,
  buyUnit,
  demandedTroops,
  disbandToMarket,
  listingPrice,
  marketAbilityCap,
  playerCulture,
  rollMarket,
  sellPrice,
  sellUnit,
  soldierPrice,
  unitValue,
} from "@game/market";
import { migrateV7toV8 } from "@game/migrations/v7to8";
import { newGame } from "@game/newGame";
import type { Result } from "@game/result";
import { parseSave, serializeGame } from "@game/save";
import { endSeason } from "@game/season";
import type { GameState, MarketListing, RankId } from "@game/types";
import { statsFromAbility, unitAbility } from "@game/units";

/** 5단계 T53: 부대 가치와 이적 시장. 기획서 12장, 데이터 명세 11.4절. */

const content = loadContent();
const m = content.campaign.market;

function must(r: Result<GameState>): GameState {
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

/** 그 등급의 새 게임에 매물을 뽑고 공물을 넉넉히 준다. */
function at(rank: RankId, seed = 3): GameState {
  const s = atRank(newGame(seed, content), rank, content);
  s.tribute = 100000;
  rollMarket(s, content);
  return s;
}

/** 능력과 연대를 정한 매물 하나를 시장 앞에 넣는다. */
function withListing(
  s: GameState,
  troop: MarketListing["unit"]["troop"],
  ability: number,
  cohesion: number,
): MarketListing {
  const listing: MarketListing = {
    id: "test-1",
    kingdomId: "edel",
    culture: "knight",
    source: "generated",
    unit: {
      id: "test-1",
      name: "시험 부대",
      troop,
      stats: statsFromAbility(troop, ability, content),
      foundStat: ability,
      cohesion,
      aptitudeBonus: {},
      drill: null,
      generalId: "g-x",
    },
  };
  s.market.listings.unshift(listing);
  return listing;
}

describe("부대 가치와 가격 (작업 지시서 T53)", () => {
  it("가치 = 능력 × (1 + 연대 / 50): 능력 70 연대 50이면 140", () => {
    const unit = { troop: "shield" as const, stats: statsFromAbility("shield", 70, content) };
    expect(unitAbility(unit, content)).toBe(70);
    expect(unitValue({ ...unit, cohesion: 50 }, content)).toBeCloseTo(140);
    expect(unitValue({ ...unit, cohesion: 0 }, content)).toBeCloseTo(70);
  });

  it("위협도 보정 = 1 + 위협도 / 200이 가격에 들어간다", () => {
    const s = at("fiend");
    const l = withListing(s, "shield", 50, 40);
    const calm = listingPrice(s, l, content);
    expect(calm.threat).toBe(1);
    s.lord.threat = 100;
    const hot = listingPrice(s, l, content);
    expect(hot.threat).toBeCloseTo(1.5);
    expect(hot.price).toBeCloseTo(calm.price * 1.5);
    expect(hot.price).toBeCloseTo(hot.value * hot.demand * hot.threat);
  });

  it("문화 수요: 사는 쪽 문화의 전술 성향에 맞는 병종이면 1.2, 아니면 1", () => {
    const s = at("fiend");
    const wanted = demandedTroops(playerCulture(s, content), content);
    expect(wanted.length).toBeGreaterThan(0);
    const other = content.troops.map((t) => t.id).find((t) => !wanted.includes(t))!;
    const a = listingPrice(s, withListing(s, wanted[0]!, 50, 40), content);
    const b = listingPrice(s, withListing(s, other, 50, 40), content);
    expect(a.demand).toBe(m.cultureDemand);
    expect(b.demand).toBe(1);
    expect(a.price / a.value).toBeCloseTo((b.price / b.value) * m.cultureDemand);
  });

  it("병사만 사서 바로 팔아도 이익이 남지 않는다 (T178, Q-113)", () => {
    let floored = 0;
    for (const rank of ["fiend", "demon", "archdemon"] as const) {
      for (let seed = 1; seed <= 12; seed += 1) {
        const s = at(rank, seed);
        for (const l of s.market.listings) {
          if (l.contract !== undefined) continue;
          const bought = must(buySoldiers(s, l.id, content));
          const unit = bought.player.units.at(-1)!;
          const sold = must(sellUnit(bought, unit.id, content));
          expect(sold.tribute).toBeLessThanOrEqual(s.tribute + 1e-6);
          // 통째로 사는 것보다는 늘 싸다.
          expect(soldierPrice(s, l, content)).toBeLessThan(listingPrice(s, l, content).price);
          if (soldierPrice(s, l, content) > listingPrice(s, l, content).price * m.soldierPriceMult)
            floored += 1;
        }
      }
    }
    expect(floored).toBeGreaterThan(0);
  });

  it("병사 값은 가격 × 0.5, 파는 값은 가치 × 0.8", () => {
    const s = at("fiend");
    const l = withListing(s, "shield", 50, 60);
    expect(soldierPrice(s, l, content)).toBeCloseTo(listingPrice(s, l, content).price * 0.5);
    const u = s.player.units[0]!;
    expect(sellPrice(u, content)).toBeCloseTo(unitValue(u, content) * 0.8);
  });
});

describe("매물 (작업 지시서 T53)", () => {
  it("흉마귀 전에는 살 수 없고(시장은 왕국끼리 돈다, T56), 매물은 4~6개, 등급 상한 아래다", () => {
    // 참가 전 등급의 매물은 참가 등급(흉마귀)의 상한으로 뽑는다.
    const ember = at("ember");
    expect(marketAbilityCap(ember, content)).toBeUndefined();
    expect(ember.market.listings.length + ember.market.exiles.length).toBeGreaterThanOrEqual(4);
    for (const l of ember.market.listings) {
      expect(unitAbility(l.unit, content)).toBeLessThanOrEqual(m.abilityCap.fiend!);
    }
    expect(buyUnit(ember, ember.market.listings[0]!.id, content)).toEqual({
      ok: false,
      error: "rankNoMarket",
    });
    for (const [rank, cap] of [
      ["fiend", 60],
      ["demon", 70],
      ["archdemon", 78],
      ["greatDemon", 78],
      ["overlord", 78],
    ] as const) {
      expect(m.abilityCap[rank]).toBe(cap);
      for (let seed = 1; seed <= 5; seed += 1) {
        const s = at(rank, seed);
        const { listings, exiles } = s.market;
        // 망명 장군(T54)도 매물 하나로 센다.
        expect(listings.length + exiles.length).toBeGreaterThanOrEqual(4);
        expect(listings.length + exiles.length).toBeLessThanOrEqual(6);
        for (const l of listings) {
          expect(unitAbility(l.unit, content)).toBeLessThanOrEqual(cap);
          expect(l.source).toBe("generated");
          expect(content.kingdoms.find((k) => k.id === l.kingdomId)!.cultures).toContain(l.culture);
        }
      }
    }
  });

  it("같은 시드 같은 매물이고, 게임 rng는 그대로다", () => {
    const a = at("demon", 8);
    const b = at("demon", 8);
    expect(a.market).toEqual(b.market);
    const before = atRank(newGame(8, content), "demon", content);
    expect(a.rngState).toEqual(before.rngState);
    expect(at("demon", 9).market).not.toEqual(a.market);
  });

  it("계절이 바뀌면 다시 뽑는다", () => {
    const s = at("demon");
    const next = endSeason(s, content);
    expect(next.market.listings.length + next.market.exiles.length).toBeGreaterThanOrEqual(4);
    const season = next.clock.season;
    // 왕국이 판 부대(T56)가 먼저 나오고, 남은 자리는 이번 계절 생성 매물이다.
    for (const l of next.market.listings) {
      if (l.source === "sold") continue;
      expect(l.source).toBe("generated");
      expect(l.id.startsWith(`m-${next.clock.year}-${season}-`)).toBe(true);
    }
  });

  it("멸망으로 해산된 부대가 먼저 나온다(장군은 따라오지 않는다)", () => {
    const s = at("demon");
    const units = s.kingdoms.edel!.units.slice(0, 3);
    expect(units.length).toBe(3);
    disbandToMarket(s, "edel", units, content);
    expect(s.market.disbanded).toHaveLength(3);
    for (const d of s.market.disbanded) {
      expect(d.source).toBe("disbanded");
      expect(d.kingdomId).toBe("edel");
      expect(d.unit.generalId).toBeUndefined();
    }
    rollMarket(s, content);
    expect(s.market.disbanded).toHaveLength(0);
    expect(s.market.listings.slice(0, 3).map((l) => l.source)).toEqual([
      "disbanded",
      "disbanded",
      "disbanded",
    ]);
    expect(new Set(s.market.listings.slice(0, 3).map((l) => l.id))).toEqual(
      new Set(units.map((u) => u.id)),
    );
  });
});

describe("사기·병사 사기·팔기 (작업 지시서 T53)", () => {
  it("부대 통째로 사면 연대 70%(내림)를 지니고, 장군은 따라오지 않으며, 큰 결정을 쓰지 않는다", () => {
    const s = at("fiend");
    const l = withListing(s, "shield", 55, 47);
    const price = listingPrice(s, l, content).price;
    const next = must(buyUnit(s, l.id, content));
    const bought = next.player.units.at(-1)!;
    expect(next.player.units).toHaveLength(s.player.units.length + 1);
    expect(bought.cohesion).toBe(Math.floor(47 * 0.7));
    expect(bought.generalId).toBeUndefined();
    expect(unitAbility(bought, content)).toBe(55);
    expect(s.player.units.some((u) => u.id === bought.id)).toBe(false);
    expect(next.tribute).toBeCloseTo(s.tribute - price);
    expect(next.log.at(-1)).toEqual({ when: s.clock, kind: "market.buy", amount: -price });
    expect(next.market.listings.some((x) => x.id === l.id)).toBe(false);
    expect(next.decisionsLeft).toBe(s.decisionsLeft);
    // 같은 매물은 다시 살 수 없다.
    expect(buyUnit(next, l.id, content)).toEqual({ ok: false, error: "unknownListing" });
  });

  it("병사만 사면 매물 능력 그대로 연대 10의 새 부대다", () => {
    const s = at("fiend");
    const l = withListing(s, "shield", 55, 47);
    const price = soldierPrice(s, l, content);
    const next = must(buySoldiers(s, l.id, content));
    const u = next.player.units.at(-1)!;
    expect(u.cohesion).toBe(10);
    expect(unitAbility(u, content)).toBe(55);
    expect(u.generalId).toBeUndefined();
    expect(next.tribute).toBeCloseTo(s.tribute - price);
  });

  it("병영 정원을 넘으면 거부한다", () => {
    const s = at("fiend");
    const l = withListing(s, "shield", 50, 40);
    const cap = barracksCapacity(s, content);
    const filler = s.player.units[0]!;
    while (s.player.units.length < cap) {
      s.player.units.push({ ...structuredClone(filler), id: `fill-${s.player.units.length}` });
    }
    expect(buyUnit(s, l.id, content)).toEqual({ ok: false, error: "barracksFull" });
    expect(buySoldiers(s, l.id, content)).toEqual({ ok: false, error: "barracksFull" });
  });

  it("등급 상한을 넘는 매물과 참가 전 등급은 거부한다", () => {
    const fiend = at("fiend");
    const over = withListing(fiend, "shield", 65, 40);
    expect(buyUnit(fiend, over.id, content)).toEqual({ ok: false, error: "marketAbilityCap" });
    const demon = at("demon");
    withListing(demon, "shield", 65, 40);
    expect(buyUnit(demon, over.id, content).ok).toBe(true);
    const ember = at("ember");
    withListing(ember, "shield", 40, 40);
    expect(buyUnit(ember, over.id, content)).toEqual({ ok: false, error: "rankNoMarket" });
    expect(sellUnit(ember, ember.player.units[0]!.id, content)).toEqual({
      ok: false,
      error: "rankNoMarket",
    });
  });

  it("공물이 모자라면 거부한다", () => {
    const s = at("fiend");
    const l = withListing(s, "shield", 50, 40);
    s.tribute = listingPrice(s, l, content).price - 1;
    expect(buyUnit(s, l.id, content)).toEqual({ ok: false, error: "notEnoughTribute" });
  });

  it("팔면 가치 × 0.8을 받고, 붙은 장군은 명부에 남으며, 편성 빈칸은 다시 채운다", () => {
    const s = at("fiend");
    const g = s.player.generals[0]!;
    const unitId = Object.values(s.player.formation.cells)[0]!;
    const unit = s.player.units.find((u) => u.id === unitId)!;
    unit.generalId = g.id;
    const next = must(sellUnit(s, unitId, content));
    expect(next.player.units.some((u) => u.id === unitId)).toBe(false);
    expect(next.player.generals.some((x) => x.id === g.id)).toBe(true);
    expect(Object.values(next.player.formation.cells)).not.toContain(unitId);
    expect(next.player.formation.reserves).not.toContain(unitId);
    expect(next.tribute).toBeCloseTo(s.tribute + unitValue(unit, content) * 0.8);
    expect(next.log.at(-1)!.kind).toBe("market.sell");
    expect(next.decisionsLeft).toBe(s.decisionsLeft);
  });

  it("원정에 나간 부대와 주둔 부대는 팔 수 없다", () => {
    let s = at("demon");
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
    expect(sellUnit(s, cells[0]!, content)).toEqual({ ok: false, error: "unitAway" });

    const g = at("demon");
    const id = g.player.units[0]!.id;
    g.territories.bern = {
      kingdomId: "bern",
      status: "vassal",
      since: { ...g.clock },
      garrison: [id],
      unrest: 0,
      tax: 0.5,
    };
    expect(sellUnit(g, id, content)).toEqual({ ok: false, error: "garrisoned" });
  });
});

describe("세이브 7 → 8 (작업 지시서 T53)", () => {
  it("빈 시장을 넣고, 입력을 바꾸지 않으며, 두 번 적용해도 같다", () => {
    const raw = { saveVersion: 7, tribute: 3 };
    const once = migrateV7toV8(raw);
    expect(raw).toEqual({ saveVersion: 7, tribute: 3 });
    expect(once.market).toEqual({ listings: [], disbanded: [] });
    expect(migrateV7toV8(once)).toEqual(once);
  });

  it("매물과 해산 부대는 저장하고 불러와도 남는다", () => {
    const s = at("demon");
    disbandToMarket(s, "edel", s.kingdoms.edel!.units.slice(0, 2), content);
    expect(must(parseSave(serializeGame(s), content)).market).toEqual(s.market);
  });
});
