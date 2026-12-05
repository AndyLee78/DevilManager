import { describe, expect, it } from "vitest";
import { createRng } from "@engine/rng";

function take(rng: ReturnType<typeof createRng>, count: number): number[] {
  return Array.from({ length: count }, () => rng.next());
}

describe("시드 난수", () => {
  it("같은 시드는 같은 수열을 낸다", () => {
    expect(take(createRng(7), 1000)).toEqual(take(createRng(7), 1000));
  });

  it("getState로 만든 Rng는 그 지점부터 같은 수열을 낸다", () => {
    const original = createRng(7);
    take(original, 10);
    original.normal(1, 0.12);
    const restored = createRng(original.getState());

    expect(take(restored, 50)).toEqual(take(original, 50));
  });

  it("next 10만 개의 평균은 0.5 근처이고 normal의 표준편차는 0.12 근처다", () => {
    const rng = createRng(20261205);
    let sum = 0;
    for (let index = 0; index < 100_000; index += 1) {
      const value = rng.next();
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
      sum += value;
    }
    expect(sum / 100_000).toBeGreaterThan(0.49);
    expect(sum / 100_000).toBeLessThan(0.51);

    const samples = Array.from({ length: 100_000 }, () => rng.normal(1, 0.12));
    const mean = samples.reduce((total, value) => total + value, 0) / samples.length;
    const variance =
      samples.reduce((total, value) => total + (value - mean) ** 2, 0) / (samples.length - 1);
    const deviation = Math.sqrt(variance);
    expect(deviation).toBeGreaterThan(0.115);
    expect(deviation).toBeLessThan(0.125);
  });

  it("fork는 라벨마다 다른 스트림이고 부모 수열을 바꾸지 않는다", () => {
    const parent = createRng(11);
    const untouched = createRng(11);
    const before = take(parent, 20);
    const forkX = parent.fork("x");
    const forkY = parent.fork("y");
    const after = take(parent, 20);

    expect(take(untouched, 20)).toEqual(before);
    expect(take(untouched, 20)).toEqual(after);
    expect(take(forkX, 100)).not.toEqual(take(forkY, 100));
  });
});
