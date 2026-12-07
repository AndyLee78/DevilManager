import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { NO_FAMILY } from "@game/autoFamily";
import { autoRun } from "@game/autoplay";
import {
  councilTarget,
  effectiveAbility,
  NO_WORLD,
  sortiePower,
  worldDecide,
  type AutoWorldOptions,
} from "@game/autoWorld";
import { activeGenerals } from "@game/generals";
import { atRank, generalSlots } from "@game/levels";
import { newGame } from "@game/newGame";
import type { GameState } from "@game/types";

/** 5단계 T60: 월드 자동 방침(측정 도구의 시장·병영·평의회·망명 장군 흉내). */

const content = loadContent();

/** 탈환을 마친 흉마귀 판(시장이 열린다). */
function fiendGame(seed = 3): GameState {
  const s = atRank(newGame(seed, content), "fiend", content);
  delete s.prologue;
  s.tribute = 100000;
  return s;
}

const ONLY = (o: Partial<AutoWorldOptions>): AutoWorldOptions => ({ ...NO_WORLD, ...o });

function fieldedOk(s: GameState): void {
  const fielded = new Set(Object.values(s.player.formation.cells));
  const inField = s.player.units.filter((u) => fielded.has(u.id));
  const out = s.player.units.filter((u) => !fielded.has(u.id));
  const weakest = Math.min(...inField.map((u) => effectiveAbility(u, content)));
  for (const u of out) expect(effectiveAbility(u, content)).toBeLessThanOrEqual(weakest);
}

describe("worldDecide (작업 지시서 T60)", () => {
  it("NO_WORLD는 아무것도 바꾸지 않는다", () => {
    const s = fiendGame();
    expect(worldDecide(s, NO_WORLD, content)).toBe(s);
  });

  it("병영 위주: 부대를 창설해 공물을 쓰고, 출전 칸을 강한 부대로 채운다", () => {
    const s = fiendGame();
    const next = worldDecide(s, ONLY({ growth: "barracks" }), content);
    expect(next.player.units.length).toBeGreaterThan(s.player.units.length);
    expect(next.tribute).toBeLessThan(s.tribute);
    expect(next.market.listings).toEqual(s.market.listings);
    fieldedOk(next);
  });

  it("시장 위주: 매물을 사고, 출전 칸을 강한 부대로 채운다. 출전 전력이 오른다", () => {
    const s = fiendGame();
    const next = worldDecide(s, ONLY({ growth: "market" }), content);
    expect(next.market.listings.length).toBeLessThan(s.market.listings.length);
    expect(next.tribute).toBeLessThan(s.tribute);
    expect(sortiePower(next, content)).toBeGreaterThan(sortiePower(s, content));
    fieldedOk(next);
  });

  it("망명 장군: 장군 슬롯이 비면 산다", () => {
    let seed = 1;
    while (fiendGame(seed).market.exiles.length === 0) seed += 1;
    const s = fiendGame(seed);
    expect(activeGenerals(s.player.generals).length).toBeLessThan(generalSlots(s, content));
    const next = worldDecide(s, ONLY({ exiles: true }), content);
    expect(next.player.generals.length).toBeGreaterThan(s.player.generals.length);
  });

  it("평의회 따름: 계절 과제가 「부대 사기」면 산다. 무시하면 사지 않는다", () => {
    const s = fiendGame();
    s.council.season = { ...s.council.season!, id: "buyUnit" };
    const follow = worldDecide(s, ONLY({ council: "follow" }), content);
    expect(follow.player.units).toHaveLength(s.player.units.length + 1);
    const ignore = worldDecide(s, ONLY({ council: "ignore" }), content);
    expect(ignore.player.units).toHaveLength(s.player.units.length);
  });

  it("평의회 따름: 계절 과제가 던전이면 칠 곳이 던전으로 바뀐다", () => {
    // 변경 던전이 열린 첫 등급(보급로 던전은 「보급로 끊기」 과제의 몫이다).
    const s = newGame(3, content);
    delete s.prologue;
    s.council.season = { ...s.council.season!, id: "dungeonClear" };
    expect(councilTarget(s, ONLY({ council: "follow" }), content)?.kind).toBe("dungeon");
    expect(councilTarget(s, NO_WORLD, content)).toBeUndefined();
    s.council.season = { ...s.council.season, id: "fieldWin" };
    expect(councilTarget(s, ONLY({ council: "follow" }), content)).toBeUndefined();
  });
});

describe("autoRun과 월드 방침 (작업 지시서 T60)", () => {
  const world: AutoWorldOptions = { growth: "market", council: "follow", exiles: true };

  it("같은 시드와 방침이면 같은 결과다", () => {
    const start = newGame(5, content);
    delete start.prologue;
    const a = autoRun(start, 12, "conquestVassal", content, NO_FAMILY, undefined, world);
    const b = autoRun(start, 12, "conquestVassal", content, NO_FAMILY, undefined, world);
    expect(a.state).toEqual(b.state);
  });

  it("garrison: 「속국 위주」가 속국마다 그 수만큼 주둔시킨다(없으면 2)", () => {
    const start = atRank(newGame(3, content), "demon", content);
    delete start.prologue;
    start.territories.bern = {
      kingdomId: "bern",
      status: "vassal",
      since: { ...start.clock },
      garrison: [],
      unrest: 0,
      tax: 0.5,
    };
    const run = (w: AutoWorldOptions) =>
      autoRun(start, 1, "conquestVassal", content, NO_FAMILY, undefined, w).seasons[0]!;
    const bern = (w: AutoWorldOptions) => run(w).territories.find((t) => t.id === "bern")!;
    expect(bern(NO_WORLD).garrison).toBe(2);
    expect(bern({ ...NO_WORLD, garrison: content.campaign.conquest.maxGarrison }).garrison).toBe(
      content.campaign.conquest.maxGarrison,
    );
  });

  it("NO_WORLD를 넘기면 월드 방침을 빼고 돌린 것과 같다", () => {
    const start = newGame(5, content);
    delete start.prologue;
    const a = autoRun(start, 8, "conquestVassal", content);
    const b = autoRun(start, 8, "conquestVassal", content, NO_FAMILY, undefined, NO_WORLD);
    expect(a.state).toEqual(b.state);
  });
});
