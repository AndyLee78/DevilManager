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

  it("picks integer scale when it fits, otherwise shrinks", () => {
    expect(fitDisplayScale(1280, 720)).toBe(2);
    expect(fitDisplayScale(640, 360)).toBe(1);
    // 844×390 still fits 1×, so prefer integer 1 (cell height 34px < 44).
    expect(fitDisplayScale(844, 390)).toBe(1);
    expect(meetsMinTouch(1)).toBe(false);
    expect(cellScreenSize(1).h).toBeLessThan(44);
    // Smaller than 1× logical: shrink fractionally.
    expect(fitDisplayScale(480, 270)).toBeCloseTo(0.75, 5);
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
