import { FIELD_BOTTOM, LANE_H, LOGICAL_H, LOGICAL_W, MID_X, TOP } from "@render/layout";
import { GROUND_BASE, GROUND_SKY } from "@render/palette";

/** Deterministic battlefield backdrop matching battle-sample.html. */
export function bakeGroundCanvas(): HTMLCanvasElement {
  const ground = document.createElement("canvas");
  ground.width = LOGICAL_W;
  ground.height = LOGICAL_H;
  const g = ground.getContext("2d");
  if (g === null) {
    throw new Error("2d context unavailable");
  }

  g.fillStyle = GROUND_BASE;
  g.fillRect(0, 0, LOGICAL_W, LOGICAL_H);

  g.fillStyle = GROUND_SKY;
  g.fillRect(0, 0, LOGICAL_W, TOP);
  for (let x = 0; x < LOGICAL_W; x++) {
    const h = 8 + Math.round(6 * Math.sin(x * 0.031) + 4 * Math.sin(x * 0.083 + 1));
    g.fillStyle = "#1e1630";
    g.fillRect(x, TOP - h, 1, h);
  }

  let seed = 7;
  const rnd = (): number => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed / 0x7fffffff;
  };

  for (let l = 1; l <= 7; l++) {
    const y0 = TOP + (l - 1) * LANE_H;
    g.fillStyle = l % 2 === 1 ? "#1d2218" : "#1a1f16";
    g.fillRect(0, y0, LOGICAL_W, LANE_H);
    for (let y = y0; y < y0 + LANE_H; y++) {
      for (let x = 0; x < LOGICAL_W; x++) {
        if (((x + y) & 1) === 0 && rnd() < 0.18) {
          g.fillStyle = "#262c1e";
          g.fillRect(x, y, 1, 1);
        }
      }
    }
    for (let i = 0; i < 40; i++) {
      const x = Math.floor(rnd() * LOGICAL_W);
      const y = y0 + 4 + Math.floor(rnd() * (LANE_H - 8));
      g.fillStyle = "#34402a";
      g.fillRect(x, y, 1, 2);
      g.fillRect(x + 2, y + 1, 1, 1);
    }
    g.fillStyle = "#12150e";
    g.fillRect(0, y0 + LANE_H - 1, LOGICAL_W, 1);
  }

  for (let y = TOP; y < FIELD_BOTTOM; y += 4) {
    g.fillStyle = "#3a3324";
    g.fillRect(MID_X, y, 1, 2);
  }

  return ground;
}
