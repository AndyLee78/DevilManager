import type { SfxId } from "./recipes";
import type { Measure } from "./synth";

/** 소리 지침 5.1절의 효과음 규격. */
export const SPEC = {
  /** 최대값(dBFS). */
  peak: -3,
  /** 첫 소리까지(초). */
  lead: 0.01,
  /** 길이(초): 전투와 경영, 화면. */
  seconds: { sfx: 1.5, ui: 0.5 },
} as const;

/** 규격을 벗어난 까닭. 맞으면 undefined. */
export function specError(id: SfxId, m: Measure): string | undefined {
  const limit = id.startsWith("sfx.ui.") ? SPEC.seconds.ui : SPEC.seconds.sfx;
  if (m.seconds > limit + 0.001) return `길이 ${m.seconds.toFixed(2)}초 > ${limit}초`;
  if (m.lead > SPEC.lead) return `앞 무음 ${(m.lead * 1000).toFixed(1)}ms`;
  if (m.peak > SPEC.peak) return `최대 ${m.peak.toFixed(1)}dBFS`;
  return undefined;
}
