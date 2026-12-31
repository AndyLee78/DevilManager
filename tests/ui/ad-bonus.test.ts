import { afterEach, describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { newGame } from "@game/newGame";
import { autoPrologue } from "@game/prologue";
import { noAds, setRewardedAds, type AdOutcome } from "@platform/ads";
import { useCampaignStore } from "@ui/campaign/campaignStore";

const content = loadContent();
const store = () => useCampaignStore.getState();

function poor() {
  const game = autoPrologue(newGame(1, content), content, 20);
  game.clock = { year: content.campaign.bonus.fromYear, season: 0, week: 0 };
  game.tribute = -10;
  useCampaignStore.setState({ game, error: null });
  return game;
}
/** 정해진 결과를 돌려주는 시험용 광고. 몇 번 떴는지 센다. */
function fake(outcome: AdOutcome) {
  const ads = {
    shown: 0,
    available: () => true,
    show: () => {
      ads.shown += 1;
      return Promise.resolve(outcome);
    },
  };
  setRewardedAds(ads);
  return ads;
}

afterEach(() => {
  setRewardedAds(noAds);
  useCampaignStore.setState({ game: null, error: null });
});

describe("광고와 덤(T153)", () => {
  it("광고가 없는 플랫폼에서는 덤을 받을 길이 없다", async () => {
    const game = poor();
    expect(await store().watchForBonus("relief")).toBe("none");
    expect(store().game).toBe(game);
    expect(store().error).toBeNull();
  });

  it("끝까지 보면 받고, 닫거나 광고가 없으면 아무 일도 없다", async () => {
    for (const outcome of ["closed", "none"] as const) {
      const game = poor();
      fake(outcome);
      expect(await store().watchForBonus("relief")).toBe(outcome);
      expect(store().game).toBe(game);
    }
    const game = poor();
    fake("rewarded");
    expect(await store().watchForBonus("relief")).toBe("rewarded");
    expect(store().game!.tribute).toBe(game.tribute + content.campaign.bonus.relief.amount);
  });

  it("받을 덤이 없으면 광고도 띄우지 않는다", async () => {
    poor();
    const ads = fake("rewarded");
    expect(await store().watchForBonus("spoils")).toBe("none");
    expect(ads.shown).toBe(0);
  });
});
