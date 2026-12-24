import { describe, expect, it } from "vitest";
import {
  COUPLE_STEP_MS,
  COUPLE_STILL,
  COUPLE_TIMES,
  COUPLE_W,
  coupleCurtains,
  coupleFigures,
  couplePose,
  coupleRoom,
} from "@render/art/couple";
import type { Raster } from "@render/art/raster";

/** 부부의 시간 장면(T103). */

/** 가로로 이어진 덩어리 수: 빈 세로줄로 나뉘는 그림자의 수다. */
function bodies(r: Raster): number {
  let n = 0;
  let inside = false;
  for (let x = 0; x < r.width; x++) {
    let filled = false;
    for (let y = 0; y < r.height; y++) if (r.data[(y * r.width + x) * 4 + 3] !== 0) filled = true;
    if (filled && !inside) n += 1;
    inside = filled;
  }
  return n;
}

describe("부부의 시간 장면", () => {
  it("떨어져 선 두 그림자가 하나로 합쳐진다", () => {
    expect(bodies(coupleFigures(couplePose(0)))).toBe(2);
    expect(bodies(coupleFigures(couplePose(COUPLE_TIMES.embrace[1])))).toBe(1);
    expect(bodies(coupleFigures(COUPLE_STILL))).toBe(1);
  });

  it("껴안으면 어깨 아래로 두 몸 사이에 틈이 없다", () => {
    const r = coupleFigures(COUPLE_STILL);
    // 두 사람의 중심은 x 152와 168이다. 배우자의 등 뒤로 늘어진 머리 끝의 틈은 세지 않는다.
    for (let y = 95; y < 160; y++) {
      for (let x = 152; x <= 168; x++) {
        expect(r.data[(y * r.width + x) * 4 + 3], `${x},${y}`).toBe(255);
      }
    }
  });

  it("껴안은 뒤에는 그림자가 더 움직이지 않고, 촛불이 꺼지고 커튼이 닫힌다", () => {
    const held = coupleFigures(couplePose(COUPLE_TIMES.embrace[1])).hash();
    for (let ms = COUPLE_TIMES.embrace[1]; ms <= COUPLE_TIMES.end; ms += COUPLE_STEP_MS) {
      expect(coupleFigures(couplePose(ms)).hash()).toBe(held);
    }
    expect(COUPLE_TIMES.candleOut).toBeGreaterThan(COUPLE_TIMES.embrace[1]);
    expect(couplePose(COUPLE_TIMES.candleOut).candle).toBe(false);
    const end = couplePose(COUPLE_TIMES.end);
    expect(end.curtain).toBe(1);
    expect(bodies(coupleCurtains(end.curtain))).toBe(1);
    expect(coupleCurtains(0).width).toBe(COUPLE_W);
  });

  it("같은 때면 같은 그림이고, 촛불이 꺼지면 방이 달라진다", () => {
    expect(coupleRoom(true).hash()).toBe(coupleRoom(true).hash());
    expect(coupleRoom(true).hash()).not.toBe(coupleRoom(false).hash());
    expect(coupleRoom(true).colorCount()).toBeLessThanOrEqual(16);
  });
});
