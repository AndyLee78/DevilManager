import { create } from "zustand";
import type { AdOutcome, RewardedAds } from "@platform/ads";

/**
 * 시험용 광고(T154). 진짜 광고 대신 TestAd 화면을 띄우고, 거기서 고른 결과를 돌려준다.
 * 개발 서버와 VITE_TEST_ADS=1로 만든 빌드에만 든다. 공개 웹판에는 들어가지 않는다(main.tsx).
 */
interface TestAdStore {
  finish: ((outcome: AdOutcome) => void) | null;
}

export const useTestAd = create<TestAdStore>(() => ({ finish: null }));

export const testAds: RewardedAds = {
  available: () => true,
  show: () =>
    new Promise((resolve) => {
      useTestAd.setState({
        finish: (outcome) => {
          useTestAd.setState({ finish: null });
          resolve(outcome);
        },
      });
    }),
};
