import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { t } from "@content/text";
import { finishBattle } from "@engine/battle/simulate";
import { deployView } from "@game/deployView";
import { startHeroBattle } from "@game/heroes";
import { atRank } from "@game/levels";
import { newGame } from "@game/newGame";
import type { GameState, HeroRaidState } from "@game/types";
import { useCampaignStore } from "@ui/campaign/campaignStore";
import { DeployScreen } from "@ui/campaign/DeployScreen";
import { HqScreen } from "@ui/campaign/HqScreen";

/** T117: 용사가 와도 판이 막히지 않는 최소한의 화면. 정찰과 초상은 T118에서 넣는다. */

const content = loadContent();
const store = () => useCampaignStore.getState();

function html(el: (props: { game: GameState }) => ReactNode, game: GameState): string {
  const first = useCampaignStore.getInitialState();
  const saved = { ...first };
  Object.assign(first, store());
  try {
    return renderToStaticMarkup(createElement(el, { game }));
  } finally {
    Object.assign(first, saved);
  }
}

/** 용사가 떠난 여름. */
function summer(phase: HeroRaidState["phase"]): GameState {
  const s = atRank(newGame(3, content), "demon", content);
  delete s.prologue;
  s.clock.season = 1;
  s.heroRaid = {
    party: "A",
    phase,
    cells: { F3: "heroA1", M5: "heroA2", B3: "heroA3", M3: "heroA4" },
  };
  return s;
}

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
});
afterEach(() => {
  useCampaignStore.setState({ game: null, screen: "keep", selected: null });
});

describe("용사 원정의 화면", () => {
  it("소식을 듣기 전에는 본부에 보이지 않고, 들은 뒤에는 언제 오는지 알린다", () => {
    expect(html(HqScreen, summer("hidden"))).not.toContain(t("ui.pill.heroes"));
    expect(html(HqScreen, summer("declared"))).toContain(t("ui.heroes.hqDeclared"));
  });

  it("도착 → 배치 → 전투 → 결과가 이어진다", () => {
    useCampaignStore.setState({ game: summer("declared"), screen: "hq" });
    store().endSeason();
    expect(store().game!.heroRaid!.phase).toBe("invading");
    store().endSeason();
    expect(store().error).toBe("heroesPending");

    const v = deployView(store().game!, content)!;
    const page = html(DeployScreen, store().game!);
    expect(page).toContain(t("ui.heroes.defense"));
    expect(page).not.toContain("heroA");
    expect(store().fight(v.formation.cells, v.formation.reserves)).toBe(true);
    expect(store()).toMatchObject({ screen: "battle", backdrop: "defense" });

    const result = finishBattle(startHeroBattle(store().game!, content));
    store().resolveBattle(result);
    expect(store().screen).toBe("hq");
    expect(store().game!.heroRaid).toBeUndefined();
    expect(store().game!.news.some((n) => n.textKey.startsWith("news.war.heroes."))).toBe(true);
  });
});
