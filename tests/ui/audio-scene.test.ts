import { describe, expect, it } from "vitest";
import { loadAudio } from "@content/audio";
import { loadContent } from "@content/load";
import { newGame } from "@game/newGame";
import type { Child, GameState } from "@game/types";
import { bgmFor, campaignSounds } from "@ui/audio/scene";

/** T86: 화면 → 배경 곡, 캠페인 상태 변화 → 소리. */

const game = newGame(3, loadContent());
const heard = (next: Partial<GameState>, prev: Partial<GameState> = {}) =>
  campaignSounds({ ...game, ...prev }, { ...game, ...prev, ...next });

describe("배경 곡", () => {
  it("전투는 싸우는 곳의 곡을 틀고, 끝나면 거두어 징글만 남긴다", () => {
    for (const place of ["field", "dungeon", "siege"] as const) {
      const id = bgmFor({ kind: "battle", place, finished: false });
      expect(id).toBe(`bgm.battle.${place}`);
      expect(Object.keys(loadAudio().sounds)).toContain(id);
      expect(bgmFor({ kind: "battle", place, finished: true })).toBeNull();
    }
  });

  it("거점, 본부, 병영 사이에서는 같은 곡이라 끊기지 않는다", () => {
    const of = (screen: "keep" | "hq" | "barracks") => bgmFor({ kind: "campaign", screen });
    expect(new Set([of("keep"), of("hq"), of("barracks")])).toEqual(new Set(["bgm.hq"]));
  });
});

describe("캠페인의 소리", () => {
  it("큰 결정, 원정 주 진행, 정찰 출발", () => {
    expect(heard({ decisionsLeft: game.decisionsLeft - 1 })).toEqual(["sfx.decision"]);
    expect(heard({ clock: { ...game.clock, week: game.clock.week + 1 } })).toEqual(["sfx.march"]);
    const scout = { kingdomId: "edel", kind: "scout", arriveWeek: 1, detected: false } as const;
    expect(heard({ pendingScouts: [scout] })).toEqual(["sfx.scout.depart"]);
  });

  it("계절이 넘어가면 정산 소리와 징글 하나. 더 큰 일이 있으면 그 징글이 대신한다", () => {
    const clock = { ...game.clock, season: 1 as const };
    expect(heard({ clock })).toEqual(["sfx.coin", "jingle.season"]);
    const child = { id: "child-1" } as Child;
    expect(heard({ clock, children: [child] })).toEqual(["sfx.coin", "jingle.birth"]);
    const grown = { ...game.player.generals[0]!, id: "child-1" };
    const player = { ...game.player, generals: [...game.player.generals, grown] };
    expect(heard({ clock, children: [], player }, { children: [child] })).toEqual([
      "sfx.coin",
      "jingle.comingOfAge",
    ]);
    expect(heard({ clock, lord: { ...game.lord, rank: "fiend" } })).toEqual([
      "sfx.coin",
      "jingle.rankUp",
    ]);
  });

  it("새 게임이나 다른 판을 불러올 때, 바뀐 것이 없을 때는 조용하다", () => {
    expect(campaignSounds(null, game)).toEqual([]);
    expect(campaignSounds(game, newGame(4, loadContent()))).toEqual([]);
    expect(heard({})).toEqual([]);
  });
});
