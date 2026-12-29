import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { nameText, t } from "@content/text";
import { createRng } from "@engine/rng";
import { projectReport } from "@game/intel";
import { adultPrinces, princeGeneral } from "@game/princes";
import { parseSave } from "@game/save";
import type { GameState, IntelLevel } from "@game/types";
import { CourtshipBox, CourtshipPanel } from "@ui/campaign/FamilyPanels";
import { HqScreen } from "@ui/campaign/HqScreen";
import { RosterScreen } from "@ui/campaign/RosterScreen";
import { TerritoryScreen } from "@ui/campaign/TerritoryScreen";

/** 왕자의 화면(T144): 리포트의 교섭, 속국 명부, 장군 명부, 본부의 충성 알림. */

const content = loadContent();
const ARDEN = "arden";

function load(level?: IntelLevel): GameState {
  const r = parseSave(readFileSync("tests/fixtures/saves/v25-princes.json", "utf8"), content);
  if (!r.ok) throw new Error(r.error);
  const s = r.state;
  delete s.heroRaid;
  s.decisionsLeft = 2;
  if (level === undefined) delete s.intel[ARDEN];
  else {
    s.intel[ARDEN] = {
      kingdomId: ARDEN,
      level,
      takenAt: s.clock,
      takenLevel: level,
      detected: false,
      snapshot: projectReport(s.kingdoms[ARDEN]!, level, content, createRng(1)),
    };
  }
  return s;
}

const panel = (game: GameState) =>
  renderToStaticMarkup(createElement(CourtshipPanel, { game, kingdomId: ARDEN }));

describe("왕자의 화면 (T144)", () => {
  const princes = adultPrinces(load(), ARDEN);

  it("정찰하지 않았거나 등급 1이면 왕자가 보이지 않는다", () => {
    expect(princes.length).toBeGreaterThan(0);
    for (const level of [undefined, 0, 1] as const) {
      const h = panel(load(level));
      expect(h).toContain(t("ui.court.unknown"));
      expect(h).not.toContain(t("ui.court.startPrince"));
      for (const p of princes) expect(h).not.toContain(nameText(p.prince.name));
    }
  });

  it("등급 2는 나이와 교섭 단추, 등급 4는 이름과 초상까지", () => {
    const two = panel(load(2));
    expect(two.split(t("ui.court.startPrince")).length - 1).toBe(princes.length);
    expect(two).toContain(t("ui.court.prince", { n: princes[0]!.age }));
    expect(two).not.toContain(nameText(princes[0]!.prince.name));
    expect(two).not.toContain("portrait.prince");
    const four = panel(load(4));
    expect(four).toContain(nameText(princes[0]!.prince.name));
    expect(four).toContain(princes[0]!.prince.portraitId);
  });

  it("왕자 칸이 없는 예전 리포트도 그대로 열린다", () => {
    const s = load(2);
    delete (s.intel[ARDEN]!.snapshot as { adultPrinces?: unknown }).adultPrinces;
    expect(panel(s)).not.toContain(t("ui.court.startPrince"));
  });

  it("속국 명부에서도 교섭을 시작할 수 있다", () => {
    const s = load(2);
    s.territories = {
      [ARDEN]: { kingdomId: ARDEN, status: "vassal", since: s.clock, garrison: [], unrest: 10 },
    };
    const h = renderToStaticMarkup(createElement(TerritoryScreen, { game: s }));
    expect(h).toContain(t("ui.court.startPrince"));
  });

  it("본부의 진행 줄은 구애와 교섭을 나눠 적는다", () => {
    const s = load(2);
    s.courtship = {
      kingdomId: ARDEN,
      royalId: princes[0]!.id,
      progress: 1,
      need: 3,
      gift: 10,
      vassal: false,
      missed: 0,
      target: "prince",
      startedAt: s.clock,
    };
    const h = renderToStaticMarkup(createElement(CourtshipBox, { game: s }));
    expect(h).toContain(t("ui.pill.talks"));
    expect(h).not.toContain(t("ui.pill.court"));
  });

  it("장군 명부는 출신 나라와 충성을, 본부는 위험한 충성을 알린다", () => {
    const s = load(2);
    const g = princeGeneral(princes[0]!, ARDEN, 15, content);
    s.player.generals.push(g);
    const roster = renderToStaticMarkup(createElement(RosterScreen, { game: s }));
    expect(roster).toContain(t("ui.roster.homeland", { kingdom: t(`kingdom.${ARDEN}`) }));
    expect(roster).toContain(t("ui.roster.loyalty", { n: 15 }));
    expect(roster).toContain(t("ui.roster.slacking"));
    const text = t("ui.hq.loyalty.slack", { name: g.name, n: 15 });
    expect(renderToStaticMarkup(createElement(HqScreen, { game: s }))).toContain(text);
    g.loyalty = 60;
    expect(renderToStaticMarkup(createElement(HqScreen, { game: s }))).not.toContain(
      t("ui.pill.loyalty") + "</span>",
    );
  });
});
