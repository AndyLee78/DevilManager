import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { t } from "@content/text";
import { troopRow } from "@game/generals";
import { keepAlerts } from "@game/keepAlerts";
import { newGame } from "@game/newGame";
import type { GameState } from "@game/types";
import { unitNeeds } from "@game/unitNeeds";
import { BarracksScreen } from "@ui/campaign/BarracksScreen";
import { HqScreen } from "@ui/campaign/HqScreen";

/** T65(개선 기획서 I-05): 목록은 손볼 부대를 찾는 데 쓰고, 세부 수치는 상세 창에 남는다. */

const content = loadContent();

function game(): GameState {
  const s = newGame(1, content);
  delete s.prologue;
  return s;
}

const html = (s: GameState) => renderToStaticMarkup(createElement(BarracksScreen, { game: s }));
const listOf = (page: string) =>
  page.slice(page.indexOf("barracks-list"), page.indexOf("barracks-detail"));

describe("손볼 부대", () => {
  it("장군이 없는 출전 부대는 맡길 장군이 있을 때만 표시한다", () => {
    const s = game();
    const id = Object.values(s.player.formation.cells)[0]!;
    for (const u of s.player.units) delete u.generalId;
    expect(unitNeeds(s, content).noGeneral.has(id)).toBe(true);
    expect(listOf(html(s))).toContain(t("ui.barracks.need.noGeneral"));
    s.player.generals = [];
    expect(unitNeeds(s, content).noGeneral.size).toBe(0);
    expect(listOf(html(s))).not.toContain(t("ui.barracks.need.noGeneral"));
  });

  it("쉬는 장군과 열이 맞는 부대만 표시하고, 열마다 맡길 수 있는 만큼 센다(T185)", () => {
    const s = game();
    for (const u of s.player.units) delete u.generalId;
    const sortie = new Set(Object.values(s.player.formation.cells));
    const bare = (row: string) =>
      s.player.units.filter((u) => sortie.has(u.id) && troopRow(u, content) === row);
    const alert = () => keepAlerts(s, content).find((a) => a.reason === "noGeneral")?.count ?? 0;
    const [a, b] = s.player.generals;
    s.player.generals = [a!, b!];
    a!.naturalRow = "B";
    b!.naturalRow = "B";
    expect([...unitNeeds(s, content).noGeneral].sort()).toEqual(
      bare("B")
        .map((u) => u.id)
        .sort(),
    );
    // 후열 장군이 둘이어도 빈 후열 부대가 하나면 하나만 센다.
    for (const u of bare("B").slice(1)) u.troop = "shield";
    expect(bare("B")).toHaveLength(1);
    expect(alert()).toBe(1);
    // 맞는 부대가 없으면 쉬는 장군이 있어도 알리지 않는다.
    for (const u of bare("B")) u.troop = "shield";
    expect(unitNeeds(s, content).noGeneral.size).toBe(0);
    expect(alert()).toBe(0);
    expect(listOf(html(s))).not.toContain(t("ui.barracks.need.noGeneral"));
  });

  it("훈련 자리가 남았을 때만 훈련 없음을 표시한다", () => {
    const s = game();
    for (const u of s.player.units) u.drill = null;
    expect(unitNeeds(s, content).idleDrill.size).toBe(s.player.units.length);
    expect(listOf(html(s))).toContain(t("ui.barracks.need.idleDrill"));
    for (const u of s.player.units) u.drill = "front";
    expect(unitNeeds(s, content).idleDrill.size).toBe(0);
    expect(listOf(html(s))).not.toContain(t("ui.barracks.need.idleDrill"));
  });

  it("거점 알림과 같은 조건을 쓴다", () => {
    const s = game();
    const needs = unitNeeds(s, content);
    const count = (reason: string) =>
      keepAlerts(s, content).find((a) => a.reason === reason)?.count ?? 0;
    expect(count("noGeneral")).toBe(Math.min(needs.noGeneral.size, needs.freeGenerals));
    expect(count("idleDrill")).toBe(Math.min(needs.idleDrill.size, needs.freeDrills));
  });
});

describe("장군과 부대의 열 (T184)", () => {
  it("고르는 줄마다 장군의 열이 부대와 맞는지 말한다", () => {
    const s = game();
    const unit = s.player.units[0]!;
    const [fits, differs] = s.player.generals;
    const own = troopRow(unit, content);
    fits!.naturalRow = own;
    differs!.naturalRow = own === "B" ? "F" : "B";
    const page = html(s);
    const row = (r: string) => ({ row: t(`row.${r}`) });
    expect(page).toContain(t("ui.barracks.generalRow", row(own)));
    expect(page).toContain(t("ui.barracks.rowFits", row(own)));
    expect(page).toContain(t("ui.barracks.rowDiffers", row(differs!.naturalRow)));
  });
});

describe("세부 수치와 조작", () => {
  it("능력, 한계, 8능력, 훈련, 장군, 창설, 시설이 모두 남아 있다", () => {
    const s = game();
    const page = html(s);
    const u = s.player.units[0]!;
    expect(page).toContain(
      t("ui.barracks.found", {
        found: Math.round(u.foundStat),
        cap: Math.round(u.foundStat + content.campaign.growth.capOverFound),
      }),
    );
    for (const k of ["hp", "def", "thr", "atk", "crit", "mind", "spd", "sup"]) {
      expect(page).toContain(t(`stat.${k}`));
    }
    for (const k of ["drill", "general", "sortie", "foundTitle", "facilities"]) {
      expect(page).toContain(t(`ui.barracks.${k}`));
    }
  });

  it("본부 정산은 합계가 먼저 보이고 내역은 접혀 있다", () => {
    const page = renderToStaticMarkup(createElement(HqScreen, { game: game() }));
    expect(page).toContain("hq-ledger-total");
    expect(page).toContain(t("ui.hq.ledgerLines"));
    expect(page).toContain(t("ledger.income.home"));
    expect(page).not.toContain("<details open");
  });
});
