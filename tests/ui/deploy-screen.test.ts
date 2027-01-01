import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { t } from "@content/text";
import { deployView, type DeployView } from "@game/deployView";
import { setPrologueFormation } from "@game/prologue";
import { TACTIC_IDS } from "@game/formation";
import { newGame } from "@game/newGame";
import { FitPreview } from "@ui/campaign/FormationKeep";
import { RecommendNote } from "@ui/campaign/RecommendNote";
import type { Recommendation } from "@game/recommendFormation";
import { useCampaignStore } from "@ui/campaign/campaignStore";
import { DeployScreen } from "@ui/campaign/DeployScreen";
import {
  DEPLOY_TABS,
  enemySummary,
  fitFormation,
  keepFormation,
  knownBossCell,
  place,
  recommendText,
  sameShape,
  TACTIC_ORDER,
  type Cells,
} from "@ui/campaign/deployPanel";
import { countersAt, type TacticAdvice } from "@game/tacticAdvice";
import { PlanStep, TacticPanel, type TacticOption } from "@ui/campaign/TacticPanel";

/** 배치 화면 개편: 전장 + 아래 띠, 정보는 탭을 누를 때만 겹쳐 연다. */

const content = loadContent();

/** 말마다 풀이 단추(T159)가 끼므로 보이는 글만 견준다. */
const plain = (html: string) => html.replace(/<[^>]+>/g, "");

describe("배치 화면 배치", () => {
  it("처음에는 아래 띠만 있고 탭 서랍(부대 목록·적 정보)은 닫혀 있다", () => {
    const html = renderToStaticMarkup(createElement(DeployScreen, { game: newGame(1, content) }));
    expect(html).toContain("deploy-bar");
    expect(html).toContain(t("ui.deploy.fight"));
    for (const id of DEPLOY_TABS) {
      // 권능 탭은 첫 권능이 열린 뒤에만 있다(T122).
      expect(html.includes(t(`ui.deploy.tab.${id}`))).toBe(id !== "power");
    }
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
    expect(plain(html)).toContain(enemySummary(view));
  });
});

describe("적 요약 한 줄", () => {
  const base = (): DeployView => deployView(newGame(1, content), content)!;

  it("탈환전은 우두머리 칸과 정보 등급을 적는다", () => {
    const v = base();
    const s = enemySummary(v);
    expect(s).toContain(t("ui.deploy.sum.prologue"));
    expect(s).toContain(String(v.enemy.level));
  });

  it("전장의 왕관은 탈환전에서만 우두머리 칸을 알린다(T102)", () => {
    expect(knownBossCell(base())).toBe(content.campaign.prologue.army.bossCell);
    for (const targetKind of ["dungeon", "kingdom", "rebellion", "vanguard"] as const) {
      expect(knownBossCell({ ...base(), targetKind }), targetKind).toBeUndefined();
    }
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

describe("작전 고르기와 전술 탭", () => {
  const advice = (cohesion: number, enemy?: TacticAdvice["enemy"]): TacticAdvice => {
    const counters = countersAt(cohesion, content);
    const good = enemy === undefined ? undefined : counters[enemy.tactic];
    return {
      ours: cohesion,
      counters,
      ...(enemy === undefined ? {} : { enemy, theirs: cohesion }),
      picks: good === undefined ? [] : [good],
      out: {},
      ...(good === undefined ? {} : { good }),
    };
  };
  const options: TacticOption[] = TACTIC_IDS.map((tactic) => ({
    tactic,
    cells: Object.fromEntries(content.tactics[tactic].map((s, i) => [s.cell, `u${i}`])),
    current: tactic === "wedge",
  }));
  const panel = (a: TacticAdvice) =>
    renderToStaticMarkup(
      createElement(TacticPanel, { advice: a, options, onApply: () => undefined }),
    );
  const arrows = (html: string) => html.split("<line").length - 1;

  it("배치 화면은 작전 고르기로 열린다. 탈환전은 바로 배치한다", () => {
    const base = newGame(1, content);
    const after = { ...base };
    delete after.prologue;
    const vanguard = renderToStaticMarkup(
      createElement(DeployScreen, {
        game: { ...after, vanguard: { attempts: 0 } } as unknown as typeof base,
      }),
    );
    expect(vanguard).toContain(t("ui.deploy.planSkip"));
    for (const id of TACTIC_IDS) expect(vanguard).toContain(t(`ui.deploy.tacticDesc.${id}`));
    expect(renderToStaticMarkup(createElement(DeployScreen, { game: base }))).not.toContain(
      t("ui.deploy.planSkip"),
    );
  });

  it("작전 고르기는 다섯 전술과 지금 편성 표시, 건너뛰기를 보인다", () => {
    const html = renderToStaticMarkup(
      createElement(PlanStep, {
        advice: advice(50),
        hint: { kind: "unknown" },
        options,
        onApply: () => undefined,
        onSkip: () => undefined,
      }),
    );
    expect(html).toContain(t("ui.deploy.planSkip"));
    expect(html.split(`${t("ui.deploy.tacticNow")}</span>`).length - 1).toBe(1);
    expect(html.split("mini-board").length - 1).toBe(TACTIC_IDS.length);
    // 적을 모르면 상성의 근거 대신 무엇을 하면 되는지 적는다(T160).
    expect(plain(html)).not.toContain(t("ui.deploy.tacticBasisOurs", { ours: 50 }));
    expect(html).toContain(t("ui.deploy.plan.unknown"));
    expect(html).not.toContain(t("ui.duel.count", { n: 0 }));
  });

  it("적 전술을 모르면 상성과 설명만 있고 표시는 없다", () => {
    const html = panel(advice(50));
    expect(arrows(html)).toBe(TACTIC_ORDER.length);
    for (const tac of TACTIC_IDS) expect(html).toContain(t(`ui.deploy.tacticDesc.${tac}`));
    expect(html).not.toContain("tactic-node enemy");
    expect(html).not.toContain("tactic-node good");
  });

  it("적의 전술을 알면 그것과 이기는 전술을 표시한다", () => {
    const html = panel(advice(50, { tactic: "wedge", seen: false }));
    expect(html).toContain("tactic-node enemy");
    expect(html).toContain("tactic-node good");
    expect(html).toContain("tactic-cycle-arrow hot");
    expect(html).toContain(t("ui.deploy.usualCounter", { counter: t("tactic.bulwark") }));
    expect(html).toContain(t("ui.deploy.tacticObliqueToo"));
  });

  it("이 연대에서 뚜렷한 상대가 없으면 없다고 하고 화살표도 없다(T92)", () => {
    const html = panel({
      ...advice(25, { tactic: "wedge", seen: true }),
      good: "obliqueLeft",
      picks: ["obliqueLeft", "obliqueRight"],
    });
    expect(html).toContain(t("ui.deploy.tacticSeen", { tactic: t("tactic.wedge") }));
    expect(html).toContain(t("ui.deploy.tacticNoCounter"));
    expect(html.match(/<li class="good"/g)).toHaveLength(2);
    expect(html).not.toContain("tactic-node good");
    expect(arrows(html)).toBe(1);
  });

  it("사선은 그림 밖이고, 적이 사선을 쓰면 반대쪽 사선을 권한다(Q-037 답 C)", () => {
    const html = panel(advice(50, { tactic: "obliqueLeft", seen: false }));
    // 전술의 긴 설명은 「?」로 접는다(T98).
    expect(html).toContain("help-btn");
    expect(html).not.toContain(t("ui.deploy.tacticOblique"));
    expect(html).not.toContain("tactic-node enemy");
    expect(html).not.toContain("tactic-cycle-arrow hot");
    expect(html).toContain(t("ui.deploy.usualCounter", { counter: t("tactic.obliqueRight") }));
    expect(html).not.toContain(t("ui.deploy.tacticObliqueToo"));
  });

  it("칸 모양이 같은지는 부대와 상관없이 본다", () => {
    expect(sameShape({ F1: "a", B2: "b" }, { B2: "x", F1: "y" })).toBe(true);
    expect(sameShape({ F1: "a" }, { F1: "a", B2: "b" })).toBe(false);
    expect(sameShape({ F1: "a" }, { F2: "a" })).toBe(false);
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

describe("추천 배치 단추와 이유 줄", () => {
  const duel = (cell: "F2" | "F3" | "M4", mark: "good" | "bad" | "unknown") => ({
    cell,
    mark,
    ourUnitId: "u",
    enemyTroop: "shield" as const,
    enemyHasGeneral: false,
  });
  const rec: Recommendation = {
    formation: { cells: {}, reserves: [] },
    basis: "cells",
    before: [duel("F2", "bad"), duel("F3", "bad")],
    after: [duel("F2", "good"), duel("F3", "bad")],
    moved: 3,
  };

  it("단추는 늘 아래 띠에 있고, 누르기 전에는 이유 줄이 없다", () => {
    const html = renderToStaticMarkup(createElement(DeployScreen, { game: newGame(1, content) }));
    expect(html).toContain(t("ui.deploy.recommend"));
    expect(html).not.toContain("recommend-note");
  });

  it("아는 것에 따라 바꾼 이유를 적는다", () => {
    expect(recommendText(rec)).toContain(
      t("ui.deploy.recommend.duels", { g0: 0, g1: 1, b0: 2, b1: 1 }),
    );
    expect(recommendText({ ...rec, after: [duel("F2", "unknown")] })).toBe(
      t("ui.deploy.recommend.force", { n: 3 }),
    );
    expect(recommendText({ ...rec, basis: "tactic", tactic: "wings" })).toContain(
      t("tactic.wings"),
    );
    expect(recommendText({ ...rec, basis: "none" })).toBe(t("ui.deploy.recommend.fit", { n: 3 }));
  });

  it("바뀐 것이 없으면 되돌리기 단추도 없다", () => {
    const show = (r: Recommendation) =>
      renderToStaticMarkup(createElement(RecommendNote, { rec: r, onUndo: () => undefined }));
    expect(show(rec)).toContain(t("ui.deploy.keep.undo"));
    const same = show({ ...rec, moved: 0 });
    expect(same).toContain(t("ui.deploy.recommend.same"));
    expect(same).not.toContain("<button");
  });
});
