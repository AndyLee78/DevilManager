import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { buildArmy } from "@engine/battle/build";
import { resolveDuels } from "@engine/battle/duel";
import type { CellId } from "@engine/battle/types";
import { createRng } from "@engine/rng";
import type { DeployView } from "@game/deployView";
import { duelForecast, type DuelForecast } from "@game/duelForecast";
import { armyFrom } from "@game/expedition";
import { assignFormation, TACTIC_IDS } from "@game/formation";
import { projectReport } from "@game/intel";
import { newGame } from "@game/newGame";
import type { GameState, IntelLevel } from "@game/types";
import { unitAbility } from "@game/units";

/** T91: 배치 화면의 결투 예상. 아는 것만 쓰고, 유리·불리라고 한 것은 맞아야 한다. */

const content = loadContent();
const ID = "bern";

/** 사진을 찍은 상태와, 배치 화면이 그 사진에서 만드는 적. shown은 낡은 뒤의 표시 등급. */
function scouted(seed: number, id: string, taken: IntelLevel, shown: IntelLevel = taken) {
  const state = newGame(seed, content);
  const snapshot = projectReport(state.kingdoms[id]!, taken, content, createRng(1));
  state.intel[id] = {
    kingdomId: id,
    level: shown,
    takenAt: { ...state.clock },
    takenLevel: taken,
    detected: false,
    snapshot,
  };
  const cells = "cells" in snapshot && shown >= 3 ? snapshot.cells : undefined;
  const enemy: DeployView["enemy"] =
    cells === undefined
      ? { kind: "fog", level: shown }
      : { kind: "silhouette", level: shown, cells, reserveCount: 0, stale: false };
  return { state, view: { targetKind: "kingdom" as const, targetId: id, enemy } };
}

/** 우리 부대의 힘을 그 왕국의 평균에 맞춘다. 힘이 비슷할 때를 재려는 실험 조건이다. */
function matched(state: GameState, id: string, scale: number): GameState {
  const next = structuredClone(state);
  const mean = (list: { stats: unknown }[]) =>
    list.reduce((s, u) => s + unitAbility(u as never, content), 0) / list.length;
  const k = (scale * mean(next.kingdoms[id]!.units)) / mean(next.player.units);
  for (const u of next.player.units) {
    for (const key of Object.keys(u.stats) as (keyof typeof u.stats)[]) u.stats[key] *= k;
    u.cohesion = 50;
  }
  return next;
}

const draft = (s: GameState) => assignFormation(s.player.units, "bulwark", content).cells;

describe("결투 예상이 쓰는 정보", () => {
  it("칸을 모르는 등급에서는 아무것도 만들지 않는다", () => {
    for (const [taken, shown] of [
      [0, 0],
      [1, 1],
      [2, 2],
      [3, 2],
      [4, 2],
    ] as const) {
      const { state, view } = scouted(1, ID, taken, shown);
      expect(duelForecast(state, view, draft(state), content)).toEqual([]);
    }
  });

  it("겹치는 칸만, 병종과 장군 표시는 리포트 그대로다", () => {
    for (const level of [3, 4] as const) {
      const { state, view } = scouted(1, ID, level);
      const snap = state.intel[ID]!.snapshot;
      if (!("cells" in snap)) throw new Error("no cells");
      const cells = draft(state);
      const duels = duelForecast(state, view, cells, content);
      const shared = (Object.keys(cells) as CellId[]).filter((c) => snap.cells[c] !== undefined);
      expect(shared.length).toBeGreaterThan(0);
      expect(duels.map((d) => d.cell).sort()).toEqual([...shared].sort());
      for (const d of duels) {
        expect(d.enemyTroop).toBe(snap.cells[d.cell]!.troop);
        expect(d.enemyHasGeneral).toBe(snap.cells[d.cell]!.hasGeneral);
        expect(d.ourUnitId).toBe(cells[d.cell]);
      }
    }
  });

  it("왕국의 실제 상태가 바뀌어도 리포트가 같으면 예상도 같다", () => {
    for (const level of [3, 4] as const) {
      const { state, view } = scouted(1, ID, level);
      const cells = draft(state);
      const before = duelForecast(state, view, cells, content);
      const k = state.kingdoms[ID]!;
      for (const u of k.units) {
        for (const key of Object.keys(u.stats) as (keyof typeof u.stats)[]) u.stats[key] *= 9;
        u.cohesion = 0;
      }
      k.generals = [];
      expect(duelForecast(state, view, cells, content)).toEqual(before);
    }
  });

  it("등급 4로 찍었어도 3으로 낡으면 정확한 능력을 쓰지 않는다", () => {
    const { state, view } = scouted(1, ID, 4, 3);
    const cells = draft(state);
    const before = duelForecast(state, view, cells, content);
    const snap = state.intel[ID]!.snapshot;
    if (snap.level !== 4) throw new Error("level");
    snap.exact = { units: [], generals: [] };
    expect(duelForecast(state, view, cells, content)).toEqual(before);
  });

  it("리포트의 본군이 아닌 고정 군대는 힘을 모른다고 한다", () => {
    const { state, view } = scouted(1, ID, 4);
    const duels = duelForecast(state, { ...view, targetKind: "vanguard" }, draft(state), content);
    expect(duels.length).toBeGreaterThan(0);
    expect(duels.every((d) => d.mark === "unknown")).toBe(true);
  });
});

describe("결투 예상과 실제 결투", () => {
  /** 표시마다 실제 결투의 [승, 무, 패]. */
  function tally(level: 3 | 4) {
    const count: Record<DuelForecast["mark"], [number, number, number]> = {
      good: [0, 0, 0],
      even: [0, 0, 0],
      bad: [0, 0, 0],
      unknown: [0, 0, 0],
    };
    for (const id of content.kingdoms.map((k) => k.id)) {
      const base = scouted(1, id, level);
      for (const scale of [0.85, 1.15]) {
        const s = matched(base.state, id, scale);
        const k = s.kingdoms[id]!;
        const foe = armyFrom(k.units, k.generals, k.formation, undefined, [], content);
        for (const tactic of TACTIC_IDS) {
          const f = assignFormation(s.player.units, tactic, content);
          const ours = armyFrom(s.player.units, s.player.generals, f, undefined, [], content);
          const marks = duelForecast(s, base.view, f.cells, content);
          for (const roll of [1, 2]) {
            const units = [...buildArmy(ours, "a", content), ...buildArmy(foe, "b", content)];
            const real = new Map(
              resolveDuels(units, content.balance, createRng(roll), undefined).map((d) => [
                d.cell,
                d.result,
              ]),
            );
            for (const m of marks) {
              const r = real.get(m.cell)!;
              count[m.mark][r === "aWin" ? 0 : r === "draw" ? 1 : 2] += 1;
            }
          }
        }
      }
    }
    return count;
  }

  for (const level of [3, 4] as const) {
    it(`등급 ${level}: 유리·불리라고 한 결투의 95% 이상이 그대로 난다`, () => {
      const c = tally(level);
      const total = (v: number[]) => v.reduce((s, n) => s + n, 0);
      expect(total(c.good)).toBeGreaterThan(20);
      expect(total(c.bad)).toBeGreaterThan(20);
      expect(c.good[0] / total(c.good)).toBeGreaterThan(0.95);
      expect(c.bad[2] / total(c.bad)).toBeGreaterThan(0.95);
      if (level === 4) expect(total(c.unknown)).toBe(0);
    });
  }
});
