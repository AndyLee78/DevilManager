import { frontLanes, hpSum, countAlive, routLimits, standingOutcome } from "@engine/battle/outcome";
import type { BattleSession, EndReason, Side } from "@engine/battle/types";
import type { UnitSnapshot } from "@render/battle/timeline";
import { parseCell } from "@render/layout";
import { WINGS, wingOf, type Wing } from "./battleReview";

/**
 * 전황판(T90): 지금 이기고 있는지를 승패 규칙 그대로 보여 준다.
 * - 화면에 재생된 순간의 부대만 센다. 세션의 부대를 넣으면 이 라운드의 결과가 미리 새어 나간다.
 * - 판정은 엔진의 규칙을 그대로 부른다. 앞날을 예측하지 않는다.
 */

/** 구역의 체력 몫이 이만큼 앞서면 우세, 뒤지면 열세다(기획서 13.5절). 그 사이는 접전. */
export const WING_AHEAD = 0.6;

export type WingState = "ahead" | "even" | "behind" | "noAlly" | "noEnemy" | "empty";

/** 앞이 아군, 뒤가 적군. */
export interface Pair {
  ours: number;
  theirs: number;
}

export interface WingBoard {
  wing: Wing;
  state: WingState;
  hp: Pair;
  front: Pair;
}

export interface BattleBoard {
  units: Pair;
  /** 앞으로 몇 부대를 더 잃으면 패주하는가. 0이면 이미 패주다. */
  toRout: Pair;
  front: Pair;
  hp: Pair;
  wings: WingBoard[];
  verdict: { win: boolean; reason: EndReason };
  gate?: { hp: number; max: number };
  /** 적 우두머리의 남은 체력 비율. */
  boss?: number;
}

export function wingState(hp: Pair): WingState {
  const total = hp.ours + hp.theirs;
  if (total === 0) return "empty";
  if (hp.ours === 0) return "noAlly";
  if (hp.theirs === 0) return "noEnemy";
  const share = hp.ours / total;
  if (share >= WING_AHEAD) return "ahead";
  return share <= 1 - WING_AHEAD ? "behind" : "even";
}

export function battleBoard({
  units: shown,
  gateHp,
  session,
  playerSide,
}: {
  /** 화면 진영(플레이어가 a)의 부대. */
  units: readonly UnitSnapshot[];
  gateHp: number | undefined;
  session: BattleSession;
  playerSide: Side;
}): BattleBoard {
  const enemySide: Side = playerSide === "a" ? "b" : "a";
  // 판정에는 공격·수비가 걸리므로 엔진의 진영으로 되돌린다.
  const units = shown.map((u) => ({ ...u, side: u.side === "a" ? playerSide : enemySide }));
  const { grid } = session.balance;
  const limits = routLimits(session.input, session.balance);
  const pair = (of: (side: Side) => number): Pair => ({
    ours: of(playerSide),
    theirs: of(enemySide),
  });
  const alive = countAlive(units);
  const siege =
    session.siege === undefined || gateHp === undefined ? undefined : { ...session.siege, gateHp };
  const bossId = session.input[enemySide].bossUnitId;
  const decision = standingOutcome(
    units,
    session.balance,
    { a: session.input.a.bossUnitId, b: session.input.b.bossUnitId },
    siege,
    limits,
  );
  const boss = units.find((u) => u.id === bossId);

  return {
    units: pair((s) => alive[s]),
    toRout: pair((s) => Math.max(0, alive[s] - limits[s])),
    front: pair((s) => frontLanes(units, s)),
    hp: pair((s) => hpSum(units, s)),
    wings: WINGS.map((wing) => {
      const own = units.filter(
        (u) => wingOf(parseCell(u.cell).lane, grid.hybridLanes, grid.lanes) === wing,
      );
      const hp = pair((s) => hpSum(own, s));
      return { wing, state: wingState(hp), hp, front: pair((s) => frontLanes(own, s)) };
    }),
    verdict: { win: decision.winner === playerSide, reason: decision.reason },
    ...(siege === undefined
      ? {}
      : { gate: { hp: siege.gateHp, max: session.input.siege!.gateHp } }),
    ...(boss === undefined ? {} : { boss: boss.alive ? boss.hp / boss.maxHp : 0 }),
  };
}
