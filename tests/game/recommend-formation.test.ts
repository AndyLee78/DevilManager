import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import type { CellId } from "@engine/battle/types";
import { createRng } from "@engine/rng";
import { deployView, type DeployView } from "@game/deployView";
import { assignFormation, TACTIC_IDS } from "@game/formation";
import { projectReport } from "@game/intel";
import { newGame } from "@game/newGame";
import { recommendFormation } from "@game/recommendFormation";
import { tacticAdvice } from "@game/tacticAdvice";
import type { FormationState, GameState, IntelLevel, TacticId } from "@game/types";

/** T95: 추천 배치. 아는 것만 쓰고, 부대를 잃거나 겹치지 않으며, 결투를 나쁘게 하지 않는다. */

const content = loadContent();
const ID = "bern";
const keys = (cells: object) => Object.keys(cells).sort();
const shapeOf = (t: TacticId) => content.tactics[t].map((s) => s.cell).sort();

function scouted(seed: number, id: string, level: IntelLevel) {
  const state = newGame(seed, content);
  const snapshot = projectReport(state.kingdoms[id]!, level, content, createRng(1));
  state.intel[id] = {
    kingdomId: id,
    level,
    takenAt: { ...state.clock },
    takenLevel: level,
    detected: false,
    snapshot,
  };
  const enemy: DeployView["enemy"] =
    "cells" in snapshot
      ? { kind: "silhouette", level, cells: snapshot.cells, reserveCount: 0, stale: false }
      : "units" in snapshot
        ? { kind: "fog", level, list: snapshot.units, usualTactic: snapshot.usualTactic }
        : { kind: "fog", level };
  const view: DeployView = {
    ...deployView(state, content)!,
    targetKind: "kingdom",
    targetId: id,
    enemy,
  };
  return { state, view };
}

const auto = (s: GameState, t: TacticId) => assignFormation(s.player.units, t, content);

function whole(f: FormationState, view: DeployView): void {
  const ids = [...Object.values(f.cells), ...f.reserves];
  const pool = new Set(view.pool.map((u) => u.id));
  expect(Object.keys(f.cells)).toHaveLength(view.fieldSize);
  expect(f.reserves.length).toBeLessThanOrEqual(view.maxReserves);
  expect(new Set(ids).size).toBe(ids.length);
  expect(ids.every((id) => pool.has(id))).toBe(true);
}

describe("추천 배치", () => {
  it("적의 칸을 알면 고른 모양을 지키고, 불리한 결투를 줄인다", () => {
    const sum = { good: [0, 0], bad: [0, 0] };
    for (const id of content.kingdoms.map((k) => k.id)) {
      const { state, view } = scouted(1, id, 4);
      for (const t of TACTIC_IDS) {
        const from = auto(state, t);
        const r = recommendFormation(state, view, from.cells, content)!;
        whole(r.formation, view);
        expect(r.basis).toBe("cells");
        expect(keys(r.formation.cells)).toEqual(keys(from.cells));
        for (const mark of ["good", "bad"] as const) {
          sum[mark][0]! += r.before.filter((d) => d.mark === mark).length;
          sum[mark][1]! += r.after.filter((d) => d.mark === mark).length;
        }
      }
    }
    expect(sum.good[1]).toBeGreaterThan(sum.good[0]!);
    expect(sum.bad[1]).toBeLessThan(sum.bad[0]!);
  });

  it("왕국의 실제 상태가 바뀌어도 리포트가 같으면 추천도 같다", () => {
    for (const level of [1, 2, 3, 4] as const) {
      const { state, view } = scouted(2, ID, level);
      const from = auto(state, "wedge").cells;
      const before = recommendFormation(state, view, from, content);
      const k = state.kingdoms[ID]!;
      for (const u of k.units) {
        for (const s of Object.keys(u.stats) as (keyof typeof u.stats)[]) u.stats[s] *= 9;
        u.troop = "archer";
      }
      k.generals = [];
      k.formation = { cells: {}, reserves: [] };
      expect(recommendFormation(state, view, from, content)).toEqual(before);
    }
  });

  it("적의 전술만 알면 유리한 전술로 세우고, 이미 유리한 모양이면 지킨다", () => {
    const { state, view: base } = scouted(1, ID, 2);
    let switched = 0;
    for (const usualTactic of TACTIC_IDS) {
      const view = { ...base, enemy: { ...base.enemy, usualTactic } as DeployView["enemy"] };
      const good = tacticAdvice(view, content).good;
      for (const now of TACTIC_IDS) {
        const r = recommendFormation(state, view, auto(state, now).cells, content)!;
        whole(r.formation, view);
        const oblique = (t: TacticId) => t.startsWith("oblique");
        const keep = good === undefined || good === now || (oblique(now) && !oblique(usualTactic));
        expect(r.tactic).toBe(keep ? undefined : good);
        expect(keys(r.formation.cells)).toEqual(shapeOf(keep ? now : good));
        if (!keep) switched += 1;
      }
    }
    expect(switched).toBeGreaterThan(0);
  });

  it("아무것도 모르면 직접 짠 모양도 그대로 둔다", () => {
    const { state, view } = scouted(1, ID, 0);
    const units = state.player.units;
    const mine: CellId[] = ["F1", "F3", "F5", "F7", "M1", "M4", "M7", "B1", "B2", "B6", "B7"];
    const cells = Object.fromEntries(mine.map((c, i) => [c, units[i]!.id]));
    const r = recommendFormation(state, view, cells, content)!;
    expect(r.basis).toBe("none");
    expect(keys(r.formation.cells)).toEqual([...mine].sort());
    expect(r.before).toEqual([]);
    expect(r.moved).toBeGreaterThan(0);
  });

  it("다시 눌러도 더 바뀌지 않고, 받은 편성과 상태를 고치지 않는다", () => {
    for (const level of [0, 2, 3, 4] as const) {
      const { state, view } = scouted(3, ID, level);
      const from = auto(state, "bulwark").cells;
      const copy = structuredClone({ state, view, from });
      const r = recommendFormation(state, view, from, content)!;
      expect({ state, view, from }).toEqual(copy);
      const again = recommendFormation(state, view, r.formation.cells, content)!;
      expect(again.moved).toBe(0);
      expect(again.formation.cells).toEqual(r.formation.cells);
    }
  });

  it("나온 부대만 쓴다: 공성처럼 부대가 모자라거나, 주둔처럼 예비대가 없거나, 빈칸이 있을 때", () => {
    const { state, view } = scouted(1, ID, 4);
    const pool = view.pool.slice(0, 9);
    const small = { ...view, pool, fieldSize: 9, maxReserves: 0 };
    const units = state.player.units.filter((u) => pool.some((p) => p.id === u.id));
    const from = assignFormation(units, "wings", content, { allowShort: true }).cells;
    whole(recommendFormation(state, small, from, content)!.formation, small);
    whole(recommendFormation(state, small, {}, content)!.formation, small);
    whole(recommendFormation(state, { ...view, maxReserves: 0 }, {}, content)!.formation, {
      ...view,
      maxReserves: 0,
    });
    expect(recommendFormation(state, { ...small, fieldSize: 11 }, from, content)).toBeUndefined();
  });
});
