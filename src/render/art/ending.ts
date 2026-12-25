import { createRng } from "@engine/rng";
import type { EndingKind } from "@game/types";
import { ENDING_PAL } from "@render/palette";
import { CREST, type Coat } from "./flag";
import { Raster, dither } from "./raster";

/**
 * 엔딩 장면(T109, 기획서 21장). 코드로 그린 픽셀 그림 하나를 세 가지로 바꿔 쓴다.
 * - ruins: 성들의 불이 하나씩 꺼지고, 폐허 위에 왕좌만 남는다.
 * - bloodline: 왕좌의 방에 속국의 깃발이 하나씩 내려온다.
 * - twoThrones: 무너진 벽과 깃발 걸린 벽 사이에 두 왕좌가 나란히 드러난다.
 * 같은 값이면 같은 그림이다. 번쩍이지 않는다.
 */

export const ENDING_W = 320;
export const ENDING_H = 180;
/** 장면의 길이와 한 그림이 머무는 시간(ms). */
export const ENDING_MS = 4200;
export const ENDING_STEP_MS = 100;

export interface EndingArt {
  kind: EndingKind;
  /** 멸망한 나라 수. 폐허의 성 수다. */
  ruined: number;
  /** 속국의 소속색. 걸리는 깃발이다. */
  coats: readonly Coat[];
}

const P = ENDING_PAL;
const W = ENDING_W;
const H = ENDING_H;
/** 바깥 풍경의 자리는 가운데 왕좌를 비운다. */
const CASTLES = [6, 292, 48, 250, 88, 212, 27, 271, 68, 231, 106, 193] as const;

function clamp(t: number): number {
  return Math.min(1, Math.max(0, t));
}

/** 여럿이 차례로 일어나는 일에서 i째의 진행(0~1). 장면의 앞 85% 안에 모두 끝난다. */
function turn(t: number, i: number, n: number): number {
  const each = 0.85 / Math.max(1, n);
  return clamp((t - i * each) / Math.max(each, 0.12));
}

/** t는 0(시작)~1(끝). */
export function endingFrame(art: EndingArt, t: number): Raster {
  const r = new Raster(W, H);
  if (art.kind === "ruins") ruins(r, art, t);
  else if (art.kind === "bloodline") hall(r, art, t);
  else twoThrones(r, art, t);
  return r;
}

// ── 왕좌 ──────────────────────────────────────────────────────────

/** 뿔 달린 등받이의 왕좌. (cx, base)는 앞발 가운데의 바닥이다. glow(0~1)만큼 금빛이 오른다. */
function throne(r: Raster, cx: number, base: number, glow: number): void {
  const row = (y: number, half: number, color: string) => {
    r.rect(cx - half, base + y, half * 2 + 1, 1, color);
  };
  // 단 셋
  for (let i = 0; i < 3; i++) {
    const half = 44 - i * 9;
    const y = -i * 4;
    r.rect(cx - half, base + y, half * 2 + 1, 4, P.step);
    row(y, half, P.stepLit);
    row(y + 3, half, P.ink);
  }
  const foot = -9;
  // 등받이: 위로 갈수록 넓어지고 끝이 뾰족하다.
  for (let y = -66; y <= foot; y++) {
    const half = Math.round(12 + (foot - y) * 0.055);
    row(y, half, P.ink);
    row(y, half - 1, P.seat);
  }
  for (let i = 0; i < 13; i++) {
    const half = Math.round(15 * (1 - (i / 13) ** 1.6));
    row(-67 - i, half, P.ink);
    if (half > 1) row(-67 - i, half - 1, P.seat);
  }
  // 등받이의 붉은 천
  for (let y = -62; y <= -24; y++) {
    const half = y < -56 ? 8 - (-56 - y) : 8;
    for (let x = -half; x <= half; x++) {
      r.set(
        cx + x,
        base + y,
        dither(cx + x, base + y, 0.62 + (y + 24) / 70, P.velvetDark, P.velvet),
      );
    }
  }
  // 관 문장
  CREST.forEach((line, j) => {
    [...line].forEach((ch, i) => {
      if (ch === "#")
        r.rect(cx - 5 + i * 2, base - 50 + j * 2, 2, 2, glow > 0.4 ? P.gold : P.goldDark);
    });
  });
  // 뿔
  for (let i = 0; i <= 20; i++) {
    const u = i / 20;
    const x = 14 + 12 * Math.sin(u * 2.1);
    const y = -64 - 26 * u;
    const w = Math.max(1, Math.round(4 * (1 - u)));
    for (const s of [-1, 1]) {
      r.rect(cx + Math.round(s * x) - (s < 0 ? w - 1 : 0), base + Math.round(y), w, 2, P.horn);
      r.set(cx + Math.round(s * x), base + Math.round(y), P.hornLit);
    }
  }
  // 앉는 자리와 팔걸이
  r.rect(cx - 15, base - 25, 31, 4, P.velvet);
  r.rect(cx - 15, base - 25, 31, 1, P.velvetLit);
  r.rect(cx - 15, base - 21, 31, 12, P.seat);
  r.rect(cx - 15, base - 21, 31, 1, P.ink);
  for (const s of [-1, 1]) {
    const x = s < 0 ? cx - 21 : cx + 15;
    r.rect(x, base - 35, 7, 26, P.ink);
    r.rect(x + 1, base - 34, 5, 25, P.seat);
    r.rect(x, base - 36, 7, 3, P.seatLit);
    r.rect(x + 2, base - 39, 3, 3, glow > 0.4 ? P.gold : P.goldDark);
    r.rect(x + (s < 0 ? 1 : 5), base - 33, 1, 22, P.seatLit);
  }
  // 가장자리 금테
  const trim = glow > 0.4 ? P.gold : P.goldDark;
  for (let y = -64; y <= -36; y += 1) {
    const half = Math.round(12 + (foot - y) * 0.055) - 2;
    r.set(cx - half, base + y, trim);
    r.set(cx + half, base + y, trim);
  }
}

// ── 깃발 ──────────────────────────────────────────────────────────

/** 걸개 깃발. open(0~1)만큼 내려온다. */
export function banner(
  r: Raster,
  x: number,
  y: number,
  coat: Coat,
  open: number,
  size: { w: number; h: number } = { w: 15, h: 42 },
): void {
  const { w, h } = size;
  const len = Math.round(h * clamp(open));
  r.rect(x - 2, y - 2, w + 4, 2, P.goldDark);
  if (len < 2) return;
  for (let j = 0; j < len; j++) {
    for (let i = 0; i < w; i++) {
      // 제비꼬리
      const tail = j - (len - Math.min(len, Math.floor(w / 2)));
      if (tail > 0 && Math.abs(i - (w - 1) / 2) < tail) continue;
      const fold = Math.sin(i * (12 / w) + j * 0.05);
      r.set(x + i, y + j, fold > 0.25 ? coat[0] : coat[1]);
    }
  }
  const px = Math.max(1, Math.floor((w - 4) / CREST[0].length));
  const cx = x + Math.floor((w - px * CREST[0].length) / 2);
  CREST.forEach((line, j) => {
    [...line].forEach((ch, i) => {
      const cy = y + Math.round(h * 0.26) + j * px;
      if (ch === "#" && cy + px < y + len) r.rect(cx + i * px, cy, px, px, P.gold);
    });
  });
}

/** 최종전 앞에 크게 보이는 깃발 한 장(T109). 그 나라의 소속색과 관 문장이다. */
export const FINALE_FLAG = { w: 44, h: 64 } as const;
export function finaleFlag(coat: Coat): Raster {
  const r = new Raster(FINALE_FLAG.w, FINALE_FLAG.h);
  banner(r, 4, 4, coat, 1, { w: 36, h: 58 });
  return r;
}

// ── 바깥: 하늘, 성 ─────────────────────────────────────────────────

function sky(
  r: Raster,
  x0: number,
  x1: number,
  y1: number,
  moon: { x: number; y: number; r: number },
) {
  for (let y = 0; y < y1; y++) {
    const u = y / y1;
    for (let x = x0; x < x1; x++) {
      r.set(
        x,
        y,
        u < 0.5
          ? dither(x, y, u * 2, P.sky0, P.sky1)
          : dither(x, y, (u - 0.5) * 1.7, P.sky1, P.sky2),
      );
    }
  }
  const rng = createRng(109);
  for (let i = 0; i < 70; i++) {
    const x = Math.floor(rng.next() * W);
    const y = Math.floor(rng.next() * y1 * 0.6);
    if (x >= x0 && x < x1) r.set(x, y, P.star);
  }
  for (let y = -moon.r - 5; y <= moon.r + 5; y++) {
    for (let x = -moon.r - 5; x <= moon.r + 5; x++) {
      const px = moon.x + x;
      if (px < x0 || px >= x1) continue;
      const d = Math.hypot(x, y);
      if (d <= moon.r) {
        const crater = Math.hypot(x + 7, y - 3) < 4 || Math.hypot(x - 6, y + 6) < 3;
        r.set(px, moon.y + y, crater || Math.hypot(x + 5, y + 4) > moon.r ? P.moonShade : P.moon);
      } else if (d <= moon.r + 5 && dither(px, moon.y + y, 0.45, "", "x") !== "") {
        r.set(px, moon.y + y, P.sky2);
      }
    }
  }
}

/** 멀리 있는 성 하나. light(1~0)가 꺼지면 연기가 오른다. */
function castle(r: Raster, x: number, ground: number, i: number, light: number, far: boolean) {
  const c = far ? P.castleFar : P.castle;
  const edge = far ? P.castleFarEdge : P.castleEdge;
  const w = 22;
  const wall = 9 + (i % 3);
  const tower = 20 + ((i * 5) % 9);
  const tx = x + 3 + ((i * 7) % 9);
  const broken = light < 0.5;
  for (let k = 0; k < w; k++) {
    // 불이 꺼진 성은 성벽의 이가 빠진다.
    const gap = broken && (k * 3 + i) % 7 < 2 ? 4 : 0;
    const top = ground - wall - (k % 4 < 2 ? 2 : 0) + gap;
    r.rect(x + k, top, 1, ground - top + 14, c);
    r.set(x + k, top, edge);
  }
  for (let k = 0; k < 7; k++) {
    const top =
      ground - tower - (k % 3 === 1 ? 0 : 2) + (broken ? Math.abs(((k * 5 + i) % 7) - 3) : 0);
    r.rect(tx + k, top, 1, ground - top, c);
    r.set(tx + k, top, edge);
  }
  if (!broken) {
    r.rect(tx + 2, ground - tower + 6, 2, 3, P.window);
    r.rect(x + 2 + (i % 3), ground - wall + 3, 2, 2, P.window);
    r.rect(x + w - 5, ground - wall + 3, 2, 2, P.window);
    return;
  }
  const rise = Math.round(26 * (1 - light * 2));
  for (let k = 0; k < rise; k++) {
    const sx = tx + 3 + Math.round(Math.sin(k * 0.32 + i) * (1 + k / 12) + k / 7);
    for (let j = 0; j < 1 + k / 8; j++) {
      if (dither(sx + j, ground - tower - k, 0.6 - k / 60, "", "x") !== "") {
        r.set(sx + j, ground - tower - k, P.smoke);
      }
    }
  }
}

// ── 세 장면 ───────────────────────────────────────────────────────

function ruins(r: Raster, art: EndingArt, t: number): void {
  sky(r, 0, W, 128, { x: 160, y: 48, r: 30 });
  for (let x = 0; x < W; x++) {
    const h = 98 + Math.round(6 * Math.sin(x * 0.03) + 4 * Math.sin(x * 0.081 + 1));
    r.rect(x, h, 1, H - h, P.hillFar);
  }
  const n = Math.min(art.ruined, CASTLES.length);
  // 뒤쪽 성부터 그린다.
  for (const far of [true, false]) {
    for (let i = 0; i < n; i++) {
      if (i >= 6 !== far) continue;
      castle(r, CASTLES[i]!, far ? 106 : 124, i, 1 - turn(t, i, n), far);
    }
    if (far) {
      for (let x = 0; x < W; x++) {
        const h = 116 + Math.round(3 * Math.sin(x * 0.05 + 2));
        r.rect(x, h, 1, H - h, P.hill);
      }
    }
  }
  // 앞쪽 성의 밑동을 묻는 비탈
  for (let x = 0; x < W; x++) {
    const h = 122 + Math.round(2 * Math.sin(x * 0.07) + Math.sin(x * 0.19));
    for (let y = h; y < H; y++) r.set(x, y, dither(x, y, (y - h) / 16, P.castle, P.hill));
  }
  // 앞의 언덕과 무너진 기둥
  for (let x = 0; x < W; x++) {
    const d = Math.abs(x - 160) / 160;
    const top = 146 + Math.round(20 * d * d + 2 * Math.sin(x * 0.21));
    for (let y = top; y < H; y++) r.set(x, y, dither(x, y, (y - top) / 40, P.ground, P.ink));
    r.set(x, top, P.groundLit);
  }
  for (const [x, h, lean] of [
    [40, 26, 0],
    [66, 14, 1],
    [246, 18, 0],
    [276, 32, -1],
  ] as const) {
    const base = 158;
    for (let k = 0; k < h; k++) {
      const px = x + Math.round((lean * k) / 9);
      r.rect(px, base - k, 9, 1, P.seat);
      r.rect(px + 1, base - k, 2, 1, P.seatLit);
      r.set(px + 5, base - k, P.ink);
    }
    r.rect(x - 2, base, 13, 3, P.step);
    r.rect(x - 2, base, 13, 1, P.stepLit);
  }
  throne(r, 160, 156, t);
  // 떠오르는 불티
  const rng = createRng(21);
  for (let i = 0; i < 26; i++) {
    const x0 = rng.next() * W;
    const y0 = rng.next();
    const y = 172 - ((y0 + t * 0.5) % 1) * 120;
    const x = x0 + Math.sin(y * 0.08 + i) * 4;
    if (y > 60) r.set(Math.round(x), Math.round(y), i % 3 === 0 ? P.gold : P.window);
  }
}

/** 돌벽. */
function stone(r: Raster, x0: number, x1: number, y0: number, y1: number): void {
  for (let y = y0; y < y1; y++) {
    const row = Math.floor(y / 9);
    for (let x = x0; x < x1; x++) {
      const joint = y % 9 === 0 || (x + (row % 2) * 11) % 22 === 0;
      r.set(x, y, joint ? P.joint : dither(x, y, 0.55 - y / 260, P.wallDark, P.wall));
    }
  }
}

function floor(r: Raster, y0: number): void {
  for (let y = y0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const v = (x - 160) / (1 + (y - y0) / 26);
      const tile = (Math.floor(v / 18) + Math.floor((y - y0) / 9)) % 2 === 0;
      r.set(x, y, tile ? P.floor : P.floorDark);
    }
  }
  r.rect(0, y0, W, 1, P.ink);
}

function pillar(r: Raster, x: number, y1: number): void {
  for (let k = 0; k < 14; k++) {
    const c = k < 2 ? P.pillarLit : k > 10 ? P.ink : k % 4 === 3 ? P.joint : P.pillar;
    r.rect(x + k, 0, 1, y1, c);
  }
  r.rect(x - 3, y1 - 6, 20, 8, P.pillar);
  r.rect(x - 3, y1 - 6, 20, 1, P.pillarLit);
}

function torch(r: Raster, x: number, y: number, on: number): void {
  if (on > 0.3) {
    const R = 30;
    for (let j = -R; j <= R; j++) {
      for (let i = -R; i <= R; i++) {
        const d = Math.hypot(i, j) / R;
        if (d < 1 && dither(x + i, y + j, (1 - d) * 0.7 * on, "", "x") !== "") {
          r.set(x + i, y + j, P.glow);
        }
      }
    }
  }
  r.rect(x - 1, y + 3, 3, 9, P.goldDark);
  r.rect(x - 3, y + 2, 7, 2, P.goldDark);
  if (on > 0.3) {
    r.rect(x - 2, y - 3, 5, 5, P.window);
    r.rect(x - 1, y - 6, 3, 5, P.window);
    r.rect(x - 1, y - 2, 3, 3, P.gold);
  }
}

function carpet(r: Raster, cx: number, y0: number): void {
  for (let y = y0; y < H; y++) {
    const half = 15 + Math.round((y - y0) * 0.9);
    for (let x = -half; x <= half; x++) {
      const trim = Math.abs(x) > half - 3 && Math.abs(x) < half;
      r.set(cx + x, y, trim ? P.goldDark : dither(cx + x, y, 0.7, P.velvetDark, P.velvet));
    }
  }
}

function hall(r: Raster, art: EndingArt, t: number): void {
  stone(r, 0, W, 0, 142);
  floor(r, 142);
  carpet(r, 160, 160);
  for (const x of [2, 304]) pillar(r, x, 146);
  for (const x of [36, 284]) torch(r, x, 92, 1);
  // 깃발은 가운데에서 바깥으로 두 줄: 위 줄 일곱, 넘으면 아래 줄(왕좌 양옆).
  r.rect(18, 10, 284, 3, P.pillar);
  r.rect(18, 10, 284, 1, P.pillarLit);
  const n = Math.min(art.coats.length, 12);
  const gap = 23;
  const left = 160 - ((n - 1) * gap) / 2;
  art.coats.slice(0, n).forEach((coat, i) => {
    banner(r, Math.round(left + i * gap) - 7, 15, coat, turn(t, i, n));
  });
  throne(r, 160, 164, Math.max(t, 0.5));
}

function twoThrones(r: Raster, art: EndingArt, t: number): void {
  // 왼쪽은 무너진 벽 너머의 폐허, 오른쪽은 깃발이 걸린 벽이다.
  sky(r, 0, 170, 142, { x: 52, y: 40, r: 18 });
  for (let x = 0; x < 170; x++) {
    const h = 104 + Math.round(5 * Math.sin(x * 0.05));
    r.rect(x, h, 1, 142 - h, P.hillFar);
  }
  const n = Math.min(art.ruined, 4);
  for (let i = 0; i < n; i++) castle(r, [4, 72, 38, 100][i]!, 112, i, 0, i > 1);
  for (let x = 0; x < 170; x++) {
    const h = 114 + Math.round(2 * Math.sin(x * 0.09));
    for (let y = h; y < 142; y++) r.set(x, y, dither(x, y, (y - h) / 14, P.castle, P.hill));
  }
  // 벽은 벽돌 단마다 다른 자리에서 끊긴다.
  const breaks = [150, 144, 147, 138, 141, 133, 139, 144, 136, 141, 146, 137, 131, 138, 128, 134];
  breaks.forEach((edge, row) => {
    const y = row * 9;
    const y1 = Math.min(142, y + 9);
    stone(r, edge, W, y, y1);
    r.rect(edge, y, 2, y1 - y, P.pillarLit);
    r.rect(edge, y, (breaks[row - 1] ?? edge) - edge, 1, P.pillarLit);
  });
  floor(r, 142);
  pillar(r, 304, 146);
  const shown = Math.min(art.coats.length, 6);
  art.coats.slice(0, shown).forEach((coat, i) => {
    banner(r, 158 + i * 24, 14, coat, turn(t, i, shown), { w: 15, h: 38 });
  });
  torch(r, 292, 92, 1);
  throne(r, 108, 164, clamp(t * 2.4));
  throne(r, 212, 164, clamp(t * 2.4 - 0.9));
}
