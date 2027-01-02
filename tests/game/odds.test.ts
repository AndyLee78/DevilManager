import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { LOCALES, setLocale, t } from "@content/text";
import { createRng } from "@engine/rng";
import { chronicle } from "@game/chronicle";
import { currentGoal } from "@game/guide";
import { openReport } from "@game/intel";
import { atRank } from "@game/levels";
import { newGame } from "@game/newGame";
import { expeditionOdds } from "@game/odds";
import type { GameState, IntelLevel } from "@game/types";
import { goalJump } from "@ui/campaign/goalJump";
import { OddsLines } from "@ui/campaign/OddsLine";

/** T172: 떠나기 전에 보이는 승산. 리포트로 아는 것만 쓴다. */

const content = loadContent();
const edel = { kind: "kingdom", id: "edel" } as const;
const plain = (html: string) => html.replace(/<[^>]+>/g, "");

function fiend(): GameState {
  return atRank(newGame(1, content), "fiend", content);
}
function ids(s: GameState): string[] {
  return Object.values(s.player.formation.cells) as string[];
}
/** 전력 눈금이 gauge인 리포트를 둔다. */
function seen(s: GameState, id: string, level: IntelLevel, gauge: number): GameState {
  openReport(s, id, level, content, createRng(1));
  s.intel[id]!.snapshot.powerGauge = gauge;
  return s;
}
const odds = (s: GameState) => expeditionOdds(s, edel, ids(s), content);
const ours = () => odds(fiend()).ours;

describe("승산", () => {
  it("정찰하지 않았으면 모른다", () => {
    const s = fiend();
    delete s.intel.edel;
    expect(odds(s)).toEqual({ mark: "unknown", ours: ours() });
  });

  it("전력의 차이로 우세, 팽팽, 열세를 가른다", () => {
    const at = (gauge: number) => odds(seen(fiend(), "edel", 2, gauge)).mark;
    const mine = ours();
    expect(at(Math.floor(mine) - 1)).toBe("good");
    expect(at(Math.round(mine))).toBe("even");
    expect(at(Math.ceil(mine) + 1)).toBe("bad");
  });

  it("눈금이 세지 않은 우리 장군을 알려 준다(T184)", () => {
    const s = seen(fiend(), "edel", 2, 3);
    for (const u of s.player.units) delete u.generalId;
    expect(odds(s).generals).toBeUndefined();
    const plainOurs = odds(s).ours;
    const id = ids(s)[0]!;
    s.player.units.find((u) => u.id === id)!.generalId = s.player.generals[0]!.id;
    expect(odds(s)).toMatchObject({ generals: 1, ours: plainOurs });
    const page = plain(renderToStaticMarkup(createElement(OddsLines, { odds: odds(s) })));
    expect(page).toContain(t("ui.odds.generals", { n: 1 }));
  });

  it("왕국의 실제 편성을 읽지 않는다", () => {
    const s = seen(fiend(), "edel", 2, 2);
    const before = odds(s);
    s.kingdoms.edel!.units = [];
    expect(odds(s)).toEqual(before);
  });

  it("등급 0은 오차까지 보고, 갈리면 모른다고 한다", () => {
    const at = (gauge: number) => odds(seen(fiend(), "edel", 0, gauge));
    expect(at(Math.round(ours()))).toMatchObject({ mark: "unknown", noisy: true });
    expect(at(Math.ceil(ours()) + 3).mark).toBe("bad");
  });

  it("눈금의 끝(10)에는 우세라고 하지 않는다", () => {
    const s = seen(fiend(), "edel", 2, 10);
    for (const u of s.player.units) {
      u.cohesion = 100;
      for (const k of Object.keys(u.stats) as (keyof typeof u.stats)[]) u.stats[k] = 200;
    }
    expect(odds(s).ours).toBeGreaterThan(11);
    expect(odds(s).mark).toBe("even");
  });

  it("던전은 정찰하지 않아도 겉으로 보이는 세기를 안다", () => {
    const s = fiend();
    const at = (id: string) => expeditionOdds(s, { kind: "dungeon", id }, ids(s), content).theirs!;
    expect(at("ruinedWatch")).toBeLessThan(at("kronCanal"));
  });
});

describe("흉마귀의 목표 줄", () => {
  const jump = (s: GameState) => goalJump(s, currentGoal(s, content), content);
  it("칠 만한 왕국이 없으면 변방 던전으로, 있으면 그 왕국으로 간다", () => {
    const s = fiend();
    s.intel = {};
    expect(jump(s)).toMatchObject({ screen: "map", select: "ruinedWatch" });
    seen(s, "edel", 2, 1);
    expect(jump(s)).toEqual({ screen: "map", select: "edel" });
  });
  it("왕국을 이긴 뒤에는 닫힌 던전으로 보내지 않는다", () => {
    const s = fiend();
    chronicle(s, "fieldWon", { place: "edel" });
    expect(jump(s)).toEqual({ screen: "map" });
  });
});

describe("승산의 말", () => {
  beforeEach(() => {
    setLocale("ko");
  });
  afterEach(() => {
    setLocale("ko");
  });
  it("열세이고 변방 던전이 열려 있을 때만 그리로 가도 된다고 한다", () => {
    const html = (mark: "bad" | "even", frontier: boolean) =>
      plain(
        renderToStaticMarkup(
          createElement(OddsLines, { odds: { mark, ours: 3.7, theirs: 5 }, frontier }),
        ),
      );
    for (const l of LOCALES) {
      setLocale(l);
      expect(html("bad", true)).toContain(t("ui.odds.bad"));
      expect(html("bad", true)).toContain(t("ui.odds.gauge", { ours: "3.7", theirs: 5 }));
      expect(html("bad", true)).toContain(t("ui.odds.frontier"));
      expect(html("bad", false)).not.toContain(t("ui.odds.frontier"));
      expect(html("even", true)).not.toContain(t("ui.odds.frontier"));
    }
  });
});
