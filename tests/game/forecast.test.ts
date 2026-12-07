import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { advanceWeek, declareExpedition } from "@game/expedition";
import { mapView, seasonForecast } from "@game/forecast";
import { newGame } from "@game/newGame";
import type { Result } from "@game/result";
import { applyDecision, endSeason } from "@game/season";
import type { GameState } from "@game/types";

/** 2단계 T21: 본부 수지 예상과 지도 요약. */

const content = loadContent();
const e = content.campaign.economy;

function must(r: Result<GameState>): GameState {
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

describe("이번 계절 예상 수지", () => {
  it("새 게임: 수입 − 유지비 − 봉급 − 시설", () => {
    const s = newGame(1, content);
    const f = seasonForecast(s, content);
    const expected =
      e.homeIncome -
      e.unitUpkeep * s.player.units.length -
      e.salary * s.player.generals.length -
      e.facilityUpkeep * s.player.facilities.training;
    expect(f.total).toBe(expected);
    expect(f.endBalance).toBe(s.tribute + expected);
    expect(f.lines.every((l) => !l.booked)).toBe(true);
  });

  it("이미 쓴 정찰비와 원정 유지비가 이번 계절 줄로 들어가고, 계절 끝 예상은 정산과 같다", () => {
    let s = newGame(2, content);
    s = must(applyDecision(s, { kind: "scout", kingdomId: "bern", mode: "scout" }, content));
    const units = Object.values(s.player.formation.cells) as string[];
    s = must(declareExpedition(s, { kind: "dungeon", id: "ruinedWatch" }, units, [], content));
    s = must(advanceWeek(s, "continue", content)); // 집결
    s = must(advanceWeek(s, "continue", content)); // 이동 1주 → 도착
    s = must(advanceWeek(s, "retreat", content)); // 회군 1주 → 끝
    expect(s.expeditions[0]!.phase).toBe("done");
    const f = seasonForecast(s, content);
    const scout = f.lines.find((l) => l.kind === "intel.scout")!;
    expect(scout).toMatchObject({ amount: -content.campaign.intel.scout.cost, booked: true });
    const upkeep = f.lines.find((l) => l.kind === "expedition.upkeep")!;
    expect(upkeep.amount).toBeCloseTo(-3 * 11 * e.expeditionPerUnitWeek);
    // 계절 끝 예상 잔액은 실제 정산 뒤 잔액과 같다.
    expect(endSeason(s, content).tribute).toBeCloseTo(f.endBalance);
  });

  it("지난 계절 기록은 이번 계절 수지에 넣지 않는다", () => {
    let s = newGame(3, content);
    s = must(applyDecision(s, { kind: "scout", kingdomId: "edel", mode: "force" }, content));
    s = endSeason(s, content);
    expect(seasonForecast(s, content).lines.some((l) => l.booked)).toBe(false);
  });
});

describe("지도 요약", () => {
  it("노드마다 길의 주수와 리포트·대기 정찰을 싣고, 왕국 내부 상태는 싣지 않는다", () => {
    let s = newGame(4, content);
    s = must(applyDecision(s, { kind: "scout", kingdomId: "kron", mode: "scout" }, content));
    const v = mapView(s, content);
    const byId = new Map(v.nodes.map((n) => [n.id, n]));
    expect(byId.get("home")!.weeks).toBe(0);
    expect(byId.get("kron")!.weeks).toBe(3);
    expect(byId.get("kron")!.pending?.kind).toBe("scout");
    expect(byId.get("edel")!.report).toBeUndefined();
    const json = JSON.stringify(v);
    expect(json).not.toContain('"formation"');
    expect(json).not.toContain('"cohesion"');
    expect(v.edges).toHaveLength(content.map.edges.length);
  });

  it("이번 계절에 싸운 왕국과 보상받은 던전을 표시한다", () => {
    const s = newGame(5, content);
    s.battleHistory.push({ kingdomId: "bern", tactic: "wedge", won: false, when: { ...s.clock } });
    s.dungeons.jackalDen!.lastRewardAt = { ...s.clock };
    const byId = new Map(mapView(s, content).nodes.map((n) => [n.id, n]));
    expect(byId.get("bern")!.foughtThisSeason).toBe(true);
    expect(byId.get("edel")!.foughtThisSeason).toBe(false);
    expect(byId.get("jackalDen")!.rewardedThisSeason).toBe(true);
  });
});
