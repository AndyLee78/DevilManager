import type { CellId, TroopId } from "@engine/battle/types";
import type { Band, IntelReport, ReportL2, ReportL3, ReportL4, ReportView } from "./types";

/**
 * 지난 리포트와 이번 리포트의 비교(T64, 개선 기획서 I-04).
 * 두 리포트에 적힌 것만 읽는다. 왕국의 실제 상태를 받지 않으므로 숨은 편성이 바뀌어도 결과가 같다.
 * - 한쪽 등급으로 알 수 없는 항목은 「알 수 없음」이지 변화가 아니다.
 * - 오차(등급 0 전력 ±1, 등급 1 병종 수 ±1)와 구간 폭 안의 차이는 변화로 세지 않는다.
 * - 야전에서 본 목록(sighting)은 왕국 전체가 아니라서 병종 수와 부대·장군 목록을 비교하지 않는다.
 */

/** 등급 0의 전력과 등급 1의 병종 수에 든 오차(데이터 명세 8.5). */
const NOISE = 1;

export interface PowerDiff {
  from: number;
  to: number;
  /** 어느 한쪽에 오차가 있다. */
  noisy: boolean;
  changed: boolean;
}

export interface Trend {
  name: string;
  from: Band;
  to: Band;
  up: boolean;
}

export interface ListDiff {
  /** 이번에 새로 보인 이름. */
  seen: string[];
  /** 지난번에는 보였으나 이번에는 보이지 않은 이름. */
  unseen: string[];
  /** 두 구간이 겹치지 않아 오르내린 것이 확실한 것. */
  trends: Trend[];
}

/** past: 지난 리포트에만 있다. now: 이번 리포트에만 있다. */
export type Unknown = { known: false; only: "past" | "now" | "neither" | "sighting" };
export type Maybe<T> = { known: true; value: T } | Unknown;

export interface ReportDiff {
  power: PowerDiff;
  troops: Maybe<{ troop: TroopId; from: number; to: number }[]>;
  tactic: Maybe<{ from: string; to: string }>;
  units: Maybe<ListDiff>;
  generals: Maybe<ListDiff>;
  /** 병종이 달라졌거나 차고 빈 칸. */
  cells: Maybe<CellId[]>;
}

type AtLeast2 = ReportL2 | ReportL3 | ReportL4;

function unknown(prev: ReportView, cur: ReportView, need: number): Unknown {
  return {
    known: false,
    only: prev.level >= need ? "past" : cur.level >= need ? "now" : "neither",
  };
}

interface Entry {
  name: string;
  band: Band;
}

/** 이름으로 짝을 짓는다. 같은 이름이 여럿이면 적힌 차례로 짝짓는다. */
function listDiff(prev: readonly Entry[], cur: readonly Entry[]): ListDiff {
  const left = [...prev];
  const out: ListDiff = { seen: [], unseen: [], trends: [] };
  for (const e of cur) {
    const i = left.findIndex((p) => p.name === e.name);
    if (i < 0) {
      out.seen.push(e.name);
      continue;
    }
    const p = left.splice(i, 1)[0]!;
    // 구간은 [아래, 위)다.
    if (e.band[0] >= p.band[1]) {
      out.trends.push({ name: e.name, from: p.band, to: e.band, up: true });
    } else if (e.band[1] <= p.band[0]) {
      out.trends.push({ name: e.name, from: p.band, to: e.band, up: false });
    }
  }
  out.unseen = left.map((p) => p.name);
  return out;
}

const units = (v: AtLeast2): Entry[] =>
  v.units.map((u) => ({ name: u.name, band: u.cohesionBand }));
const generals = (v: AtLeast2): Entry[] =>
  v.generals.map((g) => ({ name: g.name, band: g.abilityBand }));

export function reportDiff(prevReport: IntelReport, curReport: IntelReport): ReportDiff {
  const prev = prevReport.snapshot;
  const cur = curReport.snapshot;
  const sighting = prevReport.sighting === true || curReport.sighting === true;
  const partial: Unknown = { known: false, only: "sighting" };

  const slack = (prev.level === 0 ? NOISE : 0) + (cur.level === 0 ? NOISE : 0);
  const power: PowerDiff = {
    from: prev.powerGauge,
    to: cur.powerGauge,
    noisy: slack > 0,
    changed: Math.abs(cur.powerGauge - prev.powerGauge) > slack,
  };

  let troops: ReportDiff["troops"] = unknown(prev, cur, 1);
  if (sighting) troops = partial;
  else if (prev.level !== 0 && cur.level !== 0) {
    const tolerance = (prev.level === 1 ? NOISE : 0) + (cur.level === 1 ? NOISE : 0);
    const a = prev.troopCounts;
    const b = cur.troopCounts;
    const kinds = [...new Set([...Object.keys(a), ...Object.keys(b)])] as TroopId[];
    troops = {
      known: true,
      value: kinds
        .map((troop) => ({ troop, from: a[troop] ?? 0, to: b[troop] ?? 0 }))
        .filter((x) => Math.abs(x.to - x.from) > tolerance),
    };
  }

  let tactic: ReportDiff["tactic"] = unknown(prev, cur, 2);
  let unitList: ReportDiff["units"] = sighting ? partial : unknown(prev, cur, 2);
  let generalList: ReportDiff["generals"] = sighting ? partial : unknown(prev, cur, 2);
  if (prev.level >= 2 && cur.level >= 2) {
    const a = prev as AtLeast2;
    const b = cur as AtLeast2;
    tactic = { known: true, value: { from: a.usualTactic, to: b.usualTactic } };
    if (!sighting) {
      unitList = { known: true, value: listDiff(units(a), units(b)) };
      generalList = { known: true, value: listDiff(generals(a), generals(b)) };
    }
  }

  let cells: ReportDiff["cells"] = unknown(prev, cur, 3);
  if (prev.level >= 3 && cur.level >= 3) {
    const a = (prev as ReportL3 | ReportL4).cells;
    const b = (cur as ReportL3 | ReportL4).cells;
    const all = [...new Set([...Object.keys(a), ...Object.keys(b)])] as CellId[];
    cells = { known: true, value: all.filter((c) => a[c]?.troop !== b[c]?.troop).sort() };
  }

  return { power, troops, tactic, units: unitList, generals: generalList, cells };
}
