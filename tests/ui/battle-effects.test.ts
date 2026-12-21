import { describe, expect, it } from "vitest";
import {
  amountLabel,
  projectileAt,
  showsMoraleBar,
  TRAIL_DOTS,
  trailSteps,
} from "@render/battle/effects";

/** 전투 효과의 양과 사기 막대(6단계 T89에서 정한 안). */

const from = { x: 0, y: 100 };
const to = { x: 200, y: 60 };

describe("화살 꼬리", () => {
  it.each(["arc", "bypass", "line"] as const)(
    "%s 화살은 쏜 곳에서 떠나 맞는 곳에 닿는다",
    (style) => {
      const start = projectileAt(from, to, style, 1, 0);
      const end = projectileAt(from, to, style, 1, 1);
      expect(start).toEqual(from);
      expect(end.x).toBeCloseTo(to.x);
      expect(end.y).toBeCloseTo(to.y);
    },
  );

  it("꼬리는 지나온 길에만 있고 머리에서 멀수록 흐리다", () => {
    const steps = trailSteps(0.5);
    expect(steps).toHaveLength(TRAIL_DOTS + 1);
    expect(steps.at(-1)).toEqual({ u: 0.5, alpha: 1, head: true });
    for (let i = 1; i < steps.length; i++) {
      expect(steps[i]!.u).toBeGreaterThan(steps[i - 1]!.u);
      expect(steps[i]!.alpha).toBeGreaterThan(steps[i - 1]!.alpha);
    }
    expect(steps[0]!.alpha).toBeGreaterThan(0);
  });

  it("쏘는 순간에는 머리만 있다", () => {
    expect(trailSteps(0)).toEqual([{ u: 0, alpha: 1, head: true }]);
  });
});

describe("사기 막대", () => {
  it("사기가 절반 이하인 부대만 보인다", () => {
    expect(showsMoraleBar(0.77)).toBe(false);
    expect(showsMoraleBar(0.5)).toBe(true);
    expect(showsMoraleBar(0)).toBe(true);
  });
});

describe("피해와 치유 숫자", () => {
  it("소수점 없이 보인다", () => {
    expect(amountLabel("damageNum", 59.89238469922634)).toBe("60");
    expect(amountLabel("healNum", 44.54404860720198)).toBe("+45");
  });
});
