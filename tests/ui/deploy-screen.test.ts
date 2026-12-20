import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { t } from "@content/text";
import { deployView, type DeployView } from "@game/deployView";
import { setPrologueFormation } from "@game/prologue";
import { newGame } from "@game/newGame";
import { FitPreview } from "@ui/campaign/FormationKeep";
import { useCampaignStore } from "@ui/campaign/campaignStore";
import { DeployScreen } from "@ui/campaign/DeployScreen";
import {
  counterOf,
  DEPLOY_TABS,
  enemySummary,
  fitFormation,
  keepFormation,
  place,
  TACTIC_BEATS,
  type CycleTacticId,
  TACTIC_ORDER,
  usualTacticOf,
  type Cells,
} from "@ui/campaign/deployPanel";
import { TacticPanel } from "@ui/campaign/TacticPanel";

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

describe("전술 탭의 상성 순환", () => {
  it("순환은 기본 전술 셋을 한 번씩 돌고 방벽 > 쐐기 > 날개 > 방벽이다(기획서 13장)", () => {
    expect([...TACTIC_ORDER].sort()).toEqual(["bulwark", "wedge", "wings"]);
    expect(TACTIC_BEATS).toEqual({ bulwark: "wedge", wedge: "wings", wings: "bulwark" });
    for (const tac of TACTIC_ORDER) {
      expect(TACTIC_BEATS[counterOf(tac) as CycleTacticId]).toBe(tac);
    }
  });

  it("적 전술을 모르면 그림과 설명만 있고 표시는 없다", () => {
    const html = renderToStaticMarkup(createElement(TacticPanel, { onApply: () => {} }));
    expect(html).toContain("tactic-cycle");
    for (const tac of Object.keys(content.tactics)) {
      expect(html).toContain(t(`tactic.${tac}`));
      expect(html).toContain(t(`ui.deploy.tacticDesc.${tac}`));
    }
    expect(html).not.toContain("tactic-node enemy");
    expect(html).not.toContain("tactic-node good");
  });

  it("적이 자주 쓰는 전술을 알면 그것과 이기는 전술을 표시한다", () => {
    const html = renderToStaticMarkup(
      createElement(TacticPanel, { usual: "wedge", onApply: () => {} }),
    );
    expect(html).toContain("tactic-node enemy");
    expect(html).toContain("tactic-node good");
    expect(html).toContain("tactic-cycle-arrow hot");
    expect(html).toContain(
      t("ui.deploy.tacticAdvice", { tactic: t("tactic.wedge"), counter: t("tactic.bulwark") }),
    );
  });

  it("사선은 순환 그림 밖이고, 적이 사선을 쓰면 반대쪽 사선을 권한다(Q-037 답 C)", () => {
    expect(counterOf("obliqueLeft")).toBe("obliqueRight");
    expect(counterOf("obliqueRight")).toBe("obliqueLeft");
    const html = renderToStaticMarkup(
      createElement(TacticPanel, { usual: "obliqueLeft", onApply: () => {} }),
    );
    expect(html).toContain(t("ui.deploy.tacticOblique"));
    expect(html).not.toContain("tactic-node enemy");
    expect(html).not.toContain("tactic-cycle-arrow hot");
    expect(html).toContain(
      t("ui.deploy.tacticAdvice", {
        tactic: t("tactic.obliqueLeft"),
        counter: t("tactic.obliqueRight"),
      }),
    );
    expect(html).toContain('<li class="good"><button type="button">' + t("tactic.obliqueRight"));
  });

  it("안개 리포트의 자주 쓰는 전술만 읽는다", () => {
    const view = deployView(newGame(1, content), content)!;
    const fog: DeployView = { ...view, enemy: { kind: "fog", level: 2, usualTactic: "wings" } };
    expect(usualTacticOf(fog)).toBe("wings");
    expect(usualTacticOf({ ...view, enemy: { kind: "fog", level: 1 } })).toBeUndefined();
  });
});

/** T63(개선 기획서 I-03): 편성 보관. */
describe("편성 보관", () => {
  const game = newGame(1, content);
  const view = deployView(game, content)!;
  const draft = { cells: view.formation.cells, reserves: view.formation.reserves };
  const kept = keepFormation(draft, view.pool);

  it("부대가 그대로면 같은 편성이고, 기존 검증을 통과한다", () => {
    const fit = fitFormation(kept, view);
    expect(fit).toEqual({ ...draft, missing: [], benched: [] });
    expect(setPrologueFormation(game, fit.cells, fit.reserves, content).ok).toBe(true);
  });

  it("나올 수 없는 부대의 칸은 비워 두고 알린다. 다른 부대로 채우지 않는다", () => {
    const [cell, gone] = Object.entries(view.formation.cells)[0] as [
      keyof typeof draft.cells,
      string,
    ];
    const fit = fitFormation(kept, { ...view, pool: view.pool.filter((u) => u.id !== gone) });
    expect(fit.cells[cell]).toBeUndefined();
    expect(Object.keys(fit.cells)).toHaveLength(Object.keys(draft.cells).length - 1);
    expect(fit.missing.map((m) => [m.id, m.cell])).toEqual([[gone, cell]]);
    const all = [...Object.values(fit.cells), ...fit.reserves];
    expect(new Set(all).size).toBe(all.length);
    // 빈칸이 있으면 기존 검증이 막는다.
    expect(setPrologueFormation(game, fit.cells, fit.reserves, content).ok).toBe(false);
    const html = renderToStaticMarkup(
      createElement(FitPreview, { fit, fieldSize: view.fieldSize }),
    );
    expect(html).toContain(t("ui.deploy.keep.short", { n: 1 }));
    expect(html).toContain(String(cell));
  });

  it("예비대 상한을 넘으면 대기로 돌리고 알린다", () => {
    const [cell, id] = Object.entries(draft.cells)[0] as [keyof typeof draft.cells, string];
    const cells = { ...draft.cells };
    delete cells[cell];
    const fit = fitFormation(keepFormation({ cells, reserves: [id] }, view.pool), {
      ...view,
      maxReserves: 0,
    });
    expect(fit.reserves).toEqual([]);
    expect(fit.benched.map((b) => b.id)).toEqual([id]);
  });

  it("우리 부대의 칸, 예비대, 이름만 담는다", () => {
    expect(Object.keys(kept).sort()).toEqual(["cells", "names", "reserves"]);
    const ours = new Set(view.pool.map((u) => u.id));
    expect(Object.values(kept.cells).every((id) => ours.has(id))).toBe(true);
    expect(Object.keys(kept.names).every((id) => ours.has(id))).toBe(true);
  });

  it("보관은 게임 상태를 바꾸지 않고, 다른 판을 열면 지운다", () => {
    const store = useCampaignStore.getState();
    store.start(1, "ember");
    const before = useCampaignStore.getState().game;
    store.keepFormation(kept);
    expect(useCampaignStore.getState().game).toBe(before);
    expect(useCampaignStore.getState().keptFormation).toBe(kept);
    store.start(2, "ember");
    expect(useCampaignStore.getState().keptFormation).toBeNull();
  });
});
