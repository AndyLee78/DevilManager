import { describe, expect, it } from "vitest";
import { loadAudio } from "@content/audio";
import { loopIn, planError, seamless, TAIL, type LoopPlan } from "../../tools/music/loop";
import tracks from "../../tools/music/tracks.json";

/** T88: 곡을 끊김 없이 도는 파일로 다듬는다. */

const RATE = 1000;
const plan: LoopPlan = { from: 0.5, start: 2, end: 6, fade: 0.5 };
/** 주기가 1초라 4초 뒤가 같은 소리다. */
const wave = Float32Array.from({ length: 8 * RATE }, (_, i) => Math.sin((2 * Math.PI * i) / RATE));

describe("반복부 다듬기", () => {
  it("끝에서 시작으로 뛰어도 원본이 이어지는 것과 같다", () => {
    const noise = Float32Array.from({ length: 8 * RATE }, (_, i) => Math.sin(i * i * 0.013));
    const out = seamless(noise, plan, RATE);
    const { start, end } = loopIn(plan);
    expect([start, end]).toEqual([1.5, 5.5]);
    // 이음매 직전은 원본에서 반복부 바로 앞의 소리다.
    expect(out[end * RATE - 1]).toBeCloseTo(noise[plan.start * RATE - 1]!, 2);
    expect(out[start * RATE]).toBe(noise[plan.start * RATE]);
    // 겹치기 전까지는 원본 그대로다.
    expect(out.slice(0, 5000)).toEqual(noise.slice(500, 5500));
  });

  it("반복부 뒤에 시작 부분을 덧붙여 파일 끝이 이음매에 닿지 않는다", () => {
    const out = seamless(wave, plan, RATE);
    expect(out).toHaveLength((5.5 + TAIL) * RATE);
    expect(out.slice(5500)).toEqual(wave.slice(2000, 2000 + TAIL * RATE));
  });

  it("맞지 않는 시각을 알린다", () => {
    expect(planError(plan, 8)).toBeUndefined();
    expect(planError({ ...plan, start: 0.8 }, 8)).toBeDefined();
    expect(planError({ ...plan, end: 2.4 }, 8)).toBeDefined();
    expect(planError(plan, 5)).toBeDefined();
  });

  it("다듬을 곡은 목록에 있고, 게임에 넣은 곡의 반복 지점은 계획과 같다", () => {
    const sounds = loadAudio().sounds as Record<string, { ready: boolean; loop?: object }>;
    for (const [id, track] of Object.entries(tracks)) {
      expect(sounds[id], id).toBeDefined();
      if (!sounds[id]!.ready) continue;
      const loop = sounds[id]!.loop as { start: number; end: number };
      expect(loop.start, id).toBeCloseTo(loopIn(track).start, 3);
      expect(loop.end, id).toBeCloseTo(loopIn(track).end, 3);
    }
  });
});
