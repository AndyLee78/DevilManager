import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { IDBFactory } from "fake-indexeddb";
import { beforeEach, describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { t } from "@content/text";
import { declareExpedition } from "@game/expedition";
import { markGuideSeen, nextGuide, type GuideId } from "@game/guide";
import { atRank } from "@game/levels";
import { listingPrice } from "@game/market";
import { newGame } from "@game/newGame";
import type { Result } from "@game/result";
import type { GameState, GeneralState } from "@game/types";
import { useCampaignStore } from "@ui/campaign/campaignStore";
import { CouncilScreen } from "@ui/campaign/CouncilScreen";
import { HqScreen } from "@ui/campaign/HqScreen";
import { declareBlock } from "@ui/campaign/declareBlock";
import { MapScreen } from "@ui/campaign/MapScreen";
import { MarketScreen } from "@ui/campaign/MarketScreen";
import { StaffScreen } from "@ui/campaign/StaffScreen";

/** 5단계 T59: 시장·참모·평의회 화면, 지도 전선, 본부 세율, 새 안내. */

const content = loadContent();

function must(r: Result<GameState>): GameState {
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

function html(el: (props: { game: GameState }) => ReactNode, game: GameState): string {
  return renderToStaticMarkup(createElement(el, { game }));
}

/** 탈환을 마친 흉마귀 판(시장이 열린다). */
function fiendGame(): GameState {
  const s = atRank(newGame(3, content), "fiend", content);
  delete s.prologue;
  s.tribute = 100000;
  return s;
}

function withRetired(s: GameState, id = "p-old"): GameState {
  const g: GeneralState = { ...structuredClone(s.player.generals[0]!), id, retired: true };
  g.name = "노장군";
  g.lead = 80;
  s.player.generals.push(g);
  return s;
}

const store = () => useCampaignStore.getState();

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
});

describe("시장 화면 (작업 지시서 T59)", () => {
  it("매물마다 이름, 가격과 그 까닭(가치·수요·위협도), 사기 버튼. 내 부대 팔기와 용병 계약", () => {
    const s = fiendGame();
    expect(s.market.listings.length).toBeGreaterThan(0);
    const out = html(MarketScreen, s);
    for (const l of s.market.listings) expect(out).toContain(l.unit.name);
    const l = s.market.listings.find((x) => x.contract === undefined)!;
    const p = listingPrice(s, l, content);
    expect(out).toContain(String(Math.round(p.value * 10) / 10));
    expect(out).toContain(t("ui.market.buy"));
    expect(out).toContain(t("ui.market.sell"));
    expect(out).toContain(t("ui.market.contracts"));
    expect(out).toContain(s.player.units[0]!.name);
  });

  it("흉마귀 전에는 닫혀 있다", () => {
    const s = newGame(3, content);
    delete s.prologue;
    expect(html(MarketScreen, s)).toContain(t("error.rankNoMarket"));
  });

  it("사기와 팔기: 스토어 명령이 부대와 공물을 바꾸고, 거부는 사유를 남긴다", () => {
    const s = fiendGame();
    store().replaceGame(s);
    const l = s.market.listings.find((x) => x.contract === undefined)!;
    expect(store().buyUnit(l.id)).toBe(true);
    const g = store().game!;
    expect(g.player.units).toHaveLength(s.player.units.length + 1);
    expect(g.tribute).toBeLessThan(s.tribute);
    expect(g.market.listings.some((x) => x.id === l.id)).toBe(false);
    expect(store().buyUnit(l.id)).toBe(false);
    expect(store().error).toBe("unknownListing");
    const sold = g.player.units.at(-1)!;
    expect(store().sellUnit(sold.id)).toBe(true);
    expect(store().game!.player.units.some((u) => u.id === sold.id)).toBe(false);
  });
});

describe("참모 화면 (작업 지시서 T59)", () => {
  it("자리 넷, 빈 자리 효율 70%, 앉힐 수 있는 은퇴 장군, 위임 체크", () => {
    const s = withRetired(fiendGame());
    const out = html(StaffScreen, s);
    for (const r of ["drill", "steward", "spy", "governor"])
      expect(out).toContain(t(`staff.role.${r}`));
    expect(out).toContain(t("ui.staff.efficiency", { n: 70 }));
    expect(out).toContain("노장군");
    expect(out).toContain(t("ui.staff.delegate"));
  });

  it("앉히고 위임을 켜면 효율이 바뀌어 보인다", () => {
    store().replaceGame(withRetired(fiendGame()));
    expect(store().appointStaff("drill", "p-old")).toBe(true);
    expect(store().setDelegate("drill", true)).toBe(true);
    const g = store().game!;
    expect(g.staff.seats.drill).toBe("p-old");
    expect(g.staff.delegate.drill).toBe(true);
    expect(html(StaffScreen, g)).toContain(t("ui.staff.efficiency", { n: 110 }));
    // 현역 장군은 앉히지 못한다.
    expect(store().appointStaff("spy", g.player.generals[0]!.id)).toBe(false);
    expect(store().error).toBe("staffNotRetired");
  });

  it("예외 보고는 본부에도 묶여 보인다", () => {
    const s = fiendGame();
    s.staff.report = [
      { role: "governor", kind: "unrest", params: { kingdom: "bern", unrest: 72 } },
    ];
    const out = html(HqScreen, s);
    expect(out).toContain(t("ui.staff.report"));
    expect(out).toContain(t("staff.report.unrest", { kingdom: t("kingdom.bern"), unrest: 72 }));
  });
});

describe("평의회 화면 (작업 지시서 T59)", () => {
  it("신임, 이번 계절 과제, 연간 과제 셋과 고르기, 특전", () => {
    const s = fiendGame();
    s.council.perks = ["blueprint"];
    const out = html(CouncilScreen, s);
    expect(out).toContain(t("ui.council.trust"));
    expect(out).toContain(`${s.council.trust} / 100`);
    expect(s.council.season).not.toBeNull();
    expect(out).toContain(t("ui.council.season"));
    expect(out.split(t("ui.council.choose")).length - 1).toBe(3);
    expect(out).toContain(t("council.perk.blueprint"));
    expect(out).not.toContain(t("ui.council.perksBlocked"));
  });

  it("신임 30 아래면 감찰관과 막힌 특전을 알린다", () => {
    const s = fiendGame();
    s.council.trust = 29;
    s.council.perks = ["rareListing"];
    const out = html(CouncilScreen, s);
    expect(out).toContain(t("ui.council.perksBlocked"));
    expect(out).toContain("감찰관이 와 있다");
  });

  it("연간 과제를 고르면 맡음으로 바뀌고, 더 고르지 못한다", () => {
    const s = fiendGame();
    store().replaceGame(s);
    const [a, b] = s.council.offer;
    expect(store().chooseAnnual(a!)).toBe(true);
    const out = html(CouncilScreen, store().game!);
    expect(out).toContain(t("ui.council.chosen"));
    expect(out).toContain(t("ui.council.picks", { n: 1, max: 1 }));
    expect(store().chooseAnnual(b!)).toBe(false);
    expect(store().error).toBe("councilChoiceDone");
  });
});

describe("지도와 본부 (작업 지시서 T59)", () => {
  it("12국을 그리고, 원정이 나간 곳에 전선 표시와 전선 수를 보인다", () => {
    let s = atRank(newGame(3, content), "demon", content);
    delete s.prologue;
    const cells = Object.values(s.player.formation.cells) as string[];
    s = must(
      declareExpedition(
        s,
        { kind: "kingdom", id: "edel" },
        cells,
        s.player.formation.reserves,
        content,
      ),
    );
    const out = html(MapScreen, s);
    expect(content.kingdoms).toHaveLength(12);
    for (const k of content.kingdoms) expect(out).toContain(t(`kingdom.${k.id}`));
    expect(out.split("map-node-front").length - 1).toBe(1);
    expect(out).toContain(t("ui.hq.fronts", { n: 1, max: 1 }));
  });

  it("원정 선포가 막히면 까닭을 고른다: 같은 대상, 전선 다 참, 남은 부대 부족(5단계 판정에서 찾음)", () => {
    const declared = (rank: "demon" | "archdemon") => {
      const s = atRank(newGame(3, content), rank, content);
      delete s.prologue;
      return must(
        declareExpedition(
          s,
          { kind: "kingdom", id: "edel" },
          Object.values(s.player.formation.cells) as string[],
          s.player.formation.reserves,
          content,
        ),
      );
    };
    const fresh = atRank(newGame(3, content), "archdemon", content);
    delete fresh.prologue;
    expect(declareBlock(fresh, "bern", content)).toBeUndefined();
    expect(declareBlock(declared("demon"), "bern", content)).toBe("error.expeditionBusy");
    const arch = declared("archdemon");
    expect(declareBlock(arch, "edel", content)).toBe("error.sameKingdomTwice");
    // 상급 악마는 전선이 둘이지만, 시작 부대는 첫 원정에 다 나가 둘째를 낼 부대가 없다.
    expect(arch.player.units.length).toBeLessThan(2 * 11);
    expect(declareBlock(arch, "bern", content)).toBe("ui.map.noSortie");
  });

  it("본부: 속국 세율과 전선 수", () => {
    const s = fiendGame();
    s.territories.bern = {
      kingdomId: "bern",
      status: "vassal",
      since: { ...s.clock },
      garrison: [],
      unrest: 10,
      tax: 0.5,
    };
    expect(html(HqScreen, s)).toContain(t("ui.hq.tax", { n: 50 }));
  });
});

describe("5단계 안내 (작업 지시서 T59)", () => {
  /** 다른 안내를 모두 본 판. */
  function only(s: GameState, keep: GuideId): GameState {
    let g = s;
    for (const id of [
      "hqFirst",
      "rankUp",
      "kingdomWar",
      "trainingPolicy",
      "demonUp",
      "rankGoal",
      "marketFirst",
      "councilFirst",
      "staffFirst",
      "secondFront",
    ] as GuideId[]) {
      if (id !== keep) g = markGuideSeen(g, id);
    }
    return g;
  }

  it("marketFirst는 흉마귀, staffFirst는 첫 은퇴 장군, secondFront는 상급 악마, councilFirst는 평의회 화면", () => {
    const ember = newGame(3, content);
    delete ember.prologue;
    expect(nextGuide(only(ember, "marketFirst"), "other", content)).not.toBe("marketFirst");
    expect(nextGuide(only(fiendGame(), "marketFirst"), "other", content)).toBe("marketFirst");
    expect(nextGuide(only(fiendGame(), "staffFirst"), "other", content)).not.toBe("staffFirst");
    expect(nextGuide(only(withRetired(fiendGame()), "staffFirst"), "other", content)).toBe(
      "staffFirst",
    );
    const arch = atRank(newGame(3, content), "archdemon", content);
    delete arch.prologue;
    expect(nextGuide(only(fiendGame(), "secondFront"), "other", content)).not.toBe("secondFront");
    expect(nextGuide(only(arch, "secondFront"), "other", content)).toBe("secondFront");
    expect(nextGuide(only(fiendGame(), "councilFirst"), "council", content)).toBe("councilFirst");
    // 탈환 전에는 평의회 안내를 띄우지 않는다.
    expect(nextGuide(only(newGame(3, content), "councilFirst"), "council", content)).not.toBe(
      "councilFirst",
    );
  });
});
