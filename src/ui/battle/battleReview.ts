import { DUEL_BAR } from "@engine/battle/duel";
import type {
  BattleEvent,
  BattleSession,
  BattleUnit,
  CellId,
  PowerUse,
  Side,
  TroopId,
} from "@engine/battle/types";

/**
 * 전투 복기(T61, 개선 기획서 I-01). 끝난 전투의 이벤트와 결과만 읽어 결과 화면의 요약을 만든다.
 * - 전투 화면이 이미 보여 준 것만 담는다: 칸, 병종, 결투, 이탈, 교체, 우회 사격. 적의 능력치·연대·이름은 담지 않는다.
 * - 원인을 단정하지 않는다. notes는 다음 배치에서 확인할 곳만 가리킨다.
 * - 수치를 다시 계산하지 않고 난수를 쓰지 않는다. 재생 속도와 시청 모드에 영향받지 않는다.
 */

export type Wing = "left" | "center" | "right";
export const WINGS: readonly Wing[] = ["left", "center", "right"];

export interface DuelRecord {
  cell: CellId;
  /** 플레이어 쪽에서 본 결과. */
  result: "won" | "lost" | "draw";
  rout: boolean;
  ourUnit: string;
  ourTroop: TroopId;
  enemyTroop: TroopId;
  /** 마지막 교환 뒤 남은 값(100에서 시작). */
  ourLeft: number;
  enemyLeft: number;
  /** 「기만」으로 겨루지 않은 결투. 적은 권능을 쓰지 않는다. */
  deceived?: true;
}

export interface WingDuels {
  wing: Wing;
  lanes: [number, number];
  won: number;
  lost: number;
  draw: number;
  duels: DuelRecord[];
}

export interface OutRecord {
  ours: boolean;
  /** 아군일 때만. 적은 병종과 칸으로만 부른다. */
  unitId?: string;
  troop: TroopId;
  cell: CellId;
  cause: "hp" | "morale";
}

export interface SubRecord {
  ours: boolean;
  cell: CellId;
  inTroop: TroopId;
  inUnit?: string;
  outUnit?: string;
}

export interface RoundRecord {
  round: number;
  outs: OutRecord[];
  subs: SubRecord[];
  /** 아군이 맞은 우회 사격 수와, 그 사격이 나온 레인(같은 레인에 아군이 없던 레인). */
  bypassed: number;
  bypassLanes: number[];
  /** 이 라운드에 쓴 권능(T122). 적은 권능이 없다. */
  powers: PowerUse[];
}

export type ReviewNote =
  | { kind: "duelWing"; wing: Wing; lanes: [number, number]; lost: number; total: number }
  | { kind: "firstOut"; cell: CellId; round: number }
  | { kind: "openLane"; lane: number; hits: number };

/** 두 확인할 곳이 같은 자리인가. 횟수와 라운드는 보지 않는다(T157). */
export function sameNote(a: ReviewNote, b: ReviewNote): boolean {
  if (a.kind === "duelWing") return b.kind === "duelWing" && a.wing === b.wing;
  if (a.kind === "firstOut") return b.kind === "firstOut" && a.cell === b.cell;
  return b.kind === "openLane" && a.lane === b.lane;
}

export interface BattleReview {
  /** 결투가 난 구역만. */
  wings: WingDuels[];
  /** 첫 이탈 라운드의 아군 부대 모두. 같은 라운드 안의 앞뒤는 규칙에 없어 매기지 않는다. */
  firstOut?: { round: number; units: OutRecord[] };
  /** 권능·이탈·교체·우회 사격이 있던 라운드만. */
  rounds: RoundRecord[];
  notes: ReviewNote[];
}

function laneOf(cell: CellId): number {
  return Number(cell.slice(1));
}

/** 하이브리드 레인은 좌익과 우익, 나머지는 중앙이다(balance.grid). */
export function wingOf(lane: number, hybridLanes: readonly number[], lanes: number): Wing {
  if (!hybridLanes.includes(lane)) return "center";
  return lane * 2 < lanes + 1 ? "left" : "right";
}

function duelRecord(
  e: Extract<BattleEvent, { t: "duel" }>,
  playerSide: Side,
  byId: ReadonlyMap<string, BattleUnit>,
): DuelRecord {
  const a = playerSide === "a";
  const last = e.exchanges[e.exchanges.length - 1];
  const ourUnit = a ? e.a : e.b;
  const winner = e.result === "draw" ? undefined : e.result === "aWin" ? "a" : "b";
  return {
    cell: e.cell,
    result: winner === undefined ? "draw" : winner === playerSide ? "won" : "lost",
    rout: e.rout,
    ourUnit,
    ourTroop: byId.get(ourUnit)!.troop,
    enemyTroop: byId.get(a ? e.b : e.a)!.troop,
    // 「기만」이면 겨루지 않아 둘 다 그대로다.
    ourLeft: (a ? last?.aHp : last?.bHp) ?? DUEL_BAR,
    enemyLeft: (a ? last?.bHp : last?.aHp) ?? DUEL_BAR,
    ...(e.deceived === undefined ? {} : { deceived: true as const }),
  };
}

export function battleReview(session: BattleSession, playerSide: Side): BattleReview {
  const grid = session.balance.grid;
  const byId = new Map(session.units.map((u) => [u.id, u]));
  const wing = (lane: number) => wingOf(lane, grid.hybridLanes, grid.lanes);
  const wingLanes = (w: Wing): [number, number] => {
    const own = Array.from({ length: grid.lanes }, (_, i) => i + 1).filter((l) => wing(l) === w);
    return [own[0]!, own[own.length - 1]!];
  };

  const duels: DuelRecord[] = [];
  const rounds = new Map<number, RoundRecord>();
  const at = (round: number): RoundRecord => {
    let r = rounds.get(round);
    if (r === undefined) {
      r = { round, outs: [], subs: [], bypassed: 0, bypassLanes: [], powers: [] };
      rounds.set(round, r);
    }
    return r;
  };
  const openHits = new Map<number, number>();

  for (const e of session.events) {
    if (e.t === "duel") {
      duels.push(duelRecord(e, playerSide, byId));
    } else if (e.t === "out") {
      const u = byId.get(e.unit)!;
      const ours = u.side === playerSide;
      at(e.round).outs.push({
        ours,
        ...(ours ? { unitId: u.id } : {}),
        troop: u.troop,
        cell: u.cell,
        cause: e.cause,
      });
    } else if (e.t === "sub") {
      const ours = e.side === playerSide;
      at(e.round).subs.push({
        ours,
        cell: e.cell,
        inTroop: byId.get(e.inUnit)!.troop,
        ...(ours ? { inUnit: e.inUnit } : {}),
        ...(ours && e.outUnit !== undefined ? { outUnit: e.outUnit } : {}),
      });
    } else if (e.t === "hit" && e.bypass && byId.get(e.dst)!.side === playerSide) {
      const lane = laneOf(byId.get(e.src)!.cell);
      const r = at(e.round);
      r.bypassed += 1;
      if (!r.bypassLanes.includes(lane)) r.bypassLanes.push(lane);
      openHits.set(lane, (openHits.get(lane) ?? 0) + 1);
    }
  }
  for (const p of session.powersUsed) {
    // 「기만」(0라운드)은 결투 줄에 적는다.
    if (p.side === playerSide && p.round > 0) at(p.round).powers.push(p);
  }
  for (const r of rounds.values()) r.bypassLanes.sort((x, y) => x - y);

  const wings = WINGS.map((w): WingDuels => {
    const own = duels.filter((d) => wing(laneOf(d.cell)) === w);
    const count = (result: DuelRecord["result"]) => own.filter((d) => d.result === result).length;
    return {
      wing: w,
      lanes: wingLanes(w),
      won: count("won"),
      lost: count("lost"),
      draw: count("draw"),
      duels: own,
    };
  }).filter((w) => w.duels.length > 0);

  const log = [...rounds.values()].sort((x, y) => x.round - y.round);
  const first = log.find((r) => r.outs.some((o) => o.ours));
  const firstOut =
    first === undefined
      ? undefined
      : { round: first.round, units: first.outs.filter((o) => o.ours) };

  return {
    wings,
    ...(firstOut === undefined ? {} : { firstOut }),
    rounds: log,
    notes: notes(wings, firstOut, openHits),
  };
}

/** 확인할 곳: 진 결투가 가장 많은 구역, 처음 이탈한 칸, 우회 사격이 가장 많이 나온 레인. 하나씩만. */
function notes(
  wings: readonly WingDuels[],
  firstOut: BattleReview["firstOut"],
  openHits: ReadonlyMap<number, number>,
): ReviewNote[] {
  const out: ReviewNote[] = [];
  const worst = [...wings].sort((x, y) => y.lost - x.lost)[0];
  if (worst !== undefined && worst.lost > 0) {
    out.push({
      kind: "duelWing",
      wing: worst.wing,
      lanes: worst.lanes,
      lost: worst.lost,
      total: worst.duels.length,
    });
  }
  if (firstOut !== undefined) {
    out.push({ kind: "firstOut", cell: firstOut.units[0]!.cell, round: firstOut.round });
  }
  const open = [...openHits].sort((x, y) => y[1] - x[1] || x[0] - y[0])[0];
  if (open !== undefined) out.push({ kind: "openLane", lane: open[0], hits: open[1] });
  return out;
}
