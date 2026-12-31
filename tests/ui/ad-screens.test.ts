import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { t } from "@content/text";
import { bonusOffer } from "@game/bonus";
import { declareExpedition, defaultSortie } from "@game/expedition";
import { newGame } from "@game/newGame";
import type { Expedition, GameState } from "@game/types";
import { noAds, setRewardedAds, type AdOutcome } from "@platform/ads";
import { testAds, useTestAd } from "@ui/ads/testAds";
import { AdBonus } from "@ui/campaign/AdBonus";
import { useCampaignStore } from "@ui/campaign/campaignStore";
import { ExpeditionScreen } from "@ui/campaign/ExpeditionScreen";
import { money } from "@ui/campaign/format";

/** T154: 광고 자리의 화면. */

const content = loadContent();
const REWARD = 20;

/** 던전을 치고 돌아오는 둘째 해. 받은 보상이 기록에 있다. */
function returning(phase: Expedition["phase"], won: boolean): GameState {
  const base = newGame(1, content);
  delete base.prologue;
  base.clock = { year: content.campaign.bonus.fromYear, season: 0, week: 0 };
  const { id } = content.dungeons.find((d) => d.kind === "frontier")!;
  const { units, reserves } = defaultSortie(base, content)!;
  const r = declareExpedition(base, { kind: "dungeon", id }, units, reserves, content);
  if (!r.ok) throw new Error(r.error);
  const s = r.state;
  s.expeditions[0]!.phase = phase;
  if (phase === "return") s.expeditions[0]!.result = { won, reason: "rout" };
  s.log.push({ when: { ...s.clock }, kind: "reward.dungeon", amount: REWARD });
  return s;
}
const expedition = (game: GameState) =>
  renderToStaticMarkup(createElement(ExpeditionScreen, { game }));
const relief = (game: GameState) =>
  renderToStaticMarkup(createElement(AdBonus, { game, kind: "relief" }));

beforeEach(() => {
  setRewardedAds(testAds);
});
afterEach(() => {
  setRewardedAds(noAds);
  useTestAd.setState({ finish: null });
  useCampaignStore.setState({ game: null, error: null });
});

describe("덤 단추가 보이는 곳", () => {
  it("이기고 돌아오는 원정에 광고라는 것과 받을 양을 적는다", () => {
    const game = returning("return", true);
    const n = money(bonusOffer(game, "spoils", content)!.amount);
    expect(expedition(game)).toContain(t("ui.ad.watch", { n }));
  });

  it("전투를 앞둔 원정과 진 원정에는 없다", () => {
    for (const game of [returning("battle", true), returning("return", false)]) {
      expect(bonusOffer(game, "spoils", content)).toBeDefined();
      expect(expedition(game)).not.toContain("ad-bonus");
    }
  });

  it("지원금은 공물이 모자랄 때만 보인다", () => {
    const game = returning("return", true);
    expect(relief({ ...game, tribute: 0 })).toBe("");
    expect(relief({ ...game, tribute: -1 })).toContain(
      t("ui.ad.watch", { n: money(content.campaign.bonus.relief.amount) }),
    );
  });

  it("광고가 없는 플랫폼(공개 웹판)에서는 보이지 않는다", () => {
    setRewardedAds(noAds);
    const game = { ...returning("return", true), tribute: -1 };
    expect(expedition(game)).not.toContain("ad-bonus");
    expect(relief(game)).toBe("");
  });
});

describe("시험용 광고의 세 경우", () => {
  const play = async (outcome: AdOutcome) => {
    const game = returning("return", true);
    useCampaignStore.setState({ game, error: null });
    const watching = useCampaignStore.getState().watchForBonus("spoils");
    // 광고가 떠 있는 동안에는 아직 받지 않는다.
    expect(useCampaignStore.getState().game).toBe(game);
    useTestAd.getState().finish!(outcome);
    expect(await watching).toBe(outcome);
    expect(useTestAd.getState().finish).toBeNull();
    return { game, after: useCampaignStore.getState().game! };
  };

  it("끝까지 보면 덤을 받는다", async () => {
    const { game, after } = await play("rewarded");
    expect(after.tribute - game.tribute).toBe(REWARD * content.campaign.bonus.spoils.rate);
  });

  it("중간에 닫거나 광고가 없으면 보상도 벌도 없다", async () => {
    for (const outcome of ["closed", "none"] as const) {
      const { game, after } = await play(outcome);
      expect(after).toBe(game);
      expect(useCampaignStore.getState().error).toBeNull();
    }
  });
});
