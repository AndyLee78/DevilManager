import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { t } from "@content/text";
import { chronicle } from "@game/chronicle";
import { GUIDE_IDS, currentGoal, guideTextKey } from "@game/guide";
import { HEROES_ID } from "@game/heroParty";
import { scoutMayBeLate } from "@game/intel";
import { atRank } from "@game/levels";
import { newGame } from "@game/newGame";
import type { GameState } from "@game/types";
import { useCampaignStore } from "@ui/campaign/campaignStore";
import { goalJump } from "@ui/campaign/goalJump";
import { ScoutConfirm } from "@ui/campaign/ScoutConfirm";

/** T179: 안내가 화면에 있는 것만 말한다. */

const content = loadContent();
const weeks = content.campaign.season.weeks;
const intel = content.campaign.intel;

function opened(): GameState {
  const s = newGame(1, content);
  delete s.prologue;
  return s;
}

beforeEach(() => {
  useCampaignStore.setState({ game: null, screen: "keep", selected: null, jumped: false });
});

describe("목표의 「가기」", () => {
  it("고를 곳이 없으면 앞서 고른 닫힌 던전을 연 채로 두지 않는다", () => {
    const s = atRank(opened(), "fiend", content);
    s.intel = {};
    chronicle(s, "fieldWon", { place: "edel" });
    useCampaignStore.setState({ selected: "ruinedWatch" });
    useCampaignStore.getState().follow(goalJump(s, currentGoal(s, content), content)!);
    expect(useCampaignStore.getState()).toMatchObject({ screen: "map", selected: null });
  });
});

describe("우두머리 안내", () => {
  it("탈환전에서는 왕관을 보라고 하고, 던전에서는 싸움이 시작되면 보인다고 한다", () => {
    expect(guideTextKey(newGame(1, content), "deployBoss")).toBe("tutorial.deployBoss");
    expect(guideTextKey(opened(), "deployBoss")).toBe("tutorial.deployBossHidden");
    expect(t("tutorial.deployBossHidden")).not.toBe("tutorial.deployBossHidden");
  });
  it("다른 안내의 글은 그대로다", () => {
    for (const id of GUIDE_IDS) {
      if (id !== "deployBoss") expect(guideTextKey(opened(), id)).toBe(`tutorial.${id}`);
    }
  });
});

describe("늦은 정찰", () => {
  const warn = t("ui.scout.late", { n: 1 }).split("1")[1]!;
  const page = (s: GameState, mode: "scout" | "force", id = "edel") => {
    // 서버 렌더는 첫 상태를 읽는다.
    useCampaignStore.getInitialState().game = s;
    return renderToStaticMarkup(createElement(ScoutConfirm, { id, mode, onDone: () => {} }));
  };

  it("가장 늦은 도착이 이번 계절의 마지막 주를 넘을 때만 늦을 수 있다", () => {
    const s = opened();
    for (const mode of ["scout", "force"] as const) {
      const last = weeks - 1 - intel[mode].arriveWeeks[1];
      s.clock.week = last;
      expect(scoutMayBeLate(s, "edel", mode, content)).toBe(false);
      s.clock.week = last + 1;
      expect(scoutMayBeLate(s, "edel", mode, content)).toBe(true);
    }
  });

  it("용사의 리포트는 낡지 않으므로 말하지 않는다", () => {
    const s = opened();
    s.clock.week = weeks - 1;
    expect(scoutMayBeLate(s, HEROES_ID, "scout", content)).toBe(false);
  });

  it("보내기 전의 확인 창이 미리 말한다", () => {
    const s = opened();
    expect(page(s, "scout")).not.toContain(warn);
    s.clock.week = weeks - 2;
    expect(page(s, "scout")).toContain(warn);
    useCampaignStore.getInitialState().game = null;
  });
});
