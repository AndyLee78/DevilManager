import type { BattleSession, Side, Substitution } from "@engine/battle/types";
import { substitutionAdvice, type SubstitutionAdvice } from "@game/substitutionAdvice";
import { unitsAt, type BattleTimeline, type UnitSnapshot } from "@render/battle/timeline";

/**
 * 지금 화면에 재생된 순간으로 만든 참모의 제안(T93). 세션은 이미 이 라운드의 끝이라 부대는 화면에서 읽는다.
 * 이번 장면에 들어오기로 되어 있으나 아직 들어오지 않은 부대와, 아직 쓰러지는 중인 부대는 서 있는 것으로 본다.
 */
export function battleAdvice({
  session,
  playerSide,
  displayUnits,
  timeline,
  timeMs,
  pendingSubs,
  dismissed,
  keep,
}: {
  session: BattleSession;
  playerSide: Side;
  displayUnits: UnitSnapshot[];
  timeline: BattleTimeline | null;
  timeMs: number;
  pendingSubs: readonly Substitution[];
  dismissed: readonly string[];
  keep?: string | undefined;
}): SubstitutionAdvice | undefined {
  const enemySide: Side = playerSide === "a" ? "b" : "a";
  const standing = new Set(
    (timeline?.cues ?? []).flatMap((c) => {
      if (c.kind === "sub" && c.at > timeMs) return [c.inUnit];
      return c.kind === "out" && c.at + c.dur > timeMs ? [c.unitId] : [];
    }),
  );
  return substitutionAdvice({
    // 화면 진영(플레이어가 a)을 엔진 진영으로 되돌린다.
    units: unitsAt(displayUnits, timeline, timeMs).map((u) => ({
      ...u,
      side: u.side === "a" ? playerSide : enemySide,
      alive: u.alive || standing.has(u.id),
    })),
    session,
    side: playerSide,
    pending: pendingSubs,
    dismissed: new Set(dismissed),
    keep,
  });
}
