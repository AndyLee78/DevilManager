/**
 * 보상형 광고 어댑터(T153, Q-088). 게임은 「끝까지 봤는가」만 안다.
 * 광고가 없는 플랫폼(공개 웹판, 스팀)은 기본값인 noAds를 그대로 쓴다. 그러면 덤을 받을 길이 없다.
 */

/** rewarded 끝까지 봤다, closed 중간에 닫았다, none 보여 줄 광고가 없다. */
export type AdOutcome = "rewarded" | "closed" | "none";

export interface RewardedAds {
  available(): boolean;
  show(): Promise<AdOutcome>;
}

export const noAds: RewardedAds = {
  available: () => false,
  show: () => Promise.resolve("none"),
};

let current: RewardedAds = noAds;

export function rewardedAds(): RewardedAds {
  return current;
}

/** 플랫폼이 시작할 때 한 번 끼운다. */
export function setRewardedAds(ads: RewardedAds): void {
  current = ads;
}
