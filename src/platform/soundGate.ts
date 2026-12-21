/**
 * 효과음을 울릴지 정하는 문(6단계 T86, 소리 지침 7절). 순수 함수다.
 * 같은 소리는 정한 간격 안에 두 번 울리지 않고, 동시에 정한 수를 넘지 않는다.
 */

export interface GateState {
  /** 소리 id → 마지막으로 울린 때(ms). */
  last: Readonly<Record<string, number>>;
  /** 울리고 있는 소리가 끝나는 때(ms). */
  ends: readonly number[];
}

export interface GateRules {
  sameGapMs: number;
  maxVoices: number;
}

export const GATE_OPEN: GateState = { last: {}, ends: [] };

/** 울려도 되면 새 상태를, 안 되면 null을 준다. */
export function admit(
  state: GateState,
  sound: { id: string; durationMs: number },
  now: number,
  rules: GateRules,
): GateState | null {
  const last = state.last[sound.id];
  if (last !== undefined && now - last < rules.sameGapMs) return null;
  const ends = state.ends.filter((end) => end > now);
  if (ends.length >= rules.maxVoices) return null;
  return {
    last: { ...state.last, [sound.id]: now },
    ends: [...ends, now + sound.durationMs],
  };
}
