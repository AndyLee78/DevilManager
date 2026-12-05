import { describe, expect, it } from "vitest";
import {
  DISPLAY_SCALE,
  MID_X,
  TOP,
  LANE_H,
  cellAnchor,
  cellBounds,
  hitTestCell,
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

  it("keeps cell hit boxes at least 44px on the display scale", () => {
    const b = cellBounds("a", "F4");
    expect(b.w * DISPLAY_SCALE).toBeGreaterThanOrEqual(44);
    expect(b.h * DISPLAY_SCALE).toBeGreaterThanOrEqual(44);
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
