import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { createRng } from "@engine/rng";
import { generateNews, trendTactic } from "@game/news";
import { newGame } from "@game/newGame";
import { endSeason } from "@game/season";
import type { GameState, TacticId } from "@game/types";

/** 2단계 T18: 소식. */

const content = loadContent();
const news = content.campaign.news;
const NEXT = { year: 1, season: 1 as const, week: 0 };

function withBattles(): GameState {
  const s = newGame(1, content);
  s.battleHistory = [
    { kingdomId: "edel", tactic: "wings", won: true, when: { ...s.clock } },
    { kingdomId: "ruinedWatch", tactic: "bulwark", won: false, when: { ...s.clock } },
    // 지난 계절 전투는 소식이 되지 않는다.
    { kingdomId: "bern", tactic: "wedge", won: true, when: { year: 0, season: 3, week: 5 } },
  ];
  return s;
}

describe("소식 (기획서 11.4절)", () => {
  it("계절마다 3~6줄 이하, 모두 소문(confirmed false)이고 문자열 키가 있다", () => {
    const s = withBattles();
    for (let seed = 1; seed <= 200; seed += 1) {
      const items = generateNews(s, content, createRng(seed), NEXT);
      expect(items.length).toBeGreaterThanOrEqual(news.perSeason[0]);
      expect(items.length).toBeLessThanOrEqual(news.perSeason[1]);
      for (const it of items) {
        expect(it.confirmed).toBe(false);
        expect(content.strings[it.textKey], it.textKey).toBeTruthy();
        expect(it.when).toEqual(NEXT);
        // 문장의 자리표시자는 모두 파라미터로 채워진다.
        for (const m of content.strings[it.textKey]!.matchAll(/\{(\w+)\}/g)) {
          expect(it.params[m[1]!], `${it.textKey}:${m[1]}`).toBeDefined();
        }
      }
      expect(new Set(items.map((x) => x.id)).size).toBe(items.length);
    }
  });

  it("이번 계절의 전쟁과 던전 결과를 먼저 싣는다", () => {
    const items = generateNews(withBattles(), content, createRng(3), NEXT);
    const kinds = items.map((x) => x.kind);
    expect(kinds.slice(0, 2).sort()).toEqual(["dungeon", "war"]);
    expect(kinds.filter((k) => k === "war")).toHaveLength(1);
    const war = items.find((x) => x.kind === "war")!;
    if (!war.wrong) {
      expect(war).toMatchObject({ textKey: "news.war.playerWon", params: { kingdom: "edel" } });
    }
  });

  it("통계: 틀린 소문은 20% ± 2%p. 틀린 경향은 다른 전술, 틀린 던전은 다른 던전을 말한다", () => {
    const s = withBattles();
    const truth: Record<string, TacticId> = {};
    for (const k of content.kingdoms) truth[k.id] = trendTactic(s, k.id, content);
    let total = 0;
    let wrong = 0;
    for (let seed = 1; seed <= 2000; seed += 1) {
      for (const it of generateNews(s, content, createRng(seed), NEXT)) {
        total += 1;
        if (it.wrong) wrong += 1;
        if (it.kind === "trend") {
          const said = it.params.tactic as TacticId;
          expect(said === truth[it.params.kingdom as string]).toBe(!it.wrong);
        }
        if (it.kind === "dungeon") expect(it.params.dungeon === "ruinedWatch").toBe(!it.wrong);
        if (it.kind === "war") expect(it.params.kingdom === "edel").toBe(!it.wrong);
      }
    }
    expect(Math.abs(wrong / total - news.rumorWrong)).toBeLessThanOrEqual(0.02);
  });

  it("경향은 대응 가중치까지 넣은 다음 계절 가중치에서 가장 큰 전술이다", () => {
    const s = newGame(1, content);
    expect(trendTactic(s, "bern", content)).toBe("bulwark");
    expect(trendTactic(s, "edel", content)).toBe("wings");
    expect(trendTactic(s, "kron", content)).toBe("wedge");
    // 베른 근처에서 플레이어가 날개만 썼다면 날개를 이기는 쐐기에 +4가 붙는다.
    s.battleHistory = ["wings", "wings", "wings"].map((t) => ({
      kingdomId: "bern",
      tactic: t as TacticId,
      won: true,
      when: { ...s.clock },
    }));
    // 기사 5/3/2/1/1에 쐐기 +4 → 5/7/2/1/1.
    expect(trendTactic(s, "bern", content)).toBe("wedge");
  });

  it("맞는 경향 소식의 전술이 다음 계절 실제 전술과 맞는 비율 = 그 전술의 가중치 비율", () => {
    // 가중치 비율(사선 좌·우 1씩 포함): 에델(기마) 날개 6/12, 베른(기사) 방벽 5/12,
    // 크론(마도+상업) 쐐기 9/24.
    const expected: Record<string, number> = { edel: 6 / 12, bern: 5 / 12, kron: 9 / 24 };
    const hit: Record<string, number> = { edel: 0, bern: 0, kron: 0 };
    const seen: Record<string, number> = { edel: 0, bern: 0, kron: 0 };
    // 왕국이 12개라(T50) 세 나라의 경향 소식이 줄어 표본을 늘렸다.
    for (let seed = 1; seed <= 900; seed += 1) {
      const s1 = endSeason(newGame(seed, content), content);
      const s2 = endSeason(s1, content);
      for (const it of s1.news) {
        if (it.kind !== "trend" || it.wrong) continue;
        const id = it.params.kingdom as string;
        seen[id]! += 1;
        if (s2.kingdoms[id]!.lastTactic === it.params.tactic) hit[id]! += 1;
      }
    }
    for (const id of Object.keys(expected)) {
      expect(seen[id]).toBeGreaterThan(200);
      expect(Math.abs(hit[id]! / seen[id]! - expected[id]!), id).toBeLessThanOrEqual(0.07);
    }
  }, 60_000);

  it("endSeason이 소식을 넣고, 최근 4계절분만 남긴다", () => {
    let s = newGame(2, content);
    for (let i = 0; i < 6; i += 1) s = endSeason(s, content);
    const seasons = new Set(s.news.map((x) => `${x.when.year}-${x.when.season}`));
    expect(seasons.size).toBe(4);
    expect(s.news.length).toBeGreaterThanOrEqual(4 * news.perSeason[0]);
  });
});
