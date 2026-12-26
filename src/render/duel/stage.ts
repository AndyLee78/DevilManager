import type { BackdropId } from "@render/art/backdrop";
import type { Coat } from "@render/art/flag";
import { FRAME_SIZE, frameCanvas } from "@render/art/frames";
import { dither } from "@render/art/raster";
import { FLAG_SIDE, STAGE_PAL } from "@render/palette";
import { H, blur, clamp, glow, makeCanvas, noise, polygon, rgba, type Ctx } from "./gfx";

/** 결투 무대의 층. 카메라가 움직여도 끝이 보이지 않게 화면보다 넓다. */
export const STAGE_W = 1500;
export const STAGE_OFF = 110;
/** 장수가 서는 땅의 높이. */
export const FLOOR_Y = 596;
const HORIZON = 448;
const DOT = 4;

export interface Stage {
  far: HTMLCanvasElement;
  crowd: HTMLCanvasElement;
  ground: HTMLCanvasElement;
  front: HTMLCanvasElement;
}

type Pal = (typeof STAGE_PAL)[BackdropId];

function skyFill(g: Ctx, P: Pal): void {
  const fill = g.createLinearGradient(0, 0, 0, 460);
  [0, 0.45, 0.8, 1].forEach((at, i) => {
    fill.addColorStop(at, P.sky[i]!);
  });
  g.fillStyle = fill;
  g.fillRect(0, 0, STAGE_W, H);
}

function moon(g: Ctx, P: Pal, r: number): void {
  glow(g, 800, 200, r * 5, P.moonGlow, 0.6);
  g.fillStyle = P.moon;
  g.beginPath();
  g.arc(800, 200, r, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = P.crater;
  for (const [x, y, k] of [
    [-0.36, -0.24, 0.21],
    [0.31, 0.31, 0.28],
    [0.18, -0.42, 0.12],
    [-0.24, 0.42, 0.14],
  ] as const) {
    g.beginPath();
    g.arc(800 + x * r, 200 + y * r, k * r, 0, Math.PI * 2);
    g.fill();
  }
}

function clouds(g: Ctx, P: Pal, alpha: number): void {
  for (let i = 0; i < 16; i++) {
    g.fillStyle = rgba(P.cloud[i % 2]!, alpha);
    g.beginPath();
    g.ellipse(
      noise(i * 11) * STAGE_W,
      90 + noise(i * 13) * 280,
      120 + noise(i) * 200,
      8 + noise(i * 2) * 14,
      0,
      0,
      Math.PI * 2,
    );
    g.fill();
  }
}

/** 총안이 있는 벽이나 탑. 좁은 것은 뾰족 지붕을 얹는다. */
function tower(g: Ctx, x: number, w: number, h: number): void {
  g.fillRect(x, 440 - h, w, h + 10);
  for (let k = 0; k < w; k += 14) g.fillRect(x + k, 432 - h, 8, 10);
  if (w >= 100) return;
  polygon(g, [
    [x - 4, 440 - h],
    [x + w / 2, 390 - h],
    [x + w + 4, 440 - h],
  ]);
  g.fill();
}

function drawFar(place: BackdropId): HTMLCanvasElement {
  if (place === "defense") {
    // 공성의 먼 배경을 뒤집는다: 왼쪽이 우리 성벽이다(T115).
    const [flipped, q] = makeCanvas(STAGE_W, H);
    q.translate(STAGE_W, 0);
    q.scale(-1, 1);
    q.drawImage(drawFar("siege"), 0, 0);
    return flipped;
  }
  const P = STAGE_PAL[place];
  const [canvas, g] = makeCanvas(STAGE_W, H);
  skyFill(g, P);
  if (place === "dungeon") {
    // 돌벽과 아치. 아치마다 안쪽이 어둡다.
    for (let y = 0; y < 440; y += 26) {
      for (let x = ((y / 26) % 2) * -34; x < STAGE_W; x += 68) {
        g.fillStyle = rgba(P.cloud[noise(x + y * 3) < 0.4 ? 1 : 0]!, 0.55);
        g.fillRect(x + 2, y + 2, 64, 22);
      }
    }
    g.fillStyle = P.keep;
    for (let x = 60; x < STAGE_W; x += 280) {
      g.beginPath();
      g.arc(x + 80, 220, 80, Math.PI, 0);
      g.fill();
      g.fillRect(x, 220, 160, 230);
    }
    g.fillStyle = P.ridge;
    for (let x = -20; x < STAGE_W; x += 280) {
      g.fillRect(x, 0, 60, 450);
      g.fillRect(x - 10, 96, 80, 16);
      g.fillRect(x - 10, 420, 80, 30);
    }
    return blur(canvas, 1);
  }
  g.fillStyle = "#d8dcff";
  for (let i = 0; i < 120; i++) {
    g.globalAlpha = (0.2 + 0.6 * noise(i)) * (place === "siege" ? 0.35 : 1);
    g.fillRect(noise(i * 3) * STAGE_W, noise(i * 7) * 260, 2, 2);
  }
  g.globalAlpha = 1;
  moon(g, P, place === "siege" ? 52 : 84);
  clouds(g, P, place === "siege" ? 0.7 : 0.4);
  g.fillStyle = P.ridge;
  const hills: [number, number][] = [[0, 480]];
  for (let x = 0; x <= STAGE_W; x += 20) {
    hills.push([x, 385 - 34 * Math.sin(x * 0.006 + 1) - 14 * Math.sin(x * 0.021)]);
  }
  polygon(g, [...hills, [STAGE_W, 480]]);
  g.fill();
  g.fillStyle = P.keep;
  if (place === "siege") {
    // 오른쪽은 적의 성벽, 왼쪽은 우리 천막.
    tower(g, 960, 600, 150);
    for (const x of [930, 1130, 1330]) tower(g, x, 90, 230);
    for (const [x, h] of [
      [190, 70],
      [300, 96],
      [420, 64],
      [540, 80],
    ] as const) {
      polygon(g, [
        [x - h, 444],
        [x, 444 - h],
        [x + h, 444],
      ]);
      g.fill();
      g.fillRect(x - 2, 420 - h, 4, 30);
    }
    g.fillStyle = P.window;
    for (const x of [970, 1010, 1170, 1210, 1370]) g.fillRect(x, 270, 6, 12);
    for (const x of [250, 480, 1060]) glow(g, x, 430, 120, P.window, 0.8, 0.8);
    return blur(canvas, 2);
  }
  for (const [x, w, h] of [
    [250, 300, 100],
    [230, 44, 180],
    [330, 60, 230],
    [450, 46, 170],
    [540, 40, 140],
    [390, 30, 260],
  ] as const) {
    tower(g, x, w, h);
  }
  g.fillStyle = P.window;
  for (const [x, y] of [
    [250, 300],
    [356, 260],
    [470, 310],
    [402, 220],
    [556, 330],
    [300, 372],
    [500, 380],
  ] as const) {
    g.fillRect(x, y, 6, 10);
  }
  return blur(canvas, 2);
}

/** 양쪽에서 지켜보는 군대. 전투 화면의 병사를 키워 흐리게 세운다. */
function drawCrowd(place: BackdropId, coat: Coat | undefined): HTMLCanvasElement {
  const [canvas, g] = makeCanvas(STAGE_W, H);
  const troops = ["shield", "shield", "archer", "cavalry", "priest"] as const;
  let i = 0;
  for (const [y, scale] of [
    [452, 3.4],
    [474, 4.2],
  ] as const) {
    const size = FRAME_SIZE * scale;
    for (let gx = 10; gx < STAGE_W; gx += 14 * scale) {
      i++;
      const x = gx + noise(i) * 14;
      if (Math.abs(x - STAGE_W / 2) < 70 + noise(i * 3) * 60) continue;
      const side = x < STAGE_W / 2 ? "a" : "b";
      const troop = troops[Math.floor(noise(i * 5) * troops.length)]!;
      const mine = side === "b" ? coat : undefined;
      g.drawImage(
        frameCanvas(troop, side, "idle", i % 2, mine),
        x - size / 2,
        y - size,
        size,
        size,
      );
      if (i % 4 !== 0) continue;
      const d = side === "a" ? 1 : -1;
      const top = y - size - 56;
      g.fillStyle = "#2a1c18";
      g.fillRect(x, top, 4, 90);
      g.fillStyle = mine?.[0] ?? FLAG_SIDE[side];
      polygon(g, [
        [x + 2, top],
        [x + 2 + d * 46, top + 8],
        [x + 2 + d * 36, top + 18],
        [x + 2 + d * 46, top + 30],
        [x + 2, top + 34],
      ]);
      g.fill();
    }
  }
  g.globalCompositeOperation = "source-atop";
  g.fillStyle = rgba(STAGE_PAL[place].ground[1], 0.6);
  g.fillRect(0, 0, STAGE_W, H);
  return blur(canvas, 2);
}

function drawGround(place: BackdropId): HTMLCanvasElement {
  const P = STAGE_PAL[place];
  const w = STAGE_W / DOT;
  const h = Math.ceil((H - HORIZON) / DOT);
  const [small, q] = makeCanvas(w, h);
  for (let y = 0; y < h; y++) {
    const depth = y / h;
    for (let x = 0; x < w; x++) {
      // 멀수록 촘촘한 무늬로 땅이 뒤로 누워 보이게 한다.
      const wx = (x - w / 2) / (0.35 + depth) / 60;
      let v = Math.sin(wx * 5 + depth * 16) * 0.25 + Math.sin(wx * 13 - depth * 29) * 0.15;
      v += (noise(x * 1.3 + y * 57) - 0.5) * 0.5;
      if (place === "dungeon") {
        const row = Math.floor(Math.sqrt(depth) * 9);
        const slab = Math.abs(((wx * 2.4 + (row % 2) * 0.5) % 1) + 1) % 1;
        const joint = slab < 0.03 || (Math.sqrt(depth) * 9) % 1 < 0.08;
        v = joint ? -0.9 : v * 0.5;
      }
      const light = clamp(0.56 - Math.abs(depth - 0.42) * 0.9 - Math.abs(wx) * 0.07 + v * 0.42) * 4;
      const k = Math.floor(light);
      q.fillStyle = dither(x, y, light - k, P.ground[k]!, P.ground[Math.min(4, k + 1)]!);
      q.fillRect(x, y, 1, 1);
    }
  }
  for (let i = 0; i < 34; i++) {
    const x = Math.floor(noise(i * 3) * w);
    const y = Math.floor(noise(i * 5) * h * 0.95);
    const size = 1 + Math.floor((y / h) * 3 * noise(i));
    q.fillStyle = P.ground[0];
    q.fillRect(x, y + size, size * 2 + 1, 1);
    q.fillStyle = P.pebble[i % 3 === 0 ? 1 : 0]!;
    q.fillRect(x, y, size * 2, size);
  }
  for (let i = 0; i < (place === "field" ? 110 : 0); i++) {
    const x = Math.floor(noise(i * 13) * w);
    const y = Math.floor(6 + noise(i * 17) * h * 0.9);
    const size = 2 + Math.floor((y / h) * 4);
    if (Math.abs(x - w / 2) < 90 && noise(i) < 0.7) continue;
    q.fillStyle = P.tuft[i % 2]!;
    q.fillRect(x, y - size, 1, size);
    q.fillRect(x + 1, y - size + 1, 1, size - 1);
    q.fillRect(x - 1, y - size + 2, 1, size - 2);
  }
  const [canvas, g] = makeCanvas(STAGE_W, H);
  g.drawImage(small, 0, HORIZON, STAGE_W, h * DOT);
  const haze = g.createLinearGradient(0, HORIZON - 40, 0, HORIZON + 70);
  haze.addColorStop(0, rgba(P.haze, 0));
  haze.addColorStop(0.38, rgba(P.haze, 0.6));
  haze.addColorStop(1, rgba(P.haze, 0));
  g.fillStyle = haze;
  g.fillRect(0, HORIZON - 40, STAGE_W, 110);
  return canvas;
}

/** 눈앞을 스치는 흐린 풀이나 돌더미. */
function drawFront(place: BackdropId): HTMLCanvasElement {
  const P = STAGE_PAL[place];
  const height = 220;
  const [canvas, g] = makeCanvas(STAGE_W, height);
  for (let i = 0; i < (place === "dungeon" ? 60 : 260); i++) {
    const x = noise(i * 1.9) * STAGE_W;
    const edge = Math.abs(x / STAGE_W - 0.5) * 2;
    const tall = (24 + noise(i * 2.3) * 90) * (0.35 + edge);
    const color = P.front[i % 4 === 0 ? 1 : 0]!;
    if (place === "dungeon") {
      g.fillStyle = color;
      g.fillRect(x, height - tall * 0.7, 40 + noise(i) * 60, tall);
      continue;
    }
    g.strokeStyle = color;
    g.lineWidth = 5 + noise(i) * 7;
    g.beginPath();
    g.moveTo(x, height);
    g.quadraticCurveTo(x + 5, height - tall * 0.6, x + (noise(i * 5) - 0.5) * 60, height - tall);
    g.stroke();
  }
  return blur(canvas, 3);
}

export function bakeStage(place: BackdropId, coat: Coat | undefined): Stage {
  return {
    far: drawFar(place),
    crowd: drawCrowd(place, coat),
    ground: drawGround(place),
    front: drawFront(place),
  };
}
