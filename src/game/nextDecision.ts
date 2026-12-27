import type { Content } from "@content/schema";
import { advanceWeek } from "./expedition";
import { openExpeditions } from "./expeditionRoster";
import { HEROES_ID } from "./heroParty";
import { COALITION_ID } from "./muster";
import type { Expedition, GameState, IntelReport } from "./types";

/**
 * 원정을 다음 결정까지 진행한다(T62, 개선 기획서 I-02).
 * advanceWeek의 「한 주 진행」을 한 주씩 되풀이할 뿐, 규칙과 난수는 손으로 누를 때와 같다.
 * 정찰, 전투, 회군, 공성, 계절 넘기기를 대신 고르지 않는다.
 * 공개 소식은 계절이 바뀔 때만 생기고 이 함수는 계절을 넘지 않으므로, 소식으로 멈추는 조건은 따로 없다.
 * 왕국의 숨은 편성 변화로는 멈추지 않는다.
 */

export type TripEvent =
  /** 정찰 리포트가 도착했다. */
  | { kind: "scout"; targetId: string; detected: boolean }
  /** 야전에 닿았다. */
  | { kind: "arrived"; targetId: string }
  /** 원정이 돌아왔다. */
  | { kind: "home"; targetId: string };

export type TripStop =
  | { reason: "events"; events: TripEvent[] }
  /** 다음 주가 계절을 넘긴다. fronts: 나가 있는 원정 수(다음 계절 결정이 그만큼 준다). */
  | { reason: "seasonEdge"; fronts: number }
  /** 이미 플레이어의 결정을 기다리는 원정이 있다. */
  | { reason: "waiting"; targetId: string }
  | { reason: "refused"; error: string };

export interface Trip {
  /** 마지막 유효 상태. 한 주도 흐르지 않았으면 받은 상태 그대로다. */
  state: GameState;
  weeks: number;
  stop: TripStop;
}

const WAITING: readonly Expedition["phase"][] = ["battle", "siege", "conquest"];

/** 새로 찍은 리포트인가. 등급만 낡은 것은 새 리포트가 아니다. */
function sameShot(a: IntelReport | undefined, b: IntelReport): boolean {
  return (
    a !== undefined &&
    a.takenLevel === b.takenLevel &&
    a.takenAt.year === b.takenAt.year &&
    a.takenAt.season === b.takenAt.season &&
    a.takenAt.week === b.takenAt.week
  );
}

function weekEvents(prev: GameState, next: GameState): TripEvent[] {
  const out: TripEvent[] = [];
  for (const r of Object.values(next.intel)) {
    if (!sameShot(prev.intel[r.kingdomId], r)) {
      out.push({ kind: "scout", targetId: r.kingdomId, detected: r.detected });
    }
  }
  const shot = next.coalition?.report;
  if (shot !== undefined && !sameShot(prev.coalition?.report, shot)) {
    out.push({ kind: "scout", targetId: COALITION_ID, detected: shot.detected });
  }
  const seen = next.heroRaid?.report;
  if (seen !== undefined && !sameShot(prev.heroRaid?.report, seen)) {
    out.push({ kind: "scout", targetId: HEROES_ID, detected: seen.detected });
  }
  for (const e of next.expeditions) {
    const was = prev.expeditions.find((x) => x.targetId === e.targetId && x.phase !== "done");
    if (was === undefined || was.phase === e.phase) continue;
    if (e.phase === "battle") out.push({ kind: "arrived", targetId: e.targetId });
    if (e.phase === "done") out.push({ kind: "home", targetId: e.targetId });
  }
  return out;
}

export function advanceToDecision(start: GameState, content: Content): Trip {
  let state = start;
  // 계절 끝에서 반드시 멈추므로 한 계절의 주 수를 넘지 않는다.
  for (let weeks = 0; ; weeks += 1) {
    const open = openExpeditions(state);
    const waiting = open.find((e) => WAITING.includes(e.phase));
    if (waiting !== undefined) {
      return { state, weeks, stop: { reason: "waiting", targetId: waiting.targetId } };
    }
    if (open.length > 0 && state.clock.week + 1 >= content.campaign.season.weeks) {
      return { state, weeks, stop: { reason: "seasonEdge", fronts: open.length } };
    }
    const r = advanceWeek(state, "continue", content);
    if (!r.ok) return { state, weeks, stop: { reason: "refused", error: r.error } };
    const events = weekEvents(state, r.state);
    state = r.state;
    if (events.length > 0) {
      return { state, weeks: weeks + 1, stop: { reason: "events", events } };
    }
  }
}
