import type { KeepView } from "@game/keepView";
import { Raster, bayer, dither } from "./raster";

/**
 * 거점 그림(6단계 K2): 밤의 본거지 성채를 쿼터뷰로 내려다본다. 기준: 기획서 24.1·24.1.1절, 작업 지시서 거점화면 K2.
 * 내부 해상도 640×360 한 장을 굽는다. 같은 KeepView면 같은 그림이다.
 *
 * 투영은 픽셀 그림의 2:1 쿼터뷰다. 세계 좌표 X(오른쪽 앞), Y(왼쪽 앞), Z(위)가
 * 화면 x = OX + X − Y, y = OY + (X + Y)/2 − Z 로 간다. X+Y가 클수록 보는 쪽에 가깝다.
 * 그래서 상자는 윗면, 왼쪽 앞면(+Y 면, 달빛을 받아 밝다), 오른쪽 앞면(+X 면, 어둡다)이 보인다.
 *
 * 성채는 마름모 언덕(X·Y 0..180) 위에 선다. 건물 자리는 그림 상수이고 계수가 아니다.
 * 장소 표지(keep.json)는 KEEP_ANCHORS 자리에 맞춘다(테스트가 본다).
 * 왼쪽 가장자리는 가신 초상(K3)이 설 자리라 산과 달만 둔다.
 */

export const KEEP_W = 640;
export const KEEP_H = 360;

/** 밤의 팔레트. 강조는 금과 홍색만(24.1.1절). 계절은 땅과 눈만 바꾼다. */
const P = {
  sky0: "#0c0a16",
  sky1: "#140f22",
  sky2: "#1e1630",
  star: "#9d927e",
  moon: "#cfc4a8",
  moonShade: "#9a8458",
  mtn: "#120e1a",
  mtnLit: "#221b30",
  stone0: "#0e0b14",
  stone1: "#1f1829",
  stone2: "#342a42",
  stone3: "#54476a",
  roof: "#341620",
  roofLit: "#56242e",
  wood: "#3a2618",
  woodLit: "#5e4026",
  window: "#e0703a",
  gold: "#e8b84a",
  blood: "#c2383a",
  violet: "#7a52a8",
  violetHot: "#b08ad8",
  banner: "#4a2260",
  path: "#2a2030",
  snow: "#8a8ca8",
} as const;

/** 계절별 땅 두 색(밝음은 디더링). 0 봄, 1 여름, 2 가을, 3 겨울. 겨울 밤의 눈은 푸른 회색이다. */
const GROUND: readonly (readonly [string, string])[] = [
  ["#161c16", "#222c1e"],
  ["#14200f", "#1f3018"],
  ["#201610", "#33241a"],
  ["#4a4c66", "#6a6c88"],
];

/** 투영 원점: 언덕 마름모의 뒤 꼭짓점(X=0, Y=0, Z=0)이 화면의 이 자리. */
const OX = 404;
const OY = 92;
/** 언덕 한 변. */
const S = 180;
/** 언덕 높이(바깥 땅은 Z = −HILL). */
const HILL = 22;
/** 성문 자리: 왼쪽 앞 성벽(Y = S) 위의 X. */
const GATE_X = 92;

const sxOf = (X: number, Y: number) => OX + X - Y;
const syOf = (X: number, Y: number, Z: number) => OY + (X + Y) / 2 - Z;

function put(r: Raster, X: number, Y: number, Z: number, c: string): void {
  r.set(Math.round(sxOf(X, Y)), Math.round(syOf(X, Y, Z)), c);
}

/** 화면 좌표로 바꾼 장소 자리(백분율). keep.json이 이 자리를 따른다. */
function pct(X: number, Y: number, Z: number): { x: number; y: number } {
  return {
    x: Math.round((sxOf(X, Y) / KEEP_W) * 1000) / 10,
    y: Math.round((syOf(X, Y, Z) / KEEP_H) * 1000) / 10,
  };
}

function rng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5;
    s >>>= 0;
    return s / 4294967296;
  };
}

/** 0.5 간격으로 [a, b] 구간을 돈다(2:1 투영에서 빈 픽셀이 없게). */
function span(a: number, b: number, each: (t: number) => void): void {
  for (let t = a; t <= b + 1e-6; t += 0.5) each(t);
}

type Shade = (u: number, v: number, x: number, y: number) => string;

interface Box {
  x: number;
  y: number;
  z: number;
  w: number;
  d: number;
  h: number;
}

/** 돌벽 면: 4단마다 가로 줄눈, 엇갈린 세로 줄눈. lit면 달빛 쪽. */
function stoneFace(lit: boolean): Shade {
  const [a, b, j] = lit ? [P.stone2, P.stone1, P.stone1] : [P.stone1, P.stone0, P.stone0];
  return (u, z, x, y) => {
    const row = Math.floor(z / 4);
    const joint = Math.abs(z - row * 4) < 0.5 || Math.abs(((u + row * 3) % 8) - 0) < 0.5;
    return joint ? j : dither(x, y, 0.3, a, b);
  };
}

const stoneTop: Shade = (u, v, x, y) =>
  u < 1 || v < 1 ? P.stone3 : dither(x, y, 0.4, P.stone2, P.stone3);

/** 상자: 왼쪽 앞면(+Y), 오른쪽 앞면(+X), 윗면 순서로 칠한다. */
function box(
  r: Raster,
  b: Box,
  left: Shade = stoneFace(true),
  right: Shade = stoneFace(false),
  top: Shade = stoneTop,
): void {
  const Y1 = b.y + b.d;
  const X1 = b.x + b.w;
  span(0, b.w, (u) =>
    span(0, b.h, (z) => {
      const X = b.x + u;
      const Z = b.z + z;
      put(r, X, Y1, Z, left(u, z, Math.round(sxOf(X, Y1)), Math.round(syOf(X, Y1, Z))));
    }),
  );
  span(0, b.d, (v) =>
    span(0, b.h, (z) => {
      const Y = b.y + v;
      const Z = b.z + z;
      put(r, X1, Y, Z, right(v, z, Math.round(sxOf(X1, Y)), Math.round(syOf(X1, Y, Z))));
    }),
  );
  const Z = b.z + b.h;
  span(0, b.w, (u) =>
    span(0, b.d, (v) => {
      const X = b.x + u;
      const Y = b.y + v;
      put(r, X, Y, Z, top(u, v, Math.round(sxOf(X, Y)), Math.round(syOf(X, Y, Z))));
    }),
  );
  // 앞 모서리 선: 두 앞면이 만나는 기둥은 밝게.
  span(0, b.h, (z) => put(r, X1, Y1, b.z + z, P.stone3));
}

/** 면 위의 네모(창, 문). face "left"는 +Y 면, "right"는 +X 면. */
function faceRect(
  r: Raster,
  b: Box,
  face: "left" | "right",
  at: number,
  z: number,
  w: number,
  h: number,
  c: string,
): void {
  span(0, w, (u) =>
    span(0, h, (zz) => {
      if (face === "left") put(r, b.x + at + u, b.y + b.d, b.z + z + zz, c);
      else put(r, b.x + b.w, b.y + at + u, b.z + z + zz, c);
    }),
  );
}

/** 불 켜진 창(위 한 줄은 금). */
function lamp(r: Raster, b: Box, face: "left" | "right", at: number, z: number, w = 2, h = 3) {
  faceRect(r, b, face, at, z, w, h, P.window);
  faceRect(r, b, face, at, z + h, w, 0, P.gold);
}

/** 박공 지붕: 용마루가 X 방향. 먼 비탈, 가까운 비탈, 박공 끝(+X 면) 순서. */
function gable(r: Raster, b: Box, H: number, snow: boolean): void {
  const half = b.d / 2;
  const zTop = b.z + b.h;
  span(0, b.d, (v) =>
    span(0, b.w, (u) => {
      const t = 1 - Math.abs(v - half) / half;
      const Z = zTop + H * t;
      const ridge = t > 0.85;
      const near = v >= half;
      const tile = Math.round(u) % 4 === 0;
      let c: string = near ? (tile ? P.roof : P.roofLit) : P.roof;
      if (snow && (ridge || (near && dither(Math.round(u), Math.round(v), 0.4, "a", "b") === "b")))
        c = P.snow;
      put(r, b.x + u, b.y + v, Z, c);
    }),
  );
  span(0, b.d, (v) => {
    const t = 1 - Math.abs(v - half) / half;
    span(0, H * t, (z) => put(r, b.x + b.w, b.y + v, zTop + z, z > H * t - 1 ? P.roof : P.stone1));
  });
}

/** 뾰족 지붕(사각뿔). 가까운 두 면이 보인다. */
function spire(r: Raster, b: Box, H: number, snow: boolean): void {
  const c = b.w / 2;
  const zTop = b.z + b.h;
  const pts: [number, number][] = [];
  span(0, b.w, (u) => span(0, b.d, (v) => pts.push([u, v])));
  pts.sort((p, q) => p[0] + p[1] - (q[0] + q[1]));
  for (const [u, v] of pts) {
    const du = u - c;
    const dv = v - c;
    const t = 1 - Math.max(Math.abs(du), Math.abs(dv)) / c;
    const leftFace = dv >= Math.abs(du);
    let col: string = leftFace ? P.roofLit : P.roof;
    if (snow && t > 0.75) col = P.snow;
    put(r, b.x + u, b.y + v, zTop + H * t, col);
  }
}

/** 성가퀴: 벽 위 가장자리를 따라 작은 돌. along "x"는 X 방향 벽. */
function crenels(r: Raster, b: Box, along: "x" | "y", snow: boolean): void {
  const top: Shade = (u, v, x, y) => (snow ? P.snow : stoneTop(u, v, x, y));
  const len = along === "x" ? b.w : b.d;
  for (let i = 0; i + 2 <= len; i += 5) {
    const c: Box =
      along === "x"
        ? { x: b.x + i, y: b.y + b.d - 2, z: b.z + b.h, w: 2, d: 2, h: 2 }
        : { x: b.x + b.w - 2, y: b.y + i, z: b.z + b.h, w: 2, d: 2, h: 2 };
    box(r, c, stoneFace(true), stoneFace(false), top);
  }
}

function torch(r: Raster, X: number, Y: number, Z: number): void {
  span(0, 4, (z) => put(r, X, Y, Z + z, P.wood));
  put(r, X, Y, Z + 5, P.window);
  put(r, X, Y, Z + 6, P.gold);
  put(r, X - 1, Y, Z + 5, P.blood);
  put(r, X, Y - 1, Z + 5, P.blood);
}

/** 비계: 화면 네모 위의 나무 기둥과 가로대. */
function scaffold(r: Raster, x: number, y: number, w: number, h: number): void {
  for (let xx = x; xx <= x + w; xx += 6) r.rect(xx, y, 1, h, P.woodLit);
  for (let yy = y; yy <= y + h; yy += 7) r.rect(x, yy, w + 1, 1, P.wood);
  for (let i = 0; i < Math.min(w, h); i += 2) r.set(x + i, y + h - i, P.woodLit);
}

/** 상자 하나의 화면 바깥 네모(비계 자리). */
function screenRect(b: Box, extra = 0): [number, number, number, number] {
  const x0 = sxOf(b.x, b.y + b.d);
  const x1 = sxOf(b.x + b.w, b.y);
  const y0 = syOf(b.x, b.y, b.z + b.h + extra);
  const y1 = syOf(b.x + b.w, b.y + b.d, b.z);
  return [Math.round(x0), Math.round(y0), Math.round(x1 - x0), Math.round(y1 - y0)];
}

function sky(r: Raster): void {
  for (let y = 0; y < 200; y++) {
    const t = y / 200;
    for (let x = 0; x < KEEP_W; x++) {
      r.set(
        x,
        y,
        t < 0.5
          ? dither(x, y, t / 0.5, P.sky0, P.sky1)
          : dither(x, y, (t - 0.5) / 0.5, P.sky1, P.sky2),
      );
    }
  }
  const rand = rng(7);
  for (let i = 0; i < 80; i++) {
    r.set(Math.floor(rand() * KEEP_W), Math.floor(rand() * 100), P.star);
  }
  const mx = 92;
  const my = 40;
  for (let y = -12; y <= 12; y++) {
    for (let x = -12; x <= 12; x++) {
      if (x * x + y * y > 144) continue;
      const shade = (x - 5) * (x - 5) + (y + 3) * (y + 3) < 100;
      r.set(mx + x, my + y, shade ? P.moonShade : P.moon);
    }
  }
}

/** 먼 산과 바깥 땅. 왼쪽은 높은 절벽(초상 자리). */
function land(r: Raster, season: number): void {
  const snow = season === 3;
  for (let x = 0; x < KEEP_W; x++) {
    const left = Math.max(0, 1 - x / 170);
    const wave = Math.sin(x / 37) * 10 + Math.sin(x / 13 + 1) * 4;
    const top = Math.round(118 - left * 66 + wave);
    for (let y = top; y < 170; y++) {
      const peak = y - top < 3;
      r.set(x, y, peak ? (snow ? P.snow : P.mtnLit) : dither(x, y, 0.2, P.mtn, P.mtnLit));
    }
  }
  const [a, b] = GROUND[season] ?? GROUND[0]!;
  for (let y = 150; y < KEEP_H; y++) {
    for (let x = 0; x < KEEP_W; x++) {
      const t = Math.min(1, Math.max(0, (y - 150) / 210)) * 0.6 + 0.12;
      r.set(x, y, t > bayer(x, y) ? b : a);
    }
  }
}

/** 언덕: 마름모 둔덕. 윗면은 돌판 마당, 옆은 흙과 바위. */
function hill(r: Raster, snow: boolean): void {
  const earth =
    (lit: boolean): Shade =>
    (_u, z, x, y) =>
      z > HILL - 2
        ? P.stone2
        : dither(x, y, lit ? 0.45 : 0.15, P.stone0, lit ? P.mtnLit : P.stone1);
  const yard: Shade = (u, v, x, y) => {
    const road = Math.abs(u - GATE_X - 4) < 8 && v > 70;
    const joint = Math.round(u) % 12 === 0 || Math.round(v) % 12 === 0;
    let c: string = road
      ? dither(x, y, 0.6, P.stone1, P.path)
      : joint
        ? P.stone1
        : dither(x, y, 0.15, P.path, P.stone1);
    if (snow && !road && !joint && dither(x, y, 0.35, "a", "b") === "b") c = P.snow;
    return c;
  };
  box(
    r,
    { x: -8, y: -8, z: -HILL, w: S + 16, d: S + 16, h: HILL },
    earth(true),
    earth(false),
    yard,
  );
}

/** 길 폭(X): 성문 아치 폭과 같다. */
const ROAD_X0 = GATE_X - 3;
const ROAD_X1 = GATE_X + 11;
/** 언덕 비탈 길이(Y). */
const RAMP = 26;

/**
 * 성문에서 성벽에 직각(+Y)으로 나가는 길. 언덕 끝에서 비탈로 내려가 바깥 땅을 따라 화면 밖까지 간다.
 * 성벽과 같은 쿼터뷰 축이라 길 가장자리가 성벽과 평행하다.
 */
function road(r: Raster): void {
  const edge = S + 8;
  span(S, edge + RAMP + 320, (Y) => {
    const Z = Y <= edge ? 0 : Y >= edge + RAMP ? -HILL : -((Y - edge) / RAMP) * HILL;
    span(ROAD_X0, ROAD_X1, (X) => {
      const x = Math.round(sxOf(X, Y));
      const y = Math.round(syOf(X, Y, Z));
      const curb = X < ROAD_X0 + 1 || X > ROAD_X1 - 1;
      const step = Y > edge && Y < edge + RAMP && Math.round(Y - edge) % 4 === 0;
      put(r, X, Y, Z, curb ? P.stone0 : step ? P.stone1 : dither(x, y, 0.55, P.stone1, P.path));
    });
  });
}

/** 마계 제단: 성채 왼쪽 뒤 바위산 꼭대기의 돌기둥과 보라 불. */
const ALTAR_X = -74;
const ALTAR_Y = 0;

function altar(r: Raster, snow: boolean): void {
  const rockLeft: Shade = (u, z, x, y) =>
    Math.round(u * 3 + z * 5) % 23 === 0 ? P.stone2 : dither(x, y, 0.35, P.stone0, P.mtnLit);
  const rockRight: Shade = (_v, _z, x, y) => dither(x, y, 0.15, P.stone0, P.stone1);
  const rockTop: Shade = snow ? () => P.snow : stoneTop;
  // 세 층으로 좁아지는 바위산.
  const steps: Box[] = [
    { x: ALTAR_X, y: ALTAR_Y, z: -HILL, w: 44, d: 44, h: 30 },
    { x: ALTAR_X + 7, y: ALTAR_Y + 7, z: -HILL + 30, w: 30, d: 30, h: 24 },
    { x: ALTAR_X + 12, y: ALTAR_Y + 12, z: -HILL + 54, w: 20, d: 20, h: 14 },
  ];
  for (const st of steps) box(r, st, rockLeft, rockRight, rockTop);
  const rock = steps[2]!;
  const top = rock.z + rock.h;
  for (const [u, v] of [
    [1, 1],
    [16, 1],
    [1, 16],
    [16, 16],
  ] as const) {
    box(r, { x: rock.x + u, y: rock.y + v, z: top, w: 3, d: 3, h: 10 });
  }
  const cx = rock.x + 10;
  const cy = rock.y + 10;
  for (let j = 0; j < 12; j++) {
    const w = Math.max(0.5, 3.5 - Math.abs(j - 4) * 0.4);
    span(-w, w, (t) =>
      put(
        r,
        cx + t,
        cy - t,
        top + j,
        j > 7 || Math.round(t + j) % 3 === 0 ? P.violetHot : P.violet,
      ),
    );
  }
}

const WALL_T = 6;

function wallHeight(tier: number): number {
  return 16 + tier * 4;
}

/** 뒤 성벽 둘(X 축, Y 축). 앞 성벽보다 먼저 그린다. */
function backWalls(r: Raster, tier: number, snow: boolean): void {
  const h = wallHeight(tier);
  const along: Box = { x: 0, y: 0, z: 0, w: S, d: WALL_T, h };
  const side: Box = { x: 0, y: 0, z: 0, w: WALL_T, d: S, h };
  box(r, along);
  crenels(r, along, "x", snow);
  box(r, side);
  crenels(r, side, "y", snow);
}

/** 모서리 탑. 성벽 단계가 오를수록 높다. */
function cornerTower(r: Raster, X: number, Y: number, tier: number, snow: boolean): void {
  const h = wallHeight(tier) + 12 + tier * 3;
  const t: Box = { x: X, y: Y, z: 0, w: 14, d: 14, h };
  box(r, t);
  spire(r, t, 10, snow);
}

/** 망루: 왼쪽 모서리의 가는 높은 탑. */
const WATCH: Box = { x: 2, y: S - 18, z: 0, w: 16, d: 16, h: 88 };

function watchtower(r: Raster, snow: boolean): void {
  box(r, WATCH);
  spire(r, WATCH, 14, snow);
  lamp(r, WATCH, "left", 7, 74, 2, 4);
  lamp(r, WATCH, "right", 7, 74, 2, 4);
  lamp(r, WATCH, "left", 7, 40);
}

/** 왕좌의 방: 뒤쪽 가운데의 큰 홀과 그 위의 큰 탑. 홀 앞면의 아치 창이 홍색으로 빛난다. */
const HALL: Box = { x: 60, y: 18, z: 0, w: 74, d: 52, h: 38 };
const KEEP_TOWER: Box = { x: 86, y: 30, z: 38, w: 26, d: 26, h: 48 };

function throne(r: Raster, snow: boolean): void {
  box(r, HALL);
  gable(r, HALL, 14, snow);
  box(r, KEEP_TOWER);
  spire(r, KEEP_TOWER, 22, snow);
  lamp(r, KEEP_TOWER, "left", 11, 30, 3, 6);
  lamp(r, KEEP_TOWER, "right", 11, 30, 3, 6);
  // 아치 창(홀 왼쪽 앞면 가운데)
  faceRect(r, HALL, "left", 30, 6, 14, 16, P.blood);
  faceRect(r, HALL, "left", 32, 22, 10, 2, P.blood);
  faceRect(r, HALL, "left", 36, 24, 2, 1, P.blood);
  faceRect(r, HALL, "left", 36.5, 6, 1, 16, P.gold);
  faceRect(r, HALL, "left", 30, 6, 14, 0, P.gold);
  for (const at of [8, 58]) lamp(r, HALL, "left", at, 14, 3, 6);
  for (const at of [12, 36]) lamp(r, HALL, "right", at, 14, 3, 6);
}

/** 참모실: 홀 오른쪽 앞의 회관. */
const STAFF: Box = { x: 140, y: 76, z: 0, w: 30, d: 32, h: 20 };

function staffHall(r: Raster, snow: boolean): void {
  box(r, STAFF);
  gable(r, STAFF, 10, snow);
  lamp(r, STAFF, "left", 6, 7);
  lamp(r, STAFF, "left", 22, 7);
  lamp(r, STAFF, "right", 12, 7);
}

/** 내궁: 오른쪽 앞. 저택 등급만큼 길어지고 등불이 는다. 가정교사 수만큼 서재 창. */
function innerBox(manor: number): Box {
  const w = 26 + manor * 10;
  return { x: 170 - w, y: 124, z: 0, w, d: 30, h: 22 };
}
const LIBRARY: Box = { x: 150, y: 96 + 62, z: 0, w: 18, d: 14, h: 16 };

function inner(r: Raster, manor: number, tutors: number, snow: boolean): void {
  const b = innerBox(manor);
  box(r, b);
  gable(r, b, 11, snow);
  for (let i = 0; i < manor; i++) {
    const at = 4 + ((b.w - 8) * i) / Math.max(1, manor - 1);
    faceRect(r, b, "left", at, 16, 2, 2, P.gold);
  }
  lamp(r, b, "left", 6, 6);
  lamp(r, b, "left", b.w - 9, 6);
  lamp(r, b, "right", 14, 6, 3, 4);
  if (tutors > 0) {
    box(r, LIBRARY);
    gable(r, LIBRARY, 6, snow);
    for (let i = 0; i < tutors; i++) lamp(r, LIBRARY, "left", 2 + i * 5, 5, 2, 3);
  }
}

/** 병영: 등급만큼 막사. 막사 자리는 그림 상수(뒤에서 앞으로). */
const BARRACKS_SLOTS: readonly (readonly [number, number])[] = [
  [14, 52],
  [14, 76],
  [38, 76],
  [14, 100],
  [38, 100],
];

function barracksBox(i: number): Box {
  const [x, y] = BARRACKS_SLOTS[i]!;
  return { x, y, z: 0, w: 20, d: 18, h: 11 };
}

function barracks(r: Raster, level: number, snow: boolean): void {
  for (let i = 0; i < Math.min(level, BARRACKS_SLOTS.length); i++) {
    const b = barracksBox(i);
    box(r, b);
    gable(r, b, 7, snow);
    faceRect(r, b, "left", 8, 0, 4, 6, P.stone0);
    lamp(r, b, "left", 2, 4);
    lamp(r, b, "left", 15, 4);
  }
}

/** 공방(T129): 막사와 참모실 사이의 대장간. 굴뚝의 연기와 화덕의 불빛으로 알아본다. */
const FORGE: Box = { x: 72, y: 84, z: 0, w: 26, d: 20, h: 12 };
const CHIMNEY: Box = { x: 88, y: 86, z: 12, w: 6, d: 6, h: 20 };

function workshop(r: Raster, snow: boolean): void {
  box(r, FORGE);
  gable(r, FORGE, 8, snow);
  box(r, CHIMNEY);
  // 화덕: 앞이 트인 아치 안의 불과 그 앞의 모루
  faceRect(r, FORGE, "left", 4, 0, 11, 8, P.stone0);
  faceRect(r, FORGE, "left", 6, 0, 7, 5, P.blood);
  faceRect(r, FORGE, "left", 7, 0, 5, 3, P.window);
  faceRect(r, FORGE, "left", 8, 0, 3, 1, P.gold);
  lamp(r, FORGE, "left", 20, 4);
  span(0, 5, (u) => span(2, 3, (z) => put(r, FORGE.x + 6 + u, FORGE.y + FORGE.d + 5, z, P.stone3)));
  span(1, 4, (u) => span(0, 1, (z) => put(r, FORGE.x + 6 + u, FORGE.y + FORGE.d + 5, z, P.stone2)));
  // 연기: 위로 갈수록 성기다
  const x0 = Math.round(sxOf(CHIMNEY.x + 3, CHIMNEY.y + 3));
  const y0 = Math.round(syOf(CHIMNEY.x + 3, CHIMNEY.y + 3, CHIMNEY.z + CHIMNEY.h));
  for (let i = 1; i <= 22; i++) {
    const w = 1 + Math.floor(i / 6);
    const cx = x0 + Math.round(Math.sin(i / 4) * 2 + i / 5);
    for (let dx = -w; dx <= w; dx++)
      if (bayer(cx + dx, y0 - i) < 0.75 - i / 34) r.set(cx + dx, y0 - i, P.stone3);
  }
}

/** 연병장: 흙 마당과 훈련 시설 수만큼의 허수아비. */
const YARD: Box = { x: 14, y: 128, z: 0, w: 66, d: 38, h: 0 };

function trainingYard(r: Raster, count: number): void {
  span(0, YARD.w, (u) =>
    span(0, YARD.d, (v) => {
      const X = YARD.x + u;
      const Y = YARD.y + v;
      const x = Math.round(sxOf(X, Y));
      const y = Math.round(syOf(X, Y, 0));
      put(r, X, Y, 0, u < 1 || v < 1 ? P.woodLit : dither(x, y, 0.5, P.path, P.wood));
    }),
  );
  for (let i = 0; i < count; i++) {
    const X = YARD.x + 10 + i * 12;
    const Y = YARD.y + 12 + (i % 2) * 12;
    span(0, 10, (z) => put(r, X, Y, z, P.woodLit));
    span(-3, 3, (t) => put(r, X + t, Y, 7, P.woodLit));
    span(10, 12, (z) => put(r, X, Y, z, P.wood));
    put(r, X, Y, 11, P.blood);
  }
}

/** 앞 성벽 둘과 성문. 성벽 단계 2부터 가운데 탑이 선다. 원정 중이면 성문 깃발이 내려간다. */
function frontWalls(r: Raster, tier: number, away: boolean, snow: boolean): void {
  const h = wallHeight(tier);
  // 오른쪽 앞 성벽(X = S). 왼쪽 앞 성벽보다 멀다.
  const right: Box = { x: S - WALL_T, y: 0, z: 0, w: WALL_T, d: S, h };
  box(r, right);
  crenels(r, right, "y", snow);
  cornerTower(r, S - 10, -4, tier, snow);
  if (tier >= 2) cornerTower(r, S - 10, S / 2 - 7, tier - 1, snow);
  // 왼쪽 앞 성벽(Y = S): 성문 양쪽.
  const leftA: Box = { x: 0, y: S - WALL_T, z: 0, w: GATE_X - 6, d: WALL_T, h };
  const leftB: Box = { x: GATE_X + 14, y: S - WALL_T, z: 0, w: S - GATE_X - 14, d: WALL_T, h };
  if (tier >= 2) cornerTower(r, 40, S - 10, tier - 1, snow);
  box(r, leftA);
  crenels(r, leftA, "x", snow);
  // 성문 탑
  const gate: Box = { x: GATE_X - 8, y: S - 12, z: 0, w: 24, d: 14, h: h + 10 };
  box(r, gate);
  crenels(r, gate, "x", snow);
  faceRect(r, gate, "left", 6, 0, 12, 12, P.stone0);
  for (let i = 0; i <= 12; i += 3) faceRect(r, gate, "left", 6 + i, 0, 0, 12, P.stone2);
  faceRect(r, gate, "left", 6, 12, 12, 0, P.stone3);
  box(r, leftB);
  crenels(r, leftB, "x", snow);
  if (tier >= 2) cornerTower(r, 130, S - 10, tier - 1, snow);
  cornerTower(r, S - 10, S - 10, tier, snow);
  cornerTower(r, -4, S - 10, tier, snow);
  torch(r, GATE_X - 10, S + 2, 4);
  torch(r, GATE_X + 18, S + 2, 4);
  // 깃대와 깃발(성문 탑 위)
  const pX = GATE_X + 4;
  const pY = S - 5;
  const pZ = gate.h;
  span(0, 22, (z) => put(r, pX, pY, pZ + z, P.woodLit));
  put(r, pX, pY, pZ + 23, P.gold);
  if (away) {
    span(0, 3, (u) => span(0, 3, (z) => put(r, pX + u, pY, pZ + 1 + z, P.banner)));
  } else {
    span(1, 11, (u) => span(0, 12, (z) => put(r, pX + u, pY, pZ + 9 + z, P.banner)));
    span(4, 7, (u) => span(4, 8, (z) => put(r, pX + u, pY, pZ + 9 + z, P.gold)));
    put(r, pX + 5.5, pY, pZ + 15, P.blood);
  }
}

/** 성 아래 장터: 언덕 아래 성문 길 양쪽의 천막과 횃불. */
const TENTS: readonly (readonly [number, number])[] = [
  [70, 222],
  [70, 246],
  [108, 230],
  [108, 254],
];

function market(r: Raster, snow: boolean): void {
  const z = -HILL;
  for (const [x, y] of TENTS) {
    const b: Box = { x, y, z, w: 14, d: 12, h: 6 };
    box(r, b, (u, _z, sx, sy) =>
      Math.round(u) % 4 < 2 ? P.wood : dither(sx, sy, 0.5, P.wood, P.woodLit),
    );
    gable(r, b, 6, snow);
    lamp(r, b, "left", 5, 1, 4, 2);
  }
  torch(r, ROAD_X0 - 2, 218, z);
  torch(r, ROAD_X1 + 2, 226, z);
  for (const [x, y] of [
    [64, 238],
    [124, 248],
  ] as const) {
    box(
      r,
      { x, y, z, w: 4, d: 4, h: 3 },
      () => P.woodLit,
      () => P.wood,
      () => P.woodLit,
    );
  }
}

/** 장소 표지 자리(화면 백분율). keep.json이 이 자리를 따른다(테스트). */
export const KEEP_ANCHORS: Readonly<Record<string, { x: number; y: number }>> = {
  throne: pct(HALL.x + HALL.w / 2, HALL.y + HALL.d, 46),
  watchtower: pct(WATCH.x + 8, WATCH.y + 16, 58),
  altar: pct(ALTAR_X + 22, ALTAR_Y + 44, 30),
  staff: pct(155, 92, 34),
  inner: pct(152, 154, 8),
  barracks: pct(36, 96, 14),
  gate: pct(GATE_X + 4, S, -6),
  market: pct(GATE_X + 4, 240, -HILL),
};

/** 공사 자리(화면 네모). 병영은 다음 막사 자리. */
function buildingArea(v: KeepView): [number, number, number, number] | null {
  switch (v.building) {
    case "training":
      return screenRect({ ...YARD, h: 12 });
    case "barracks":
      return screenRect(barracksBox(Math.min(v.barracks, BARRACKS_SLOTS.length - 1)), 6);
    case "wall":
      return screenRect({ x: S - WALL_T, y: 40, z: 0, w: WALL_T, d: 60, h: wallHeight(v.wall) }, 4);
    case "manor":
      return screenRect(innerBox(v.manor), 10);
    case "tutor":
      return screenRect(LIBRARY, 6);
    case "workshop":
      return screenRect(FORGE, 8);
    case null:
      return null;
  }
}

export function bakeKeep(v: KeepView): Raster {
  const r = new Raster(KEEP_W, KEEP_H);
  const snow = v.season === 3;
  sky(r);
  land(r, v.season);
  altar(r, snow);
  hill(r, snow);
  road(r);
  backWalls(r, v.wall, snow);
  cornerTower(r, -4, -4, v.wall, snow);
  throne(r, snow);
  barracks(r, v.barracks, snow);
  if (v.workshop) workshop(r, snow);
  staffHall(r, snow);
  trainingYard(r, v.training);
  inner(r, v.manor, v.tutors, snow);
  watchtower(r, snow);
  frontWalls(r, v.wall, v.away, snow);
  market(r, snow);
  const area = buildingArea(v);
  if (area !== null) scaffold(r, ...area);
  return r;
}
