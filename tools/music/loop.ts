/** 곡을 끊김 없이 도는 파일로 다듬는다(소리 지침 5.1절). 시각은 모두 초다. */

export interface LoopPlan {
  /** 원본에서 버릴 앞부분의 끝. */
  from: number;
  /** 반복부. 원본의 시각. */
  start: number;
  end: number;
  /** 이음매에서 겹치는 길이. */
  fade: number;
}

/** 부호화가 끝을 건드려도 이음매가 상하지 않게 반복부 뒤에 덧붙이는 길이. */
export const TAIL = 0.25;

/** 다듬은 파일 안에서의 반복 시각. */
export function loopIn(plan: LoopPlan): { start: number; end: number } {
  return { start: plan.start - plan.from, end: plan.end - plan.from };
}

export function planError(plan: LoopPlan, seconds: number): string | undefined {
  if (plan.from < 0 || plan.start - plan.fade < plan.from) return "겹칠 앞부분이 모자란다";
  if (plan.end - plan.fade <= plan.start) return "반복부가 너무 짧다";
  if (plan.end > seconds) return "반복부가 곡보다 길다";
  return undefined;
}

/**
 * 한 채널을 다듬는다. 반복부의 끝 fade초를 반복부 시작 바로 앞의 소리로 넘긴다.
 * 그래서 끝에서 시작으로 뛰어도 원본이 이어지는 것과 같다. 두 소리의 세기 합은 그대로다.
 */
export function seamless(source: Float32Array, plan: LoopPlan, rate: number): Float32Array {
  const at = (t: number) => Math.round(t * rate);
  const [from, start, end, fade] = [at(plan.from), at(plan.start), at(plan.end), at(plan.fade)];
  const out = new Float32Array(end - from + at(TAIL));
  out.set(source.subarray(from, end));
  for (let i = 0; i < fade; i++) {
    const u = ((i + 0.5) / fade) * (Math.PI / 2);
    out[end - from - fade + i] =
      source[end - fade + i]! * Math.cos(u) + source[start - fade + i]! * Math.sin(u);
  }
  out.set(source.subarray(start, start + at(TAIL)), end - from);
  return out;
}
