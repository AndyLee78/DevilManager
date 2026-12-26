import type { Content } from "@content/schema";
import { isWary } from "./intel";
import type { GameState } from "./types";
import { unrestOutlook } from "./vassal";

/**
 * 위협도(기획서 21.1절, Q-053). 0~100. 정복이 올리고 해마다 봄에 준다.
 *
 * 봄의 순서: 줄어듦 → 속국이 한 해 내내 잠잠했으면 더 줄어듦 → 가진 땅의 바닥까지 올림.
 * 바닥은 봄에만 맞춘다. 그래서 바닥보다 낮은 옛 세이브도 연 직후에는 그대로다.
 */

const MAX = 100;
const SEASONS = 4;

function clamp(v: number): number {
  return Math.max(0, Math.min(MAX, v));
}

/** 위협도를 올리거나 내린다. state를 직접 바꾼다. */
export function addThreat(state: GameState, amount: number): void {
  state.lord.threat = clamp(state.lord.threat + amount);
}

/** 가진 땅의 바닥: 멸망 영지와 속국의 수로 정한다. */
export function threatFloor(state: Pick<GameState, "territories">, content: Content): number {
  const f = content.campaign.threat.floor;
  let sum = 0;
  for (const t of Object.values(state.territories)) {
    sum += t.status === "vassal" ? f.vassal : f.ruin;
  }
  return clamp(sum);
}

function calmNow(unrests: readonly number[], content: Content): boolean {
  if (unrests.length === 0) return false;
  const avg = unrests.reduce((a, b) => a + b, 0) / unrests.length;
  return avg < content.campaign.threat.calm.unrestBelow;
}

function vassalIds(state: GameState): string[] {
  return Object.values(state.territories)
    .filter((t) => t.status === "vassal")
    .map((t) => t.kingdomId);
}

/** 계절 끝, 불만 판정 다음: 속국 불만의 평균이 낮았던 계절을 센다. state를 직접 바꾼다. */
export function markCalmSeason(state: GameState, content: Content): void {
  const unrests = vassalIds(state).map((id) => state.territories[id]!.unrest ?? 0);
  if (calmNow(unrests, content)) state.lord.calmSeasons = (state.lord.calmSeasons ?? 0) + 1;
}

function springThreat(state: GameState, calm: boolean, content: Content): number {
  const t = content.campaign.threat;
  const eased = state.lord.threat - t.yearlyDecay - (calm ? t.calm.amount : 0);
  return Math.max(threatFloor(state, content), clamp(eased));
}

/** 해마다 봄. state를 직접 바꾼다. */
export function settleThreat(state: GameState, content: Content): void {
  const calm = (state.lord.calmSeasons ?? 0) >= SEASONS;
  state.lord.threat = springThreat(state, calm, content);
  delete state.lord.calmSeasons;
}

export interface ThreatOutlook {
  now: number;
  /** 지금대로 봄을 맞을 때의 값. 그사이의 점령과 반란은 넣지 않는다. */
  next: number;
  decay: number;
  /** 속국이 한 해 내내 잠잠해서 더 줄어드는 몫. 올해 이미 놓쳤으면 0. */
  calm: number;
  floor: number;
  wary: boolean;
}

/** 본부에 보이는 위협도의 내역. */
export function threatOutlook(state: GameState, content: Content): ThreatOutlook {
  const t = content.campaign.threat;
  const unrests = vassalIds(state).map((id) => unrestOutlook(state, id, content).next);
  const calm = (state.lord.calmSeasons ?? 0) >= state.clock.season && calmNow(unrests, content);
  return {
    now: state.lord.threat,
    next: springThreat(state, calm, content),
    decay: t.yearlyDecay,
    calm: calm ? t.calm.amount : 0,
    floor: threatFloor(state, content),
    wary: isWary(state.lord, content),
  };
}
