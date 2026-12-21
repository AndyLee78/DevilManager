import { afterEach, describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { deployView } from "@game/deployView";
import { newGame } from "@game/newGame";
import { autoPrologue } from "@game/prologue";
import { endSeason } from "@game/season";
import type { GameState } from "@game/types";
import { battleBackdrop } from "@ui/campaign/battleBackdrop";
import { useCampaignStore } from "@ui/campaign/campaignStore";

/** T82: 배경은 전투의 종류가 정한다. */

const content = loadContent();

afterEach(() => useCampaignStore.setState({ game: null, backdrop: "field" }));

/** 배치 화면의 편성 그대로 전투를 열었을 때의 배경. */
function fought(game: GameState): string {
  useCampaignStore.setState({ game });
  const f = deployView(game, content)!.formation;
  expect(useCampaignStore.getState().fight(f.cells, f.reserves)).toBe(true);
  return useCampaignStore.getState().backdrop;
}

describe("전투 배경", () => {
  it("던전은 던전, 탈환전과 공성은 성벽, 나머지는 들판", () => {
    const siege = { gateHp: 100, wall: 1 };
    expect(battleBackdrop({ targetKind: "dungeon" })).toBe("dungeon");
    expect(battleBackdrop({ targetKind: "prologue" })).toBe("siege");
    expect(battleBackdrop({ targetKind: "kingdom", siege })).toBe("siege");
    expect(battleBackdrop({ targetKind: "kingdom" })).toBe("field");
    expect(battleBackdrop({ targetKind: "vanguard" })).toBe("field");
    expect(battleBackdrop({ targetKind: "rebellion" })).toBe("field");
  });

  it("전투를 열면 그 전투의 배경이 정해지고, 앞 전투의 배경이 남지 않는다", () => {
    const start = newGame(1, content);
    expect(fought(start)).toBe("siege");
    const summer = endSeason(autoPrologue(newGame(1, content), content, 20), content);
    expect(fought(summer)).toBe("field");
  });
});
