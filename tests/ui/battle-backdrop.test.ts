import { afterEach, describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { deployView } from "@game/deployView";
import { newGame } from "@game/newGame";
import { autoPrologue } from "@game/prologue";
import { endSeason } from "@game/season";
import type { GameState } from "@game/types";
import { battleBackdrop, enemyCoat } from "@ui/campaign/battleBackdrop";
import { useCampaignStore } from "@ui/campaign/campaignStore";
import { enemyUnits } from "@ui/campaign/deployPanel";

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

describe("적의 소속색과 장군 표시(T83)", () => {
  it("왕국·선발대·반란·잔당은 그 왕국, 던전은 던전, 탈환전은 교단의 색", () => {
    const bern = content.kingdoms.find((k) => k.id === "bern")!.colors;
    const { dungeon, church } = content.campaign.armyColors;
    for (const targetKind of ["kingdom", "vanguard", "rebellion"] as const) {
      expect(enemyCoat({ targetKind, targetId: "bern" }, content)).toEqual(bern);
    }
    expect(enemyCoat({ targetKind: "dungeon", targetId: "remnant-bern" }, content)).toEqual(bern);
    expect(enemyCoat({ targetKind: "dungeon", targetId: "jackalDen" }, content)).toEqual(dungeon);
    expect(enemyCoat({ targetKind: "prologue", targetId: "keep" }, content)).toEqual(church);
  });

  it("전투를 열면 적의 소속색도 정해진다", () => {
    fought(newGame(1, content));
    expect(useCampaignStore.getState().enemyCoat).toEqual(content.campaign.armyColors.church);
  });

  it("정찰 등급이 3보다 낮으면 적도 장군 표시도 화면에 넘어가지 않는다", () => {
    const cells = {
      F4: { troop: "shield", hasGeneral: true },
      B2: { troop: "archer", hasGeneral: false },
    } as const;
    for (const level of [0, 1, 2]) {
      const state = newGame(1, content);
      const view = deployView(state, content)!;
      expect(enemyUnits({ ...view.enemy, kind: "fog", level } as never)).toEqual([]);
    }
    const seen = enemyUnits({ kind: "silhouette", level: 3, cells, reserveCount: 0, stale: false });
    expect(seen.map((u) => [u.cell, u.hasGeneral])).toEqual([
      ["F4", true],
      ["B2", false],
    ]);
  });
});
