import { t } from "@content/text";
import type { CellId } from "@engine/battle/types";
import type { DeployView } from "@game/deployView";
import { BEATS } from "@game/kingdomAi";
import type { TacticId } from "@game/types";
import type { CanvasUnit } from "@render/formation/FormationCanvas";
import { campaignContent } from "./campaignStore";
import { placeName } from "./format";

/** 배치 화면(T22)의 순수한 도움 함수. 화면은 deployView가 만든 값만 읽고 다시 계산하지 않는다. */

export const ENEMY_PREFIX = "enemy-";

export type Cells = Partial<Record<CellId, string>>;

export function cellOf(cells: Cells, id: string): CellId | undefined {
  return (Object.keys(cells) as CellId[]).find((c) => cells[c] === id);
}

/** id를 cell에 둔다. 자리에 있던 부대는 id가 있던 자리(칸이나 예비, 또는 빠짐)로 바꿔 보낸다. */
export function place(
  cells: Cells,
  reserves: string[],
  id: string,
  cell: CellId,
): { cells: Cells; reserves: string[] } {
  const next: Cells = { ...cells };
  let nextReserves = [...reserves];
  const from = cellOf(next, id);
  const occupant = next[cell];
  if (from !== undefined) delete next[from];
  const reserveAt = nextReserves.indexOf(id);
  if (reserveAt >= 0) nextReserves.splice(reserveAt, 1);
  next[cell] = id;
  if (occupant !== undefined && occupant !== id) {
    if (from !== undefined) next[from] = occupant;
    else if (reserveAt >= 0) nextReserves.splice(reserveAt, 0, occupant);
    else nextReserves = [...nextReserves, occupant];
  }
  return { cells: next, reserves: nextReserves };
}

/** 아래 띠의 탭. 한 번에 하나만 전장 오른쪽(적 진영 위)에 겹쳐 연다. */
export const DEPLOY_TABS = ["units", "enemy", "tactic"] as const;
export type DeployTab = (typeof DEPLOY_TABS)[number];

/** 아래 띠에 두는 적 요약 한 줄. 화면은 deployView가 만든 값만 읽는다. */
export function enemySummary(view: DeployView): string {
  const parts: string[] = [];
  if (view.targetKind === "dungeon") return t("ui.deploy.sum.dungeon");
  if (view.targetKind === "prologue") {
    parts.push(
      t("ui.deploy.sum.prologue", { cell: campaignContent().campaign.prologue.army.bossCell }),
    );
  } else if (view.targetKind === "vanguard") {
    parts.push(t("ui.deploy.sum.vanguard", { kingdom: placeName(view.targetId) }));
  } else if (view.targetKind === "rebellion") {
    parts.push(
      view.rebels === undefined
        ? t("ui.deploy.sum.rebellionBare")
        : t("ui.deploy.sum.rebellion", { n: view.rebels.units }),
    );
  } else if (view.siege !== undefined) {
    parts.push(t("ui.deploy.sum.siege", { gate: view.siege.gateHp }));
  }
  const e = view.enemy;
  if (e.kind === "silhouette") {
    parts.push(t("ui.deploy.sum.silhouette", { n: e.level, r: e.reserveCount }));
    if (e.stale) parts.push(t("ui.deploy.sum.stale"));
  } else if (e.list !== undefined) {
    parts.push(t("ui.deploy.sum.fogList", { n: e.level, count: e.list.length }));
  } else {
    parts.push(t("ui.deploy.sum.fog", { n: e.level }));
  }
  return parts.join(" · ");
}

/** 배치 화면에 세우는 적. 정보 등급 3 이상의 리포트에 있는 것만 세우고, 장군 부대 표시도 거기서만 온다. */
export function enemyUnits(enemy: DeployView["enemy"]): CanvasUnit[] {
  if (enemy.kind !== "silhouette") return [];
  return (Object.keys(enemy.cells) as CellId[]).map((cell) => ({
    id: `${ENEMY_PREFIX}${cell}`,
    side: "b",
    cell,
    ...enemy.cells[cell]!,
  }));
}

/** 상성 순환을 이루는 기본 셋. 사선 좌·우는 순환 밖이다(Q-037 답 C). */
export type CycleTacticId = "bulwark" | "wedge" | "wings";

/** 전술 탭이 순환 그림에 놓는 차례(시계 방향). */
export const TACTIC_ORDER: readonly CycleTacticId[] = ["bulwark", "wedge", "wings"];

/**
 * 기본 전술의 상성 순환(기획서 13장, 13.7절): 키가 값을 이긴다. 방벽 > 쐐기 > 날개 > 방벽.
 * 화면 안내용이다. 전투는 이 표를 읽지 않고 배치 그대로 싸운다(연대가 낮은 군대끼리는 거꾸로 돈다).
 */
export const TACTIC_BEATS: Readonly<Record<CycleTacticId, CycleTacticId>> = {
  bulwark: "wedge",
  wedge: "wings",
  wings: "bulwark",
};

/** tactic을 이기는 전술. 왕국 AI의 대응 표(BEATS)와 같다. 사선은 반대쪽 사선. */
export function counterOf(tactic: TacticId): TacticId {
  return BEATS[tactic];
}

/** 리포트로 아는 적의 자주 쓰는 전술(안개 등급에서만 보인다). */
export function usualTacticOf(view: DeployView): TacticId | undefined {
  return view.enemy.kind === "fog" ? view.enemy.usualTactic : undefined;
}

/** 화면에서 고치는 편성 하나. */
export interface Draft {
  cells: Cells;
  reserves: string[];
}

/**
 * 보관한 편성(T63, 개선 기획서 I-03). 우리 부대의 칸과 예비대만 담는다. 적 배치와 정찰 정보는 담지 않는다.
 * 게임을 켜 둔 동안만 있고 세이브에 넣지 않는다.
 */
export interface KeptFormation extends Draft {
  /** 보관할 때의 이름. 그 뒤 부대가 사라져도 무엇이 빠졌는지 적는다. */
  names: Record<string, string>;
}

export interface FittedFormation extends Draft {
  /** 지금 나올 수 없어 빠진 부대. cell이 없으면 예비대였다. */
  missing: { id: string; name: string; cell?: CellId }[];
  /** 예비대 상한을 넘어 대기로 돌린 부대. */
  benched: { id: string; name: string }[];
}

export function keepFormation(draft: Draft, pool: DeployView["pool"]): KeptFormation {
  const used = new Set([...Object.values(draft.cells), ...draft.reserves]);
  return {
    cells: { ...draft.cells },
    reserves: [...draft.reserves],
    names: Object.fromEntries(pool.filter((u) => used.has(u.id)).map((u) => [u.id, u.name])),
  };
}

/** 보관한 편성을 지금 나온 부대에 맞춘다. 빠진 자리는 비워 두고 다른 부대로 채우지 않는다. */
export function fitFormation(
  kept: KeptFormation,
  view: Pick<DeployView, "pool" | "maxReserves">,
): FittedFormation {
  const pool = new Set(view.pool.map((u) => u.id));
  const named = (id: string) => ({ id, name: kept.names[id] ?? id });
  const cells: Cells = {};
  const missing: FittedFormation["missing"] = [];
  for (const [cell, id] of Object.entries(kept.cells) as [CellId, string][]) {
    if (pool.has(id)) cells[cell] = id;
    else missing.push({ ...named(id), cell });
  }
  const here = kept.reserves.filter((id) => pool.has(id));
  for (const id of kept.reserves) if (!pool.has(id)) missing.push(named(id));
  return {
    cells,
    reserves: here.slice(0, view.maxReserves),
    missing,
    benched: here.slice(view.maxReserves).map(named),
  };
}
