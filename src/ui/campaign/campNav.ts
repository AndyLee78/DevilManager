import type { CampaignScreen } from "./campaignStore";

/**
 * 메뉴 묶음(T99, 기획서 22장). 첫 줄은 여섯 묶음, 둘째 줄은 고른 묶음의 화면들이다.
 * 화면이 하나인 묶음은 둘째 줄이 없다.
 */
export interface NavGroup {
  id: "keep" | "hq" | "field" | "army" | "house" | "court";
  screens: readonly CampaignScreen[];
}

export const NAV_GROUPS: readonly NavGroup[] = [
  { id: "keep", screens: ["keep"] },
  { id: "hq", screens: ["hq", "territory", "chronicle"] },
  { id: "field", screens: ["map", "report", "expedition"] },
  { id: "army", screens: ["barracks", "roster", "market"] },
  { id: "house", screens: ["family"] },
  { id: "court", screens: ["staff", "council"] },
];

/** 배치는 원정의 한 단계라 원정에 든다. */
export function navScreen(screen: CampaignScreen): CampaignScreen {
  return screen === "deploy" ? "expedition" : screen;
}

export function groupOf(screen: CampaignScreen): NavGroup | undefined {
  const s = navScreen(screen);
  return NAV_GROUPS.find((g) => g.screens.includes(s));
}
