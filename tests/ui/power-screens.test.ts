import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { setLocale, t } from "@content/text";
import { finishBattle, startBattle, stepRound } from "@engine/battle/simulate";
import type { ArmyInput, BattleResult, CellId, Side, TroopId } from "@engine/battle/types";
import { createRng } from "@engine/rng";
import { markGuideSeen, nextGuide, GUIDE_IDS, type GuideId } from "@game/guide";
import { startHeroBattle } from "@game/heroes";
import { atRank, powerUnlocks, rankUnlocks } from "@game/levels";
import { newGame } from "@game/newGame";
import { loadedPowers, sealPowers } from "@game/powers";
import type { GameState } from "@game/types";
import { BattleScreen } from "@ui/battle/BattleScreen";
import { useBattleStore } from "@ui/battle/battleStore";
import { useCampaignStore } from "@ui/campaign/campaignStore";
import { DeployScreen } from "@ui/campaign/DeployScreen";
import { HeroesWindow } from "@ui/campaign/HeroesPanels";
import { HqScreen } from "@ui/campaign/HqScreen";
import { PowerLoad } from "@ui/campaign/PowerLoad";
import { HERO_CELLS, heroInvading, heroSummer } from "../helpers/heroes";

/** T122: 장전, 봉인, 쓴 권능이 보이는 화면. */

const content = loadContent();
const store = () => useCampaignStore.getState();

/** 서버 렌더는 스토어의 처음 상태를 읽는다. 지금 상태를 잠깐 얹는다. */
function render(el: ReactNode): string {
  const stores = [useCampaignStore, useBattleStore] as const;
  const saved = stores.map((s) => ({ ...s.getInitialState() }));
  for (const s of stores) Object.assign(s.getInitialState(), s.getState());
  try {
    return renderToStaticMarkup(el);
  } finally {
    stores.forEach((s, i) => Object.assign(s.getInitialState(), saved[i]));
  }
}

function at(rank: "ember" | "fiend" | "demon" | "overlord"): GameState {
  const s = atRank(newGame(3, content), rank, content);
  delete s.prologue;
  return s;
}

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
});
afterEach(() => {
  setLocale("ko");
  useBattleStore.getState().reset();
  useCampaignStore.setState({ game: null, screen: "keep", heroesNotice: null });
});

describe("배치의 권능 탭", () => {
  it("첫 권능이 열린 뒤에만 탭이 있다", () => {
    const tab = `>${t("ui.deploy.tab.power")}<`;
    const invading = heroInvading(heroSummer("declared"));
    expect(render(createElement(DeployScreen, { game: invading }))).toContain(tab);
    expect(render(createElement(DeployScreen, { game: newGame(1, content) }))).not.toContain(tab);
  });

  it.each(["ko", "en"] as const)(
    "%s: 제 출신에 열리는 권능 모두 이름과 효과가 보이고, 잠긴 것은 열리는 등급을 보인다",
    (locale) => {
      setLocale(locale);
      const page = render(createElement(PowerLoad, { game: at("fiend") }));
      const unlock = powerUnlocks("ember", content);
      for (const p of unlock) expect(page).toContain(t(`power.${p.id}`));
      expect(page).toContain(String(content.balance.powers.dreadCry.morale));
      for (const p of unlock.slice(1)) {
        expect(page).toContain(t("ui.power.locked", { rank: t(`rank.${p.rank}`) }));
      }
      expect(page).not.toContain("{");
    },
  );

  it("새로 고르면 먼저 고른 것이 빠지고 칸은 늘 가득하다", () => {
    useCampaignStore.setState({ game: at("overlord") });
    const [first, second] = loadedPowers(store().game!, content);
    store().setPowers([second!, "dominion"]);
    expect(store().error).toBeNull();
    expect(loadedPowers(store().game!, content)).toEqual([second, "dominion"]);
    expect(loadedPowers(store().game!, content)).not.toContain(first);
  });
});

describe("봉인", () => {
  it("본부와 배치에 풀리는 때가 보이고, 봉인되지 않았으면 없다", () => {
    const free = at("demon");
    const sealed = structuredClone(free);
    sealPowers(sealed, content);
    const word = t("ui.power.sealed", { when: "@" }).split("@")[0]!;
    for (const el of [HqScreen, PowerLoad]) {
      expect(render(createElement(el, { game: free }))).not.toContain(word);
      expect(render(createElement(el, { game: sealed }))).toContain(word);
    }
  });

  it("용사에게 진 결과 창이 알린다. 이기면 없다", () => {
    const word = t("ui.power.sealed", { when: "@" }).split("@")[0]!;
    for (const winner of ["a", "b"] as const) {
      const game = heroInvading(heroSummer("declared"));
      const battle = finishBattle(startHeroBattle(game, content));
      const result: BattleResult = { ...battle, winner };
      useCampaignStore.setState({ game, heroesNotice: null });
      store().resolveBattle(result);
      const page = render(createElement(HeroesWindow));
      expect(page).toContain(t(`ui.heroes.result.${winner === "a" ? "won" : "lost"}`));
      expect(page.includes(word)).toBe(winner === "b");
    }
    expect(Object.keys(HERO_CELLS)).toHaveLength(4);
  });
});

describe("쓴 권능의 결과", () => {
  const army = (side: Side, ability: number): ArmyInput => ({
    units: content.tactics.bulwark.map((s) => ({
      id: `${side}-${s.cell}`,
      troop: s.troop as TroopId,
      cell: s.cell as CellId,
      ability,
      cohesion: 50,
    })),
    reserves: [],
    ...(side === "a" ? { powers: { loaded: ["dreadCry", "bloodPact"], uses: 2 } } : {}),
  });
  function page(ability: number, threat: number): string {
    const session = startBattle(
      { a: army("a", ability), b: army("b", 65), recordEvents: true },
      content,
      createRng(5),
    );
    stepRound(session, {});
    const hurt = session.units.find((u) => u.side === "a" && u.alive && u.hp < u.maxHp)!;
    stepRound(session, {
      powers: [
        { side: "a", power: "dreadCry", lane: 4 },
        { side: "a", power: "bloodPact", unitId: hurt.id },
      ],
    });
    useBattleStore.setState({ watchMode: "result" });
    useBattleStore.getState().beginFromSession(session, "a");
    return render(
      createElement(BattleScreen, {
        onBack: () => undefined,
        powerCost: { threat, cohesion: content.campaign.powers.bloodPactCoh },
      }),
    );
  }

  it("끝난 전투에는 메뉴와 배속 단추가 없어 결과 창을 덮지 않는다 (T162)", () => {
    const html = page(85, 0);
    expect(html).toContain(t("ui.result.victory"));
    expect(html).not.toContain("drawer-toggle");
    expect(html).not.toContain("battle-quick-speed");
  });

  it("이기면 위협도까지, 지거나 던전이면 권능만 적는다", () => {
    const threat = t("ui.power.costThreat", { n: 1 });
    const used = t("ui.power.atLane", { power: t("power.dreadCry"), lane: 4 });
    const coh = t("ui.power.costCoh", { n: -content.campaign.powers.bloodPactCoh });
    const won = page(85, 1);
    expect(won).toContain(t("ui.result.victory"));
    for (const x of [used, coh, threat]) expect(won).toContain(x);
    const dungeon = page(85, 0);
    expect(dungeon).toContain(used);
    expect(dungeon).not.toContain(t("ui.power.costThreat", { n: 0 }));
    const lost = page(45, 1);
    expect(lost).toContain(t("ui.result.defeat"));
    expect(lost).toContain(used);
    expect(lost).not.toContain(threat);
  });
});

describe("첫 권능의 안내", () => {
  const only = (s: GameState, id: GuideId) =>
    GUIDE_IDS.filter((x) => x !== id).reduce((x, g) => markGuideSeen(x, g), s);

  it("흉마귀가 된 뒤의 첫 배치에서 두 문장으로 한 번 알린다", () => {
    expect(nextGuide(only(at("ember"), "powerFirst"), "deploy", content)).toBeUndefined();
    const s = only(at("fiend"), "powerFirst");
    expect(nextGuide(s, "hq", content)).toBeUndefined();
    expect(nextGuide(s, "deploy", content)).toBe("powerFirst");
    expect(nextGuide(markGuideSeen(s, "powerFirst"), "deploy", content)).toBeUndefined();
    for (const locale of ["ko", "en"] as const) {
      setLocale(locale);
      expect(t("tutorial.powerFirst").match(/\.(\s|$)/g)).toHaveLength(2);
    }
  });

  it("등급이 오르면 새로 열린 권능이 하나씩 적힌다", () => {
    const powers = rankUnlocks("ember", "overlord", "ember", content).filter(
      (u) => u.kind === "power",
    );
    expect(powers.map((u) => u.kind === "power" && u.power)).toEqual(
      powerUnlocks("ember", content).map((p) => p.id),
    );
  });
});
