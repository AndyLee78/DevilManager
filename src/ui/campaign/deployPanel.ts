import { t } from "@content/text";
import type { CellId } from "@engine/battle/types";
import type { DeployView } from "@game/deployView";
import type { DuelForecast, DuelMark } from "@game/duelForecast";
import type { Recommendation } from "@game/recommendFormation";
import type { Coats } from "@render/art/flag";
import type { CanvasUnit } from "@render/formation/FormationCanvas";
import { campaignContent } from "./campaignStore";
import { placeName } from "./format";
import { heroLook } from "./heroLook";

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
export const DEPLOY_TABS = ["units", "enemy", "tactic", "power"] as const;
export type DeployTab = (typeof DEPLOY_TABS)[number];

/** 아래 띠에 두는 적 요약 한 줄. 화면은 deployView가 만든 값만 읽는다. */
export function enemySummary(view: DeployView): string {
  const parts: string[] = [];
  if (view.targetKind === "dungeon") return t("ui.deploy.sum.dungeon");
  if (view.targetKind === "prologue") {
    parts.push(t("ui.deploy.sum.prologue"));
  } else if (view.targetKind === "vanguard") {
    parts.push(t("ui.deploy.sum.vanguard", { kingdom: placeName(view.targetId) }));
  } else if (view.targetKind === "coalition") {
    parts.push(t("ui.deploy.sum.coalition", { n: view.members?.length ?? 0 }));
  } else if (view.targetKind === "heroes") {
    // 용사(T118)는 전술도 예비대도 없다. 몇 명인지와 칸을 아는지만 적는다.
    const { kind, level } = view.enemy;
    return [
      t("ui.heroes.sum", { n: view.heroes?.length ?? 0 }),
      t(kind === "silhouette" ? "ui.heroes.sumCells" : "ui.heroes.sumFog", { n: level }),
    ].join(" · ");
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

/**
 * 배치 화면에서 왕관으로 알리는 우두머리 칸(T102). 지금은 탈환전만 안다.
 * 던전은 배치 화면에 적 정보가 없어 전투가 시작되어야 보인다.
 */
export function knownBossCell(view: DeployView): CellId | undefined {
  return view.targetKind === "prologue"
    ? (campaignContent().campaign.prologue.army.bossCell as CellId)
    : undefined;
}

/**
 * 배치 화면에 세우는 적. 정보 등급 3 이상의 리포트에 있는 것만 세우고, 장군 부대 표시도 거기서만 온다.
 * coats는 연합군(T115)의 나라마다의 색이다.
 */
export function enemyUnits(enemy: DeployView["enemy"], coats?: Coats): CanvasUnit[] {
  if (enemy.kind !== "silhouette") return [];
  return (Object.keys(enemy.cells) as CellId[]).map((cell) => {
    const { troop, hasGeneral, origin, hero } = enemy.cells[cell]!;
    const look = hero === undefined ? undefined : heroLook(hero, campaignContent());
    const coat = origin === undefined ? undefined : coats?.[origin];
    return {
      id: `${ENEMY_PREFIX}${cell}`,
      side: "b",
      cell,
      troop,
      hasGeneral,
      ...(coat === undefined ? {} : { coat }),
      ...(look === undefined ? {} : { hero: look }),
    };
  });
}

/** 상성 그림에 놓는 기본 셋. 사선 좌·우는 그림 밖이다(Q-037 답 C). */
export type CycleTacticId = "bulwark" | "wedge" | "wings";

/** 전술 탭이 상성 그림에 놓는 차례(시계 방향). */
export const TACTIC_ORDER: readonly CycleTacticId[] = ["bulwark", "wedge", "wings"];

/** 전술에 서는 칸이 지금 편성과 같은가. 부대가 바뀌었어도 모양이 같으면 같다. */
export function sameShape(a: Cells, b: Cells): boolean {
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((c) => c in b);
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

const count = (duels: readonly DuelForecast[], mark: DuelMark) =>
  duels.filter((d) => d.mark === mark).length;

/** 추천 배치(T95)가 한 일 한 줄. 승률은 적지 않는다. */
export function recommendText(rec: Recommendation): string {
  if (rec.moved === 0) return t("ui.deploy.recommend.same");
  if (rec.tactic !== undefined) {
    return t("ui.deploy.recommend.tactic", { tactic: t(`tactic.${rec.tactic}`) });
  }
  if (rec.basis === "heroes") {
    return t("ui.deploy.recommend.heroes", { a: rec.before.length, b: rec.after.length });
  }
  if (rec.basis !== "cells") return t("ui.deploy.recommend.fit", { n: rec.moved });
  const { before, after } = rec;
  // 고정 군대(탈환전, 선발대)는 칸이 보여도 힘을 몰라 유불리를 말할 수 없다.
  if (after.every((d) => d.mark === "unknown")) {
    return t("ui.deploy.recommend.force", { n: rec.moved });
  }
  return `${t("ui.deploy.recommend.cells", { n: rec.moved })} ${t("ui.deploy.recommend.duels", {
    g0: count(before, "good"),
    g1: count(after, "good"),
    b0: count(before, "bad"),
    b1: count(after, "bad"),
  })}`;
}
