import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { nameText, setLocale, t } from "@content/text";
import { finishBattle } from "@engine/battle/simulate";
import { deployView } from "@game/deployView";
import { HEROES_ID } from "@game/heroParty";
import { startHeroBattle } from "@game/heroes";
import { HOME } from "@game/territory";
import type { GameState } from "@game/types";
import { CampaignScreen } from "@ui/campaign/CampaignScreen";
import { useCampaignStore } from "@ui/campaign/campaignStore";
import { DeployScreen } from "@ui/campaign/DeployScreen";
import { HqScreen } from "@ui/campaign/HqScreen";
import { MapScreen } from "@ui/campaign/MapScreen";
import { HERO_CELLS, heroInvading, heroScouted, heroSummer } from "../helpers/heroes";

/** T117·T118: 용사 원정의 소식, 정찰, 배치, 결과 화면. */

const content = loadContent();
const store = () => useCampaignStore.getState();
const cells = Object.keys(HERO_CELLS);
const four = ["heroA1", "heroA2", "heroA3", "heroA4"];

/** 서버 렌더는 스토어의 처음 상태를 읽는다. 지금 상태를 잠깐 얹는다. */
function render(el: ReactNode): string {
  const first = useCampaignStore.getInitialState();
  const saved = { ...first };
  Object.assign(first, store());
  try {
    return renderToStaticMarkup(el);
  } finally {
    Object.assign(first, saved);
  }
}
const html = (el: (props: { game: GameState }) => ReactNode, game: GameState) =>
  render(createElement(el, { game }));
const campaign = () => render(createElement(CampaignScreen, { onTitle: () => undefined }));

function report(game: GameState): string {
  useCampaignStore.setState({ game, screen: "report", selected: HEROES_ID });
  return campaign();
}

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
});
afterEach(() => {
  setLocale("ko");
  useCampaignStore.setState({ game: null, screen: "keep", selected: null, heroesNotice: null });
});

describe("용사 원정의 화면", () => {
  it("소식을 듣기 전에는 본부와 지도에 보이지 않고, 들은 뒤에는 누가 언제 오는지 알린다", () => {
    useCampaignStore.setState({ selected: HOME });
    const hidden = heroSummer("hidden");
    for (const page of [html(HqScreen, hidden), html(MapScreen, hidden)]) {
      expect(page).not.toContain(t("ui.heroes.hqDeclared"));
      expect(page).not.toContain(`⚑ ${t("ui.pill.heroes")}`);
      for (const id of four) expect(page).not.toContain(nameText(id));
    }
    const s = heroSummer("declared");
    expect(html(HqScreen, s)).toContain(t("ui.heroes.hqDeclared"));
    const map = html(MapScreen, s);
    expect(map).toContain(t("ui.heroes.mapTarget"));
    expect(map).toContain(t("ui.heroes.force"));
    for (const id of four) expect(map).toContain(nameText(id));
  });

  it("문턱을 넘었어도 연합군이 생길 수 없으면 본부가 생길 수 있다고 적지 않는다(T119)", () => {
    const { at } = content.campaign.threat.coalition;
    const line = t("ui.hq.threatCoalitionAt", { at });
    const s = heroSummer("hidden");
    delete s.coalition;
    s.lord.threat = 0;
    expect(html(HqScreen, s)).toContain(line);
    // 영지가 없어 노릴 땅이 없다.
    s.lord.threat = 80;
    expect(html(HqScreen, s)).not.toContain(line);
  });

  it("정찰하지 않은 용사의 칸은 리포트, 지도, 배치 화면에 없다", () => {
    const s = heroSummer("declared");
    for (const blind of [s, heroScouted(s, "scout"), heroScouted(s, "force", true)]) {
      useCampaignStore.setState({ selected: HOME });
      const shown = [html(HqScreen, blind), html(MapScreen, blind), report(blind)];
      for (const page of shown) {
        for (const cell of cells) expect(page).not.toContain(cell);
        expect(page).not.toContain("heroA");
      }
      const deploy = html(DeployScreen, heroInvading(blind));
      expect(deploy).toContain(t("ui.heroes.sumFog", { n: blind.heroRaid!.report?.level ?? 0 }));
      expect(deploy).not.toContain(t("ui.heroes.overlap", { n: 1 }));
    }
  });

  it("등급 2의 리포트는 한 사람씩의 능력 구간을, 등급 3은 칸까지 보인다", () => {
    const s = heroSummer("declared");
    expect(report(s)).not.toMatch(/능력 \d+~\d+/);
    expect(report(heroScouted(s, "scout")).match(/능력 \d+~\d+/g)).toHaveLength(4);
    const full = report(heroScouted(s, "force"));
    for (const cell of cells) expect(full).toContain(cell);
    expect(full).not.toContain("heroA");
  });

  it("도착 → 배치 → 전투 → 결과의 창이 이어진다", () => {
    const start = heroScouted(heroSummer("declared"), "force");
    useCampaignStore.setState({ game: start, screen: "hq" });
    store().endSeason();
    expect(store().game!.heroRaid!.phase).toBe("invading");
    store().endSeason();
    expect(store().error).toBe("heroesPending");

    const v = deployView(store().game!, content)!;
    const page = html(DeployScreen, store().game!);
    expect(page).toContain(t("ui.heroes.defense"));
    expect(page).toContain(t("ui.heroes.sumCells", { n: 3 }));
    expect(page).not.toContain("heroA");
    // 기본 배치는 겹치는 칸이 있다. 겹친 만큼 결투 피해 1.5배를 알린다.
    const overlap = Object.keys(v.formation.cells).filter((c) => cells.includes(c)).length;
    expect(overlap).toBeGreaterThan(0);
    expect(page).toContain(t("ui.heroes.overlap", { n: overlap }));
    expect(page).toContain(t("ui.heroes.duel", { n: content.campaign.heroRaid.duelDamage }));
    expect(store().fight(v.formation.cells, v.formation.reserves)).toBe(true);
    expect(store()).toMatchObject({ screen: "battle", backdrop: "defense" });

    store().resolveBattle(finishBattle(startHeroBattle(store().game!, content)));
    expect(store().screen).toBe("keep");
    expect(store().game!.heroRaid).toBeUndefined();
    expect(store().heroesNotice).toMatchObject({ kind: "result", party: "A" });
    store().dismissHeroesNotice();
    expect(store().heroesNotice).toBeNull();
  });

  it("창은 소식과 두 결과를 두 언어로 보인다", () => {
    const s = heroSummer("declared");
    for (const locale of ["ko", "en"] as const) {
      setLocale(locale);
      const shown = (heroesNotice: ReturnType<typeof store>["heroesNotice"]) => {
        useCampaignStore.setState({ game: s, screen: "hq", heroesNotice });
        const page = campaign();
        return page.slice(page.indexOf('role="dialog"'));
      };
      const news = shown({ kind: "declared", party: "A", heroes: four });
      const { reward, easeThreat } = content.campaign.heroRaid;
      for (const text of [
        t("ui.heroes.title"),
        t("hero.party.A"),
        t("ui.heroes.whenText"),
        ...four.map((id) => nameText(id)),
      ]) {
        expect(news).toContain(text);
      }
      const won = shown({
        kind: "result",
        party: "A",
        outcome: "won",
        fallen: ["heroA2"],
        left: ["heroA1"],
      });
      expect(won).toContain(t("ui.heroes.gainText", { n: reward.tribute, t: easeThreat }));
      expect(won).toContain(t("ui.heroes.fallenText"));
      const lost = shown({
        kind: "result",
        party: "A",
        outcome: "lost",
        fallen: [],
        left: four,
        ruined: "wall",
      });
      expect(lost).toContain(t("ui.heroes.ruin.wall"));
      expect(lost).not.toContain(t("ui.heroes.fallenText"));
    }
  });
});
