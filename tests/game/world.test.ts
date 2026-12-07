import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { createRng } from "@engine/rng";
import { atRank } from "@game/levels";
import { buyUnit, demandedTroops, rollMarket } from "@game/market";
import { newGame } from "@game/newGame";
import type { Result } from "@game/result";
import { applyDecision, endSeason } from "@game/season";
import type { GameState, MarketListing, NewsItem } from "@game/types";
import { statsFromAbility } from "@game/units";
import { borderBattles, kingdomMarket } from "@game/world";

/** 5단계 T56: 왕국끼리의 거래와 국경 전투. 기획서 10.2절, 11.4절, 12장. 데이터 명세 11.7절. */

const content = loadContent();
const km = content.campaign.market.kingdom;

function must(r: Result<GameState>): GameState {
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

/** 거래 확률을 바꾼 콘텐츠. */
function withKingdomMarket(buy: number, sell: number) {
  const c = content.campaign;
  return {
    ...content,
    campaign: { ...c, market: { ...c.market, kingdom: { ...c.market.kingdom, buy, sell } } },
  };
}

/** 그 왕국이 원하는 병종으로 매물 하나를 시장 앞에 둔다. */
function wantedListing(s: GameState, kingdomId: string, cohesion: number): MarketListing {
  const def = content.kingdoms.find((k) => k.id === kingdomId)!;
  const troop = demandedTroops(def.cultures, content)[0]!;
  const l: MarketListing = {
    id: "w-1",
    kingdomId: "sael",
    culture: "sea",
    source: "generated",
    unit: {
      id: "w-1",
      name: "시험 창병대",
      troop,
      stats: statsFromAbility(troop, 55, content),
      foundStat: 55,
      cohesion,
      aptitudeBonus: {},
      drill: null,
    },
  };
  // 다른 매물은 치워 이 매물만 사게 한다.
  s.market.listings = [l];
  return l;
}

const NOW = { year: 1, season: 1 as const, week: 0 };

describe("왕국 시장 (작업 지시서 T56)", () => {
  it("10년을 넘기면 왕국 로스터가 바뀌고 이적 소식이 나온다(같은 시드 같은 결과)", () => {
    const run = () => {
      let s = newGame(11, content);
      const news: NewsItem[] = [];
      for (let i = 0; i < 40; i += 1) {
        s = endSeason(s, content);
        news.push(
          ...s.news.filter((n) => n.when.year === s.clock.year && n.when.season === s.clock.season),
        );
      }
      return { s, news };
    };
    const start = newGame(11, content);
    const { s, news } = run();
    const changed = Object.keys(start.kingdoms).filter((id) => {
      const a = start.kingdoms[id]!.units.map((u) => u.id).join();
      const b = s.kingdoms[id]!.units.map((u) => u.id).join();
      return a !== b;
    });
    expect(changed.length).toBeGreaterThan(3);
    const transfers = news.filter((n) => n.kind === "transfer");
    expect(transfers.some((n) => n.textKey === "news.transfer.kingdomBought")).toBe(true);
    expect(transfers.some((n) => n.textKey === "news.transfer.kingdomSold")).toBe(true);
    expect(news.some((n) => n.textKey === "news.war.border")).toBe(true);
    expect(run().s).toEqual(s);
  });

  it("문화 성향에 맞는 매물을 사서 연대 70%(내림)로 들이고, 연대 60 이상이면 소식과 리포트 낡음", () => {
    const s = newGame(3, content);
    const K = "edel";
    s.intel[K] = {
      kingdomId: K,
      level: 3,
      takenAt: s.clock,
      takenLevel: 3,
      detected: false,
      snapshot: { level: 0, powerGauge: 5 },
    };
    const l = wantedListing(s, K, 64);
    const before = s.kingdoms[K]!.units.length;
    // edel만 확실히 사고 아무도 팔지 않게 한다.
    for (const id of Object.keys(s.kingdoms)) {
      if (id !== K)
        s.territories[id] = { kingdomId: id, status: "ruined", since: s.clock, garrison: [] };
    }
    const news = kingdomMarket(s, withKingdomMarket(1, 0), createRng(1), NOW);
    const k = s.kingdoms[K]!;
    expect(k.units).toHaveLength(before + 1);
    const got = k.units.at(-1)!;
    expect(got.cohesion).toBe(Math.floor(64 * 0.7));
    expect(got.id).toMatch(new RegExp(`^${K}-u\\d+$`));
    expect(new Set(k.units.map((u) => u.id)).size).toBe(k.units.length);
    expect(s.market.listings).toEqual([]);
    expect(news).toEqual([
      expect.objectContaining({
        kind: "transfer",
        textKey: "news.transfer.kingdomBought",
        params: { kingdom: K, other: l.kingdomId, unit: l.unit.name },
      }),
    ]);
    expect(s.intel[K]!.level).toBe(2);

    // 연대 60 아래면 소식도 낡음도 없다.
    const t = newGame(3, content);
    t.intel[K] = { ...s.intel[K]!, level: 3 };
    wantedListing(t, K, 59);
    for (const id of Object.keys(t.kingdoms)) {
      if (id !== K)
        t.territories[id] = { kingdomId: id, status: "ruined", since: t.clock, garrison: [] };
    }
    expect(kingdomMarket(t, withKingdomMarket(1, 0), createRng(1), NOW)).toEqual([]);
    expect(t.intel[K]!.level).toBe(3);
  });

  it("플레이어가 산 매물은 왕국이 살 수 없다", () => {
    const s = atRank(newGame(3, content), "fiend", content);
    s.tribute = 100000;
    const l = wantedListing(s, "edel", 40);
    const bought = must(buyUnit(s, l.id, content));
    const before = bought.kingdoms.edel!.units.length;
    kingdomMarket(bought, withKingdomMarket(1, 0), createRng(1), NOW);
    expect(bought.kingdoms.edel!.units).toHaveLength(before);
  });

  it("연대가 가장 낮은 부대를 팔고, 다음 계절 매물에 먼저 나와 플레이어가 살 수 있다", () => {
    const s = atRank(newGame(3, content), "fiend", content);
    s.tribute = 100000;
    s.market.listings = [];
    const K = "bern";
    for (const id of Object.keys(s.kingdoms)) {
      if (id !== K)
        s.territories[id] = { kingdomId: id, status: "ruined", since: s.clock, garrison: [] };
    }
    const k = s.kingdoms[K]!;
    const lowest = [...k.units].sort((a, b) => a.cohesion - b.cohesion)[0]!;
    kingdomMarket(s, withKingdomMarket(0, 1), createRng(1), NOW);
    expect(k.units.some((u) => u.id === lowest.id)).toBe(false);
    expect(Object.values(k.formation.cells)).not.toContain(lowest.id);
    expect(s.market.disbanded).toHaveLength(1);
    const sold = s.market.disbanded[0]!;
    expect(sold).toMatchObject({ kingdomId: K, source: "sold" });
    expect(sold.unit.generalId).toBeUndefined();
    rollMarket(s, content);
    expect(s.market.listings[0]!.id).toBe(sold.id);
    expect(buyUnit(s, sold.id, content).ok).toBe(true);
  });

  it("출전 수(11) 이하인 왕국은 팔지 않는다", () => {
    const s = newGame(3, content);
    const k = s.kingdoms.bern!;
    k.units = k.units.slice(0, 11);
    for (const id of Object.keys(s.kingdoms)) {
      if (id !== "bern")
        s.territories[id] = { kingdomId: id, status: "ruined", since: s.clock, garrison: [] };
    }
    kingdomMarket(s, withKingdomMarket(0, 1), createRng(1), NOW);
    expect(k.units).toHaveLength(11);
  });

  it("상업 왕국은 두 배로 거래한다", () => {
    const merchant = content.kingdoms.find((k) => k.cultures.includes("merchant"))!.id;
    const plain = content.kingdoms.find(
      (k) => k.size === "middle" && !k.cultures.some((c) => km.tradeCultures.includes(c)),
    )!.id;
    const base = newGame(3, content);
    let sold = { [merchant]: 0, [plain]: 0 };
    const n = 400;
    for (let i = 0; i < n; i += 1) {
      const s = structuredClone(base);
      s.market.listings = [];
      kingdomMarket(s, content, createRng(i), NOW);
      for (const id of [merchant, plain]) {
        if (s.market.disbanded.some((d) => d.kingdomId === id))
          sold = { ...sold, [id]: sold[id]! + 1 };
      }
    }
    expect(sold[plain]! / n).toBeGreaterThan(km.sell - 0.07);
    expect(sold[plain]! / n).toBeLessThan(km.sell + 0.07);
    expect(sold[merchant]! / n).toBeGreaterThan(km.sell * 2 - 0.08);
    expect(sold[merchant]! / n).toBeLessThan(km.sell * 2 + 0.08);
  });
});

describe("국경 전투 (작업 지시서 T56)", () => {
  const sure = {
    ...content,
    campaign: { ...content.campaign, border: { ...content.campaign.border, chance: 1 } },
  };

  it("진 쪽 출전 부대 둘의 연대 −8, 소식 한 줄, 한 왕국은 한 해에 한 번", () => {
    const s = newGame(5, content);
    const before = structuredClone(s);
    const news = borderBattles(s, sure, createRng(2));
    expect(news.length).toBeGreaterThan(0);
    const seen = new Set<string>();
    for (const n of news) {
      expect(n.kind).toBe("war");
      expect(n.textKey).toBe("news.war.border");
      const { kingdom, other, loser } = n.params as Record<string, string>;
      expect(seen.has(kingdom!) || seen.has(other!)).toBe(false);
      seen.add(kingdom!);
      seen.add(other!);
      expect([kingdom, other]).toContain(loser);
      const winner = loser === kingdom ? other! : kingdom!;
      const drops = s.kingdoms[loser!]!.units.filter((u) => {
        const b = before.kingdoms[loser!]!.units.find((x) => x.id === u.id)!;
        return u.cohesion !== b.cohesion;
      });
      expect(drops.length).toBeLessThanOrEqual(2);
      expect(drops.length).toBeGreaterThan(0);
      for (const u of drops) {
        const b = before.kingdoms[loser!]!.units.find((x) => x.id === u.id)!;
        expect(u.cohesion).toBe(Math.max(0, b.cohesion - 8));
      }
      expect(s.kingdoms[winner]!.units).toEqual(before.kingdoms[winner]!.units);
    }
    // 싸우지 않은 왕국은 그대로다.
    for (const id of Object.keys(s.kingdoms)) {
      if (!seen.has(id)) expect(s.kingdoms[id]!.units).toEqual(before.kingdoms[id]!.units);
    }
  });

  it("플레이어의 영지(속국·멸망)는 국경 전투에 끼지 않는다", () => {
    for (let i = 0; i < 30; i += 1) {
      const s = newGame(5, content);
      s.territories.bern = {
        kingdomId: "bern",
        status: "vassal",
        since: s.clock,
        garrison: [],
        unrest: 0,
        tax: 0.5,
      };
      s.territories.edel = { kingdomId: "edel", status: "ruined", since: s.clock, garrison: [] };
      const bern = structuredClone(s.kingdoms.bern!);
      const news = borderBattles(s, sure, createRng(i));
      for (const n of news) {
        expect([n.params.kingdom, n.params.other]).not.toContain("bern");
        expect([n.params.kingdom, n.params.other]).not.toContain("edel");
      }
      expect(s.kingdoms.bern).toEqual(bern);
    }
  });

  it("해마다 봄 계절 처리에서 일어난다", () => {
    let s = newGame(5, content);
    let border = 0;
    for (let i = 0; i < 16; i += 1) {
      s = endSeason(s, sure);
      const fresh = s.news.filter(
        (n) =>
          n.textKey === "news.war.border" &&
          n.when.year === s.clock.year &&
          n.when.season === s.clock.season,
      );
      if (s.clock.season !== 0) expect(fresh).toEqual([]);
      border += fresh.length;
    }
    expect(border).toBeGreaterThan(0);
  });
});

describe("강국 정찰 (작업 지시서 T56, 미결 정리 6-4)", () => {
  it("강국에도 정찰을 보내 리포트를 받는다", () => {
    const majors = content.kingdoms.filter((k) => k.size === "major").map((k) => k.id);
    expect(majors.length).toBe(3);
    for (const id of majors) {
      const s = newGame(1, content);
      s.tribute = 1000;
      const next = must(applyDecision(s, { kind: "scout", kingdomId: id, mode: "force" }, content));
      const after = endSeason(next, content);
      expect(after.intel[id]!.takenLevel).toBe(3);
      expect(after.intel[id]!.snapshot.level).toBe(3);
    }
  });
});
