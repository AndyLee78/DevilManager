import { describe, expect, it } from "vitest";
import {
  DISPLAY_SCALE,
  MID_X,
  TOP,
  LANE_H,
  cellAnchor,
  cellBounds,
  cellScreenSize,
  fitDisplayScale,
  hitTestCell,
  meetsMinTouch,
  moveFocus,
} from "@render/layout";

describe("render/layout", () => {
  it("matches battle-sample column and foot positions", () => {
    expect(cellAnchor("a", "F2")).toEqual({
      x: MID_X - 62,
      y: TOP + (2 - 1) * LANE_H + LANE_H - 6,
    });
    expect(cellAnchor("a", "B4")).toEqual({
      x: MID_X - 242,
      y: TOP + (4 - 1) * LANE_H + LANE_H - 6,
    });
    expect(cellAnchor("b", "F2")).toEqual({
      x: MID_X + 62,
      y: TOP + (2 - 1) * LANE_H + LANE_H - 6,
    });
    expect(cellAnchor("b", "M5")).toEqual({
      x: MID_X + 152,
      y: TOP + (5 - 1) * LANE_H + LANE_H - 6,
    });
  });

  it("keeps cell hit boxes at least 44px on the preferred display scale", () => {
    const b = cellBounds("a", "F4");
    expect(b.w * DISPLAY_SCALE).toBeGreaterThanOrEqual(44);
    expect(b.h * DISPLAY_SCALE).toBeGreaterThanOrEqual(44);
    expect(meetsMinTouch(DISPLAY_SCALE)).toBe(true);
  });

  it("picks integer scale when it fills enough, else fractional fit", () => {
    expect(fitDisplayScale(1280, 720)).toBe(2);
    expect(fitDisplayScale(640, 360)).toBe(1);
    // 844×390: 1× fills the height well → integer 1.
    expect(fitDisplayScale(844, 390)).toBe(1);
    expect(meetsMinTouch(1)).toBe(false);
    expect(cellScreenSize(1).h).toBeLessThan(44);
    // Integer 1 would cover <75% of fit≈1.91 → use fractional (tech design §9).
    expect(fitDisplayScale(1223, 884)).toBeCloseTo(1223 / 640, 5);
    // Smaller than 1× logical: shrink fractionally.
    expect(fitDisplayScale(480, 270)).toBeCloseTo(0.75, 5);
  });

  it("작업 지시서 T12의 세 화면 크기에서 배율 규칙을 따른다", () => {
    // 1366×768: fit≈2.13, 정수 2가 94%를 채운다 → 2.
    expect(fitDisplayScale(1366, 768)).toBe(2);
    // 1920×1080: fit=3 → 정수 3.
    expect(fitDisplayScale(1920, 1080)).toBe(3);
    // 844×390 휴대폰 가로: fit≈1.08, 정수 1이 92%를 채운다 → 1.
    expect(fitDisplayScale(844, 390)).toBe(1);
    // 정수 배율이 75%를 못 채우면 소수 배율: 1200×675는 fit=1.875, 정수 1은 53%.
    expect(fitDisplayScale(1200, 675)).toBeCloseTo(1.875, 5);
  });

  it("hit-tests the anchor cell", () => {
    const a = cellAnchor("a", "M3");
    expect(hitTestCell("a", a.x, a.y - 8)).toBe("M3");
  });

  it("moves focus toward the center for ally with ArrowRight", () => {
    expect(moveFocus("a", "B4", "ArrowRight")).toBe("M4");
    expect(moveFocus("a", "M4", "ArrowRight")).toBe("F4");
    expect(moveFocus("b", "B4", "ArrowLeft")).toBe("M4");
  });
});
