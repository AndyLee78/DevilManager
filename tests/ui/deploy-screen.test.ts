import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { t } from "@content/text";
import { deployView, type DeployView } from "@game/deployView";
import { newGame } from "@game/newGame";
import { DeployScreen } from "@ui/campaign/DeployScreen";
import { DEPLOY_TABS, enemySummary, place, type Cells } from "@ui/campaign/deployPanel";

/** 배치 화면 개편: 전장 + 아래 띠, 정보는 탭을 누를 때만 겹쳐 연다. */

const content = loadContent();

describe("배치 화면 배치", () => {
  it("처음에는 아래 띠만 있고 탭 서랍(부대 목록·적 정보)은 닫혀 있다", () => {
    const html = renderToStaticMarkup(createElement(DeployScreen, { game: newGame(1, content) }));
    expect(html).toContain("deploy-bar");
    expect(html).toContain(t("ui.deploy.fight"));
    for (const id of DEPLOY_TABS) expect(html).toContain(t(`ui.deploy.tab.${id}`));
    expect(html).not.toContain("deploy-drawer");
    expect(html).not.toContain("deploy-unit-name");
    // 탈환전은 돌아갈 곳이 없다.
    expect(html).not.toContain(t("ui.deploy.back"));
  });

  it("아래 띠에 출전 수와 적 요약 한 줄이 보인다", () => {
    const game = newGame(1, content);
    const view = deployView(game, content)!;
    const html = renderToStaticMarkup(createElement(DeployScreen, { game }));
    const fielded = Object.keys(view.formation.cells).length;
    expect(html).toContain(
      t("ui.deploy.count", {
        n: fielded,
        max: view.fieldSize,
        r: view.formation.reserves.length,
        rmax: view.maxReserves,
      }),
    );
    expect(html).toContain(enemySummary(view));
  });
});

describe("적 요약 한 줄", () => {
  const base = (): DeployView => deployView(newGame(1, content), content)!;

  it("탈환전은 우두머리 칸과 정보 등급을 적는다", () => {
    const v = base();
    const s = enemySummary(v);
    expect(s).toContain(
      t("ui.deploy.sum.prologue", { cell: content.campaign.prologue.army.bossCell }),
    );
    expect(s).toContain(String(v.enemy.level));
  });

  it("던전은 정찰할 수 없다고만 적는다", () => {
    const v: DeployView = { ...base(), targetKind: "dungeon" };
    expect(enemySummary(v)).toBe(t("ui.deploy.sum.dungeon"));
  });

  it("실루엣은 등급과 적 예비대 수, 옛 배치면 그 표시까지", () => {
    const v: DeployView = {
      ...base(),
      targetKind: "kingdom",
      enemy: { kind: "silhouette", level: 3, cells: {}, reserveCount: 2, stale: true },
    };
    const s = enemySummary(v);
    expect(s).toContain(t("ui.deploy.sum.silhouette", { n: 3, r: 2 }));
    expect(s).toContain(t("ui.deploy.sum.stale"));
  });
});

describe("칸에 두기 (place)", () => {
  it("다른 칸의 부대와 자리를 바꾼다", () => {
    const cells: Cells = { F1: "a", F2: "b" };
    const r = place(cells, [], "a", "F2");
    expect(r.cells).toEqual({ F1: "b", F2: "a" });
  });

  it("예비대에서 온 부대는 쫓겨난 부대를 예비대 같은 자리로 보낸다", () => {
    const r = place({ F1: "a" }, ["x", "r", "y"], "r", "F1");
    expect(r.cells).toEqual({ F1: "r" });
    expect(r.reserves).toEqual(["x", "a", "y"]);
  });

  it("빠진 부대를 빈칸에 두면 그대로 들어간다", () => {
    const r = place({ F1: "a" }, [], "z", "F2");
    expect(r.cells).toEqual({ F1: "a", F2: "z" });
    expect(r.reserves).toEqual([]);
  });
});
