import type { Content } from "@content/schema";
import { buildArmy } from "@engine/battle/build";
import { expectedDuel } from "@engine/battle/duel";
import type { ArmyInput, BattleUnit, CellId, Row, TroopId } from "@engine/battle/types";
import type { DeployView } from "./deployView";
import { armyFrom } from "./expedition";
import { HEROES_ID } from "./heroParty";
import { deceptionReady } from "./powers";
import type { Band, GameState, IntelReport, ReportL3, ReportL4 } from "./types";
import { armedUnits } from "./workshop";

/**
 * 배치 화면의 결투 예상(T91). 적의 칸을 아는 때(정보 등급 3 이상)만 만든다.
 * - 적 쪽은 리포트에 있는 것만 쓴다. 왕국의 실제 편성과 능력은 읽지 않는다.
 * - 등급 3은 부대마다의 능력이 없다. 전력 눈금과 연대 구간에서 평균 능력을 거꾸로 셈하고, 있을 법한 폭의
 *   양 끝까지 겨루어 본다. 어느 쪽 끝에서도 이기면 유리, 지면 불리, 갈리면 접전이다.
 *   적 장군의 적성도 모르므로, 장군에 따라 승패가 뒤집히면 「모름」이다.
 * - 리포트가 없는 고정 군대(탈환전, 선발대)는 힘을 모르므로 「모름」이다.
 */

export type DuelMark = "good" | "even" | "bad" | "unknown";

export interface DuelForecast {
  cell: CellId;
  mark: DuelMark;
  ourUnitId: string;
  enemyTroop: TroopId;
  enemyHasGeneral: boolean;
  /** 겹친 적이 용사다(T118). 결투에서 주는 피해가 크다. */
  hero?: string;
}

/** 등급 3에서 부대마다의 능력이 평균에서 벗어나는 폭. 새 판의 왕국들을 재어 정했다(작업 지시서 T91). */
export const ABILITY_SPREAD = 0.1;

const EXACT_LEVEL = 4;
const CELL_LEVEL = 3;

function bandAt(band: Band, t: number): number {
  return band[0] + (band[1] - band[0]) * t;
}

function mean(values: readonly number[]): number {
  return values.length === 0 ? 0 : values.reduce((s, v) => s + v, 0) / values.length;
}

/** 그 칸에서 가장 어울리지 않는 장군의 자연 열. */
function farRow(cell: CellId): Row {
  return cell[0] === "B" ? "F" : "B";
}

/** 등급 3 사진으로 그려 보는 적 군대. t는 구간 안의 자리(0 약한 끝, 0.5 가운데, 1 강한 끝). */
function likelyArmy(snap: ReportL3 | ReportL4, t: number, content: Content): ArmyInput {
  const c = content.balance.cohesion;
  const band = new Map(snap.units.map((u) => [u.name, u.cohesionBand]));
  const cells = Object.entries(snap.cells) as [CellId, NonNullable<ReportL3["cells"][CellId]>][];
  const bandOf = (name: string): Band => band.get(name) ?? [0, 0];
  // 전력 눈금 = 평균(능력 × 연대 계수) / 10 (기획서 11.2절).
  const coef = mean(cells.map(([, u]) => c.base + bandAt(bandOf(u.unitName), 0.5) / c.divisor));
  const ability = ((snap.powerGauge * 10) / coef) * (1 + ABILITY_SPREAD * (2 * t - 1));
  // 어느 장군이 어느 칸에 있는지, 그 장군이 어느 열에 맞는지는 사진에 없다. 약한 끝은 먼 열의 장군이다.
  const generals = snap.generals.map((g) => g.abilityBand);
  const general =
    t === 0.5
      ? mean(generals.map((g) => bandAt(g, 0.5)))
      : t < 0.5
        ? Math.min(...generals.map((g) => g[0]))
        : Math.max(...generals.map((g) => g[1]));
  return {
    units: cells.map(([cell, u]) => ({
      id: `likely:${cell}`,
      troop: u.troop,
      cell,
      ability,
      cohesion: bandAt(bandOf(u.unitName), t),
      ...(u.hasGeneral && generals.length > 0
        ? {
            general: {
              id: `likely-general:${cell}`,
              ability: general,
              naturalRow: t < 0.5 ? farRow(cell) : (cell[0] as Row),
            },
          }
        : {}),
    })),
  };
}

/** 등급 4 사진의 정확한 군대. */
function exactArmy(snap: ReportL4, content: Content): ArmyInput {
  const idByName = new Map(snap.exact.units.map((u) => [u.name, u.id]));
  const cells: Partial<Record<CellId, string>> = {};
  for (const [cell, u] of Object.entries(snap.cells) as [CellId, { unitName: string }][]) {
    const id = idByName.get(u.unitName);
    if (id !== undefined) cells[cell] = id;
  }
  return armyFrom(
    snap.exact.units,
    snap.exact.generals,
    { cells, reserves: [] },
    undefined,
    [],
    content,
  );
}

/** 등급 3 사진의 용사들. 능력은 한 사람씩 구간으로 알고, 체력과 결투 피해의 배율은 모든 용사가 같다(T118). */
function heroGuess(snap: ReportL3 | ReportL4, t: number, content: Content): ArmyInput {
  const h = content.campaign.heroRaid;
  const ability = new Map(snap.generals.map((g) => [g.name, g.abilityBand]));
  const band = new Map(snap.units.map((u) => [u.name, u.cohesionBand]));
  const cells = Object.entries(snap.cells) as [CellId, NonNullable<ReportL3["cells"][CellId]>][];
  return {
    units: cells.map(([cell, u]) => ({
      id: u.unitName,
      troop: u.troop,
      cell,
      ability: bandAt(ability.get(u.unitName) ?? [0, 0], t),
      cohesion: bandAt(band.get(u.unitName) ?? [0, 0], t),
      duelDamageMult: h.duelDamage,
      hpMult: h.hpMult,
    })),
  };
}

function armies(report: IntelReport | undefined, content: Content): ArmyInput[] {
  if (report === undefined || report.level < CELL_LEVEL) return [];
  const snap = report.snapshot;
  if (report.kingdomId === HEROES_ID) {
    return "cells" in snap ? [0, 0.5, 1].map((t) => heroGuess(snap, t, content)) : [];
  }
  if (snap.level === EXACT_LEVEL && report.level === EXACT_LEVEL) return [exactArmy(snap, content)];
  if (snap.level === CELL_LEVEL || snap.level === EXACT_LEVEL) {
    return [0, 0.5, 1].map((t) => likelyArmy(snap, t, content));
  }
  return [];
}

/** 우리 부대를 칸에 세운 모습. 결투 예상과 추천 배치(T95)가 함께 쓴다. */
export function fieldUnits(
  state: GameState,
  cells: Partial<Record<CellId, string>>,
  content: Content,
): BattleUnit[] {
  const { generals } = state.player;
  const army = armyFrom(
    armedUnits(state, content),
    generals,
    { cells, reserves: [] },
    undefined,
    [],
    content,
  );
  return buildArmy(army, "a", content);
}

/**
 * 적 쪽을 한 번만 셈해 두고, 우리 편성을 바꿔 가며 여러 번 견주는 결투 예상.
 * 넘기는 부대는 fieldUnits로 세운 것이다.
 */
export function duelForecaster(
  state: GameState,
  view: Pick<DeployView, "targetKind" | "targetId" | "enemy">,
  content: Content,
): (ours: readonly BattleUnit[]) => DuelForecast[] {
  const enemy = view.enemy;
  if (enemy.kind !== "silhouette") return () => [];
  // 선발대와 탈환전의 군대는 리포트의 왕국 본군이 아니다.
  const known = view.targetKind === "kingdom" || view.targetKind === "rebellion";
  const report = known
    ? state.intel[view.targetId]
    : view.targetKind === "coalition"
      ? state.coalition?.report
      : view.targetKind === "heroes"
        ? state.heroRaid?.report
        : undefined;
  const guesses = armies(report, content).map(
    (army) => new Map(buildArmy(army, "b", content).map((u) => [u.cell, u])),
  );
  return (ours) =>
    ours.flatMap((our): DuelForecast[] => {
      const cell = our.cell;
      const foe = enemy.cells[cell];
      if (foe === undefined) return [];
      const results = guesses.flatMap((g) => {
        const e = g.get(cell);
        return e === undefined ? [] : [expectedDuel(our, e, content.balance).result];
      });
      const mark: DuelMark =
        results.length === 0
          ? "unknown"
          : results.every((r) => r === "aWin")
            ? "good"
            : results.every((r) => r === "bWin")
              ? "bad"
              : // 양 끝이 정반대면 적 장군을 몰라 가늠할 수 없는 것이다.
                foe.hasGeneral && results.includes("aWin") && results.includes("bWin")
                ? "unknown"
                : "even";
      return [
        {
          cell,
          mark,
          ourUnitId: our.id,
          enemyTroop: foe.troop,
          enemyHasGeneral: foe.hasGeneral,
          ...(foe.hero === undefined ? {} : { hero: foe.hero }),
        },
      ];
    });
}

/** 「기만」으로 고를 수 있는 칸(T126): 장전했고, 적의 칸을 알아서 겹침이 보이는 곳. */
export function deceivableCells(
  state: GameState,
  view: Pick<DeployView, "targetKind" | "targetId" | "enemy">,
  cells: Partial<Record<CellId, string>>,
  content: Content,
): CellId[] {
  if (!deceptionReady(state, content)) return [];
  return duelForecast(state, view, cells, content).map((d) => d.cell);
}

export function duelForecast(
  state: GameState,
  view: Pick<DeployView, "targetKind" | "targetId" | "enemy">,
  cells: Partial<Record<CellId, string>>,
  content: Content,
): DuelForecast[] {
  if (view.enemy.kind !== "silhouette") return [];
  return duelForecaster(state, view, content)(fieldUnits(state, cells, content));
}
