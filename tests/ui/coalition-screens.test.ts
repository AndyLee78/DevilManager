import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { setLocale, t } from "@content/text";
import { createRng } from "@engine/rng";
import { finishBattle } from "@engine/battle/simulate";
import { startDefenseBattle } from "@game/coalition";
import { deployView } from "@game/deployView";
import { arriveScouts, sendScout } from "@game/intel";
import { COALITION_ID, coalitionMuster } from "@game/muster";
import type { GameState } from "@game/types";
import { coatOf } from "@render/art/flag";
import { bakeBackdropRaster } from "@render/art/backdrop";
import { snapshotUnits } from "@render/battle/timeline";
import { CampaignScreen } from "@ui/campaign/CampaignScreen";
import { campaignContent, useCampaignStore } from "@ui/campaign/campaignStore";
import { DeployScreen } from "@ui/campaign/DeployScreen";
import { enemyUnits } from "@ui/campaign/deployPanel";
import { HqScreen } from "@ui/campaign/HqScreen";
import { MapScreen } from "@ui/campaign/MapScreen";
import { coatsOf, nationsOf } from "@ui/campaign/nations";
import { declaredGame } from "../helpers/coalition";

/** T115: 연합군의 화면. 선전포고부터 결과까지 스토어로 지나간다. */

const content = loadContent();
const store = () => useCampaignStore.getState();

function html(el: (props: { game: GameState }) => ReactNode, game: GameState): string {
  return render(createElement(el, { game }));
}

/** 서버 렌더는 스토어의 처음 상태를 읽는다. 그릴 동안만 지금 상태로 바꾼다. */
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

/** 부대와 장군의 이름은 선전포고로 알려지지 않는다. */
function secrets(s: GameState): string[] {
  const m = coalitionMuster(s, s.coalition!, content);
  return [
    ...m.units.map((u) => u.name),
    ...s.coalition!.members.flatMap((id) => s.kingdoms[id]!.generals.map((g) => g.name)),
  ];
}

function autumn(s: GameState): GameState {
  s.clock.season = 2;
  return s;
}

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
});
afterEach(() => {
  setLocale("ko");
  useCampaignStore.setState({ game: null, screen: "keep", selected: null, coalitionNotice: null });
});

describe("연합군의 화면", () => {
  it("정찰하지 않으면 본부, 지도, 리포트, 배치 화면 어디에도 부대와 장군의 이름이 없다", () => {
    const s = declaredGame(content);
    const winter = structuredClone(s);
    winter.coalition!.phase = "invading";
    winter.clock.season = 3;
    useCampaignStore.setState({ game: s, screen: "report", selected: COALITION_ID });
    const report = render(createElement(CampaignScreen, { onTitle: () => undefined }));
    expect(report).toContain(t("ui.report.none"));
    useCampaignStore.setState({ selected: "kron" });
    const shown = [html(HqScreen, s), html(MapScreen, s), report, html(DeployScreen, winter)];
    for (const page of shown) {
      expect(page).toContain(t("ui.pill.coalition"));
      for (const name of secrets(s)) expect(page).not.toContain(name);
    }
  });

  it("지도의 노리는 영지에 표시가 있고, 고르면 가맹국과 정찰 단추가 있다", () => {
    const s = declaredGame(content);
    useCampaignStore.setState({ game: s, selected: "kron" });
    const out = html(MapScreen, s);
    expect(out).toContain(t("ui.map.coalitionTarget"));
    expect(out).toContain(t("ui.coalition.force"));
    for (const id of s.coalition!.members) expect(out).toContain(t(`kingdom.${id}`));
  });

  it("선전포고 → 정찰 → 침공 → 배치 → 전투 → 결과가 이어진다", () => {
    const s = autumn(declaredGame(content));
    // 지난 계절에는 연합이 없던 판에서 넘어온 것처럼 창을 띄운다.
    useCampaignStore.setState({ game: s, screen: "hq" });
    expect(store().scout(COALITION_ID, "force")).toBe(true);
    store().endSeason();
    expect(store().game!.coalition!.phase).toBe("invading");
    store().endSeason();
    expect(store().error).toBe("coalitionPending");

    const v = deployView(store().game!, content)!;
    expect(store().fight(v.formation.cells, v.formation.reserves)).toBe(true);
    expect(store()).toMatchObject({
      screen: "battle",
      backdrop: "defense",
      enemyNations: ["bern", "harmat"],
    });
    const session = startDefenseBattle(store().game!, content, { recordEvents: false });
    store().resolveBattle(finishBattle(session));
    expect(store().screen).toBe("keep");
    const notice = store().coalitionNotice!;
    expect(notice).toMatchObject({ kind: "result", target: "kron" });
    expect(notice.members).toEqual(["bern", "harmat"]);
    store().dismissCoalitionNotice();
    expect(store().coalitionNotice).toBeNull();
  });

  it("땅을 잃은 결과의 창은 연합이 흩어진 것을 두 언어로 보인다", () => {
    const s = declaredGame(content);
    delete s.coalition;
    delete s.territories.kron;
    s.occupied = { kron: "harmat" };
    for (const locale of ["ko", "en"] as const) {
      setLocale(locale);
      useCampaignStore.setState({
        game: s,
        screen: "hq",
        coalitionNotice: {
          kind: "result",
          target: "kron",
          outcome: "landLost",
          holder: "harmat",
          members: ["bern", "harmat"],
        },
      });
      const page = render(createElement(CampaignScreen, { onTitle: () => undefined }));
      const dialog = page.slice(page.indexOf('role="dialog"'));
      expect(dialog).toContain(t("ui.coalition.gone"));
      expect(dialog).toContain(t("ui.coalition.goneText"));
      expect(dialog).not.toContain(t("ui.coalition.shaken"));
    }
  });

  it("창은 선전포고의 가맹국, 영지, 때를 두 언어로 보인다", () => {
    const s = declaredGame(content);
    for (const locale of ["ko", "en"] as const) {
      setLocale(locale);
      useCampaignStore.setState({
        game: s,
        screen: "hq",
        coalitionNotice: {
          kind: "declared",
          target: "kron",
          members: ["bern", "harmat"],
          again: false,
        },
      });
      const page = render(createElement(CampaignScreen, { onTitle: () => undefined }));
      const dialog = page.slice(page.indexOf('role="dialog"'));
      for (const text of [
        t("ui.coalition.title"),
        t("kingdom.bern"),
        t("kingdom.harmat"),
        t("kingdom.kron"),
        t("ui.coalition.whenText"),
      ]) {
        expect(dialog).toContain(text);
      }
    }
  });
});

describe("휴대폰 본부", () => {
  /** 켜진 부분에 방어전 단추가 있는가. */
  const firstPart = (s: GameState) => {
    const page = html(HqScreen, s);
    return /class="active" aria-pressed="true">([^<]*)</.exec(page)![1];
  };
  it("먼저 치를 방어전이 있으면 「결정」부터 열린다", () => {
    const s = declaredGame(content);
    expect(firstPart(s)).toBe(t("ui.part.news"));
    s.coalition!.phase = "invading";
    expect(firstPart(s)).toBe(t("ui.part.decide"));
  });
});

describe("소속색", () => {
  it("전투의 부대마다 제 나라의 색을 입고, 배치 화면의 실루엣도 같다", () => {
    const s = declaredGame(content);
    expect(sendScout(s, COALITION_ID, "force", content, createRng(1))).toBeUndefined();
    s.pendingScouts[0]!.detected = false;
    arriveScouts(s, 99, content, createRng(2));
    s.coalition!.phase = "invading";
    const coats = coatsOf(nationsOf(s.coalition!.members));
    const colors = new Map(campaignContent().kingdoms.map((k) => [k.id, k.colors]));

    const units = snapshotUnits(startDefenseBattle(s, content).units);
    const m = coalitionMuster(s, s.coalition!, content);
    const enemies = units.filter((u) => u.side === "b");
    expect(enemies).toHaveLength(11);
    for (const u of enemies) {
      expect(coatOf(u.origin, coats, undefined)).toEqual(colors.get(m.origin.get(u.id)!));
    }
    for (const u of units.filter((x) => x.side === "a")) expect(u.origin).toBeUndefined();

    const silhouettes = enemyUnits(deployView(s, content)!.enemy, coats);
    for (const x of silhouettes) {
      const u = enemies.find((e) => e.cell === x.cell)!;
      expect(x.coat).toEqual(colors.get(u.origin!));
    }
  });

  it("방어전의 배경은 공성을 좌우로 뒤집은 것이다", () => {
    const siege = bakeBackdropRaster("siege");
    const defense = bakeBackdropRaster("defense");
    const px = (r: typeof siege, x: number, y: number) =>
      [...r.data.slice((y * r.width + x) * 4, (y * r.width + x) * 4 + 4)].join();
    for (const [x, y] of [
      [0, 0],
      [600, 150],
      [97, 26],
    ] as const) {
      expect(px(defense, siege.width - 1 - x, y)).toBe(px(siege, x, y));
    }
  });
});
