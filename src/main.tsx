import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { loadContent } from "@content/load";
import { App } from "@ui/App";
import { initAudio } from "@ui/audio/audio";
import { setRewardedAds } from "@platform/ads";
import { initLocale } from "@ui/theme/locale";
import { initUiScale } from "@ui/theme/uiScale";
import "@ui/theme/theme.css";
import "./index.css";
import "@ui/theme/touch.css";

loadContent();
initLocale();
initUiScale();
initAudio();

const rootElement = document.querySelector("#root");

if (!(rootElement instanceof HTMLElement)) {
  throw new Error("Missing #root");
}

// 시험용 광고(T154). 공개 빌드에서는 이 줄이 청크째 빠져 「광고 없음」으로 남는다.
if (import.meta.env.DEV || import.meta.env.VITE_TEST_ADS === "1") {
  setRewardedAds((await import("@ui/ads/testAds")).testAds);
}

createRoot(rootElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
