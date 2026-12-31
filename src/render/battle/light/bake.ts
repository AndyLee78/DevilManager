import type { Side } from "@engine/battle/types";
import { backdropPoint, bakeBackdropCanvas, type BackdropId } from "@render/art/backdrop";
import { parseHex } from "@render/art/raster";
import { H, W, blur, glow, makeCanvas, noise, polygon, rgba, type Ctx } from "@render/duel/gfx";
import { TOP, WIDE, fieldBottom, type BoardLayout } from "@render/layout";
import { BATTLE_LIGHT, STRIKE_LIGHT } from "@render/palette";

/** 일반 전투의 조명(T96) 가운데 미리 구워 두는 것: 병사 그림의 가장자리 빛, 배경, 앞 가림. */

export interface RimLight {
  sky: string;
  side: string;
  /** 빛이 닿는 옆. 두 군대는 저마다 등 뒤에서 빛을 받는다. */
  from: "left" | "right";
  /** 맞는 순간의 불빛. 부딪힌 쪽(from의 반대)이 밝아진다. */
  hit?: string;
}

export function rimLight(place: BackdropId, side: Side, struck: boolean): RimLight {
  const look = BATTLE_LIGHT[place];
  return {
    sky: look.sky,
    side: side === "a" ? look.sideA : look.sideB,
    from: side === "a" ? "left" : "right",
    ...(struck ? { hit: STRIKE_LIGHT.spark } : {}),
  };
}

/**
 * 병사 그림에 가장자리 빛을 더한 새 픽셀. 맨 바깥(외곽선)은 옅게, 그 안쪽 한 줄은 뚜렷하게 밝힌다.
 * 몸 안쪽과 투명한 곳, 실루엣은 바뀌지 않는다.
 */
export function litPixels(
  src: Uint8ClampedArray,
  w: number,
  h: number,
  light: RimLight,
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(src);
  const solid = (x: number, y: number) =>
    x >= 0 && y >= 0 && x < w && y < h && src[(y * w + x) * 4 + 3]! > 0;
  const back = light.from === "left" ? -1 : 1;
  const lamps: { dx: number; dy: number; color: readonly number[]; k: number }[] = [
    { dx: 0, dy: -1, color: parseHex(light.sky), k: 0.5 },
    { dx: back, dy: 0, color: parseHex(light.side), k: 0.55 },
  ];
  if (light.hit !== undefined) {
    lamps.push({ dx: -back, dy: 0, color: parseHex(light.hit), k: 0.9 });
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!solid(x, y)) continue;
      const i = (y * w + x) * 4;
      for (const { dx, dy, color, k } of lamps) {
        const edge = !solid(x + dx, y + dy) ? 0.45 : !solid(x + dx * 2, y + dy * 2) ? 1 : 0;
        for (let c = 0; c < 3; c++) out[i + c] = out[i + c]! + color[c]! * edge * k;
      }
    }
  }
  return out;
}

export function litCanvas(src: HTMLCanvasElement, light: RimLight): HTMLCanvasElement {
  const [canvas, g] = makeCanvas(src.width, src.height);
  g.drawImage(src, 0, 0);
  const image = g.getImageData(0, 0, src.width, src.height);
  image.data.set(litPixels(image.data, src.width, src.height, light));
  g.putImageData(image, 0, 0);
  return canvas;
}

/** 배경 도트의 두 배 크기로 굽는다(넓은 전장은 1280×720). 하늘과 땅의 경계. */
const HORIZON = TOP * 2;

/** 가운데는 짓밟힌 흙길, 바깥은 풀포기. 도트 하나가 2픽셀이라 배경의 도트와 크기가 같다. */
function trampled(g: Ctx, layout: BoardLayout): void {
  const { soil, grass: blades } = BATTLE_LIGHT.field;
  g.save();
  g.globalAlpha = 0.55;
  const count = Math.round((620 * layout.w * layout.h) / (WIDE.w * WIDE.h));
  for (let i = 0; i < count; i++) {
    const x = Math.floor(noise(i) * layout.w);
    const y = TOP + 2 + Math.floor(noise(i + 0.5) * (fieldBottom(layout) - TOP - 6));
    const worn = Math.abs(x - layout.midX) < 50 + 30 * noise(i * 3);
    g.fillStyle = (worn ? soil : blades)[i % 3 === 0 ? 1 : 0];
    g.fillRect(x * 2, y * 2, worn ? 6 : 2, worn ? 2 : 6);
    if (!worn) g.fillRect(x * 2 + 4, y * 2 + 2, 2, 4);
  }
  g.restore();
}

/** 도트 배경에 땅빛, 웅덩이처럼 고인 빛, 먼 곳의 흐림과 안개 띠를 더한다. */
export function litBackdrop(place: BackdropId, layout: BoardLayout = WIDE): HTMLCanvasElement {
  const look = BATTLE_LIGHT[place];
  const src = bakeBackdropCanvas(place, layout.id);
  const [w, h] = [layout.w * 2, layout.h * 2];
  const [canvas, g] = makeCanvas(w, h);
  g.drawImage(src, 0, 0, w, h);

  const ramp = (colors: readonly string[]) => {
    const fill = g.createLinearGradient(0, HORIZON, 0, h);
    colors.forEach((c, i) => {
      fill.addColorStop(i / (colors.length - 1), c);
    });
    return fill;
  };
  g.save();
  g.globalCompositeOperation = "multiply";
  g.fillStyle = ramp(look.wash);
  g.fillRect(0, HORIZON, w, h - HORIZON);
  g.globalCompositeOperation = "lighter";
  g.fillStyle = ramp(look.lift);
  g.fillRect(0, HORIZON, w, h - HORIZON);
  g.restore();
  const [center, far, left, right] = look.pools;
  // 고인 빛은 전장의 모양에 맞춰 자리와 넓이를 줄인다.
  const [kx, ky] = [w / W, h / H];
  const pool = (x: number, y: number, r: number, color: string, alpha: number, squash: number) => {
    glow(g, x * kx, y * ky, r * Math.sqrt(kx * ky), color, alpha, squash);
  };
  pool(660, 340, 640, center, 0.24, 0.4);
  pool(1090, 100, 480, far, 0.26, 0.55);
  pool(40, 340, 460, left, 0.26, 0.8);
  pool(1240, 380, 420, right, 0.2, 0.8);
  if (place === "field") trampled(g, layout);

  // 먼 곳은 초점이 나간 듯 흐리다. 땅과 부대는 도트 그대로 또렷하다.
  const [sky, q] = makeCanvas(w, HORIZON + 60);
  q.drawImage(canvas, 0, 0);
  g.drawImage(blur(sky, 1), 0, 0, w, HORIZON - 6, 0, 0, w, HORIZON - 6);
  if (place === "field") {
    // 달과 먼 성의 불빛(backdrop.ts의 자리)
    const from = backdropPoint(place, layout, 0, 0).x * 2;
    glow(g, 1097 + from, 20, 130, look.sky, 0.8);
    glow(g, 1097 + from, 20, 420, look.pools[1], 0.5, 0.3);
    glow(g, 230 + from, 78, 330, look.lamp, 0.4, 0.16);
  }
  const haze = g.createLinearGradient(0, HORIZON - 40, 0, HORIZON + 80);
  haze.addColorStop(0, rgba(look.haze, 0));
  haze.addColorStop(0.46, rgba(look.haze, 0.3));
  haze.addColorStop(1, rgba(look.haze, 0));
  g.fillStyle = haze;
  g.fillRect(0, HORIZON - 40, w, 120);
  return canvas;
}

function grass(g: Ctx, dark: string, light: string, w: number, bottom: number): void {
  for (let i = 0; i < 230; i++) {
    const x = noise(i * 1.7) * w;
    const edge = Math.abs(x / w - 0.5) * 2;
    const h = (18 + noise(i * 2.3) * 60) * (0.45 + edge);
    g.strokeStyle = i % 5 === 0 ? light : dark;
    g.lineWidth = 3 + noise(i) * 5;
    g.beginPath();
    g.moveTo(x, bottom);
    g.quadraticCurveTo(x + 4, bottom - h * 0.6, x + (noise(i * 5) - 0.5) * 44, bottom - h);
    g.stroke();
  }
}

/** 무너진 돌. 가운데는 낮다. */
function rubble(g: Ctx, dark: string, light: string, width: number, bottom: number): void {
  for (const [x, w, h] of [
    [0, 130, 110],
    [150, 80, 56],
    [560, 60, 22],
    [700, 90, 28],
    [1000, 90, 64],
    [1110, 170, 118],
  ] as const) {
    const [left, wide] = [(x * width) / W, (w * width) / W];
    g.fillStyle = dark;
    g.fillRect(left, bottom - h, wide, h);
    g.fillStyle = light;
    g.fillRect(left, bottom - h, wide, 5);
  }
}

/** 공성의 말뚝 울타리. 가운데는 비운다. */
function stakes(g: Ctx, dark: string, light: string, w: number, bottom: number): void {
  for (let i = 0; i < 26; i++) {
    const x = ((i < 13 ? 10 + i * 30 : W - 10 - (i - 13) * 30) * w) / W;
    const h = 112 - (i % 13) * 6 + noise(i) * 14;
    const tilt = (noise(i * 3) - 0.5) * 16;
    g.fillStyle = i % 4 === 0 ? light : dark;
    polygon(g, [
      [x - 8, bottom],
      [x - 7 + tilt, bottom - h + 18],
      [x + tilt, bottom - h],
      [x + 7 + tilt, bottom - h + 18],
      [x + 8, bottom],
    ]);
    g.fill();
  }
}

const FRONT: Record<
  BackdropId,
  (g: Ctx, dark: string, light: string, w: number, bottom: number) => void
> = {
  field: grass,
  dungeon: rubble,
  siege: stakes,
  defense: stakes,
};

/** 눈앞을 가리는 흐린 물건과 어두워지는 가장자리. 전장의 레인 아래에만 물건을 둔다. */
export function litFront(place: BackdropId, layout: BoardLayout = WIDE): HTMLCanvasElement {
  const look = BATTLE_LIGHT[place];
  const [w, h, floor] = [layout.w * 2, layout.h * 2, fieldBottom(layout) * 2];
  const [things, q] = makeCanvas(w, h);
  FRONT[place](q, look.front[0], look.front[1], w, h);
  q.fillStyle = look.front[0];
  q.fillRect(0, h - 12, w, 12);
  const [canvas, g] = makeCanvas(w, h);
  g.drawImage(blur(things, 2), 0, floor, w, h - floor, 0, floor, w, h - floor);
  const shade = g.createRadialGradient(w / 2, h / 2, h * 0.45, w / 2, h / 2, w * 0.62);
  shade.addColorStop(0, rgba(look.ink, 0));
  shade.addColorStop(1, rgba(look.ink, 0.6));
  g.fillStyle = shade;
  g.fillRect(0, 0, w, h);
  return canvas;
}

/** 옆으로 이어 붙는 안개 한 장(논리 크기). */
export function fogCanvas(place: BackdropId, w: number, h: number): HTMLCanvasElement {
  const [canvas, g] = makeCanvas(w, h);
  for (let i = 0; i < 26; i++) {
    for (const wrap of [-w, 0, w]) {
      const y = h * (0.25 + noise(i * 3) * 0.5);
      glow(g, noise(i * 2) * w + wrap, y, 60 + noise(i) * 80, BATTLE_LIGHT[place].fog, 0.13, 0.3);
    }
  }
  return canvas;
}

/** 크기와 색을 바꿔 쓰는 흰 빛 한 장. */
export function glowCanvas(): HTMLCanvasElement {
  const [canvas, g] = makeCanvas(128, 128);
  glow(g, 64, 64, 64, "#ffffff", 1);
  return canvas;
}

/** 부대 발밑의 그림자 한 장. 병사마다 하나씩 겹친다. */
export function shadowCanvas(offsets: readonly number[], halfWidth: number): HTMLCanvasElement {
  const [canvas, g] = makeCanvas(128, 24);
  g.fillStyle = "#04030a";
  for (const x of offsets) {
    g.beginPath();
    g.ellipse(64 + x * 2, 12, halfWidth * 2, 6, 0, 0, Math.PI * 2);
    g.fill();
  }
  return canvas;
}
