import type { Side } from "@engine/battle/types";
import { bakeBackdropCanvas, type BackdropId } from "@render/art/backdrop";
import { parseHex } from "@render/art/raster";
import { H, W, blur, glow, makeCanvas, noise, polygon, rgba, type Ctx } from "@render/duel/gfx";
import { FIELD_BOTTOM, MID_X, TOP } from "@render/layout";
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

/** 배경 도트의 두 배 크기(1280×720)로 굽는다. 하늘과 땅의 경계, 전장의 아래 끝. */
const HORIZON = TOP * 2;
const FLOOR = FIELD_BOTTOM * 2;

/** 가운데는 짓밟힌 흙길, 바깥은 풀포기. 도트 하나가 2픽셀이라 배경의 도트와 크기가 같다. */
function trampled(g: Ctx): void {
  const { soil, grass: blades } = BATTLE_LIGHT.field;
  g.save();
  g.globalAlpha = 0.55;
  for (let i = 0; i < 620; i++) {
    const x = Math.floor(noise(i) * (W / 2));
    const y = TOP + 2 + Math.floor(noise(i + 0.5) * (FIELD_BOTTOM - TOP - 6));
    const worn = Math.abs(x - MID_X) < 50 + 30 * noise(i * 3);
    g.fillStyle = (worn ? soil : blades)[i % 3 === 0 ? 1 : 0];
    g.fillRect(x * 2, y * 2, worn ? 6 : 2, worn ? 2 : 6);
    if (!worn) g.fillRect(x * 2 + 4, y * 2 + 2, 2, 4);
  }
  g.restore();
}

/** 도트 배경에 땅빛, 웅덩이처럼 고인 빛, 먼 곳의 흐림과 안개 띠를 더한다. */
export function litBackdrop(place: BackdropId): HTMLCanvasElement {
  const look = BATTLE_LIGHT[place];
  const src = bakeBackdropCanvas(place);
  const [canvas, g] = makeCanvas(W, H);
  g.drawImage(src, 0, 0, W, H);

  const ramp = (colors: readonly string[]) => {
    const fill = g.createLinearGradient(0, HORIZON, 0, H);
    colors.forEach((c, i) => {
      fill.addColorStop(i / (colors.length - 1), c);
    });
    return fill;
  };
  g.save();
  g.globalCompositeOperation = "multiply";
  g.fillStyle = ramp(look.wash);
  g.fillRect(0, HORIZON, W, H - HORIZON);
  g.globalCompositeOperation = "lighter";
  g.fillStyle = ramp(look.lift);
  g.fillRect(0, HORIZON, W, H - HORIZON);
  g.restore();
  const [center, far, left, right] = look.pools;
  glow(g, 660, 340, 640, center, 0.24, 0.4);
  glow(g, 1090, 100, 480, far, 0.26, 0.55);
  glow(g, 40, 340, 460, left, 0.26, 0.8);
  glow(g, 1240, 380, 420, right, 0.2, 0.8);
  if (place === "field") trampled(g);

  // 먼 곳은 초점이 나간 듯 흐리다. 땅과 부대는 도트 그대로 또렷하다.
  const [sky, q] = makeCanvas(W, HORIZON + 60);
  q.drawImage(canvas, 0, 0);
  g.drawImage(blur(sky, 1), 0, 0, W, HORIZON - 6, 0, 0, W, HORIZON - 6);
  if (place === "field") {
    // 달과 먼 성의 불빛(backdrop.ts의 자리)
    glow(g, 1097, 20, 130, look.sky, 0.8);
    glow(g, 1097, 20, 420, look.pools[1], 0.5, 0.3);
    glow(g, 230, 78, 330, look.lamp, 0.4, 0.16);
  }
  const haze = g.createLinearGradient(0, HORIZON - 40, 0, HORIZON + 80);
  haze.addColorStop(0, rgba(look.haze, 0));
  haze.addColorStop(0.46, rgba(look.haze, 0.3));
  haze.addColorStop(1, rgba(look.haze, 0));
  g.fillStyle = haze;
  g.fillRect(0, HORIZON - 40, W, 120);
  return canvas;
}

function grass(g: Ctx, dark: string, light: string): void {
  for (let i = 0; i < 230; i++) {
    const x = noise(i * 1.7) * W;
    const edge = Math.abs(x / W - 0.5) * 2;
    const h = (18 + noise(i * 2.3) * 60) * (0.45 + edge);
    g.strokeStyle = i % 5 === 0 ? light : dark;
    g.lineWidth = 3 + noise(i) * 5;
    g.beginPath();
    g.moveTo(x, H);
    g.quadraticCurveTo(x + 4, H - h * 0.6, x + (noise(i * 5) - 0.5) * 44, H - h);
    g.stroke();
  }
}

/** 무너진 돌. 가운데는 낮다. */
function rubble(g: Ctx, dark: string, light: string): void {
  for (const [x, w, h] of [
    [0, 130, 110],
    [150, 80, 56],
    [560, 60, 22],
    [700, 90, 28],
    [1000, 90, 64],
    [1110, 170, 118],
  ] as const) {
    g.fillStyle = dark;
    g.fillRect(x, H - h, w, h);
    g.fillStyle = light;
    g.fillRect(x, H - h, w, 5);
  }
}

/** 공성의 말뚝 울타리. 가운데는 비운다. */
function stakes(g: Ctx, dark: string, light: string): void {
  for (let i = 0; i < 26; i++) {
    const x = i < 13 ? 10 + i * 30 : W - 10 - (i - 13) * 30;
    const h = 112 - (i % 13) * 6 + noise(i) * 14;
    const tilt = (noise(i * 3) - 0.5) * 16;
    g.fillStyle = i % 4 === 0 ? light : dark;
    polygon(g, [
      [x - 8, H],
      [x - 7 + tilt, H - h + 18],
      [x + tilt, H - h],
      [x + 7 + tilt, H - h + 18],
      [x + 8, H],
    ]);
    g.fill();
  }
}

const FRONT: Record<BackdropId, (g: Ctx, dark: string, light: string) => void> = {
  field: grass,
  dungeon: rubble,
  siege: stakes,
  defense: stakes,
};

/** 눈앞을 가리는 흐린 물건과 어두워지는 가장자리. 전장의 레인 아래에만 물건을 둔다. */
export function litFront(place: BackdropId): HTMLCanvasElement {
  const look = BATTLE_LIGHT[place];
  const [things, q] = makeCanvas(W, H);
  FRONT[place](q, look.front[0], look.front[1]);
  q.fillStyle = look.front[0];
  q.fillRect(0, H - 12, W, 12);
  const [canvas, g] = makeCanvas(W, H);
  g.drawImage(blur(things, 2), 0, FLOOR, W, H - FLOOR, 0, FLOOR, W, H - FLOOR);
  const shade = g.createRadialGradient(W / 2, H / 2, H * 0.45, W / 2, H / 2, W * 0.62);
  shade.addColorStop(0, rgba(look.ink, 0));
  shade.addColorStop(1, rgba(look.ink, 0.6));
  g.fillStyle = shade;
  g.fillRect(0, 0, W, H);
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
