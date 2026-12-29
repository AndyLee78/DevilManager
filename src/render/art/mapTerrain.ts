import { Raster, parseHex } from "./raster";

/**
 * 대륙 지도의 도트 지형(3단계 T34). 기준: docs/style/retro-mockup.html 1장, 기획서 24.1.1절.
 * 지형은 그림일 뿐이고 규칙은 노드 그래프 그대로다. 같은 노드·길에서 같은 그림이 나온다.
 *
 * - bakeMapTerrain: 바다·강·들·시든 땅·숲·산·길·다리. 한 번 굽고 재사용한다.
 * - drawMapIcons: 구운 지형 위에 노드 그림(성, 마왕성, 던전)과 안개를 얹은 새 Raster.
 * 이름표, 주 수, 불만 막대, 선택 표시는 화면(DOM)이 그린다.
 */

export const MAP_W = 640;
export const MAP_H = 286;

export interface MapPoint {
  id: string;
  kind: "home" | "kingdom" | "dungeon";
  /** 지도 백분율 좌표(map.json). */
  x: number;
  y: number;
}

export type MapIconKind =
  "home" | "castle" | "ruined" | "cave" | "watch" | "canal" | "camp" | "tomb";

export interface MapIcon {
  id: string;
  x: number;
  y: number;
  icon: MapIconKind;
  /** 깃발 색 [밝음, 그림자]. 성·무너진 성만. */
  flag?: readonly [string, string];
  /** 정보 등급 0: 둘레를 안개로 덮는다. */
  fog?: boolean;
}

/** 플레이어 영지의 깃발 색. 왕국의 색은 kingdoms.json의 colors다. */
export const PLAYER_FLAG = ["#7a3a9a", "#4a2260"] as const;

/** 손으로 잡은 강줄기(지도 픽셀 좌표). 북쪽 산에서 남동쪽 바다로. */
const RIVERS: readonly (readonly [number, number])[][] = [
  [
    [452, 0],
    [446, 26],
    [432, 52],
    [420, 78],
    [400, 104],
    [384, 136],
    [392, 166],
    [420, 190],
    [452, 212],
    [500, 234],
    [548, 248],
    [600, 262],
  ],
  [
    [150, 0],
    [160, 26],
    [176, 50],
    [196, 78],
    [214, 104],
    [232, 128],
    [262, 148],
    [300, 166],
    [340, 176],
    [384, 170],
  ],
];

type Pt = readonly [number, number];

function px(p: { x: number; y: number }): Pt {
  return [Math.round((p.x / 100) * MAP_W), Math.round((p.y / 100) * MAP_H)];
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

function noise(seed: number): (x: number, y: number) => number {
  const r = rng(seed);
  const g = new Float32Array(64 * 64);
  for (let i = 0; i < g.length; i++) g[i] = r();
  const at = (x: number, y: number) => g[(y & 63) * 64 + (x & 63)]!;
  const sm = (t: number) => t * t * (3 - 2 * t);
  return (x, y) => {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const xf = sm(x - xi);
    const yf = sm(y - yi);
    const a = at(xi, yi);
    const b = at(xi + 1, yi);
    const c = at(xi, yi + 1);
    const d = at(xi + 1, yi + 1);
    return a + (b - a) * xf + (c - a) * yf + (a - b - c + d) * xf * yf;
  };
}

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
function on(x: number, y: number, v: number): boolean {
  return v * 16 > BAYER[(y & 3) * 4 + (x & 3)]! + 0.5;
}

function distSeg(p: Pt, a: Pt, b: Pt): number {
  const vx = b[0] - a[0];
  const vy = b[1] - a[1];
  const l = vx * vx + vy * vy || 1;
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * vx + (p[1] - a[1]) * vy) / l));
  return Math.hypot(p[0] - a[0] - vx * t, p[1] - a[1] - vy * t);
}

function segInter(a: Pt, b: Pt, c: Pt, d: Pt): Pt | null {
  const r = [b[0] - a[0], b[1] - a[1]];
  const s = [d[0] - c[0], d[1] - c[1]];
  const den = r[0]! * s[1]! - r[1]! * s[0]!;
  if (Math.abs(den) < 1e-9) return null;
  const t = ((c[0] - a[0]) * s[1]! - (c[1] - a[1]) * s[0]!) / den;
  const u = ((c[0] - a[0]) * r[1]! - (c[1] - a[1]) * r[0]!) / den;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? [a[0] + r[0]! * t, a[1] + r[1]! * t] : null;
}

/** 두 노드를 잇는 굽은 길(지도 픽셀). 같은 두 점에서 같은 길이 나온다. */
export function roadPath(a: { x: number; y: number }, b: { x: number; y: number }): Pt[] {
  const A = px(a);
  const B = px(b);
  const r = rng((A[0] * 31 + B[1] * 17 + A[1] * 7 + B[0]) | 0);
  const pts: Pt[] = [A];
  const n = 6;
  const nx = -(B[1] - A[1]);
  const ny = B[0] - A[0];
  const l = Math.hypot(nx, ny) || 1;
  for (let i = 1; i < n; i++) {
    const t = i / n;
    const w = Math.sin(t * Math.PI) * (r() - 0.5) * 18;
    pts.push([A[0] + (B[0] - A[0]) * t + (nx / l) * w, A[1] + (B[1] - A[1]) * t + (ny / l) * w]);
  }
  pts.push(B);
  return pts;
}

/** 길 가운데 점(지도 백분율). 주 수 표시를 길 위에 얹을 때 쓴다. */
export function roadMidpoint(
  a: { x: number; y: number },
  b: { x: number; y: number },
): { x: number; y: number } {
  const p = roadPath(a, b)[3]!;
  return { x: (p[0] / MAP_W) * 100, y: (p[1] / MAP_H) * 100 };
}

function walk(pts: readonly Pt[], each: (x: number, y: number, step: number, seg: number) => void) {
  for (let i = 0; i < pts.length - 1; i++) {
    const [x0, y0] = pts[i]!;
    const [x1, y1] = pts[i + 1]!;
    const steps = Math.ceil(Math.hypot(x1 - x0, y1 - y0));
    for (let s = 0; s <= steps; s++) {
      const t = steps === 0 ? 0 : s / steps;
      each(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, s, i);
    }
  }
}

function stamp(
  r: Raster,
  rows: readonly string[],
  x: number,
  y: number,
  pal: Record<string, string>,
) {
  const h = rows.length;
  const w = rows[0]!.length;
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      const ch = rows[j]![i]!;
      if (ch === ".") continue;
      r.set(x - (w >> 1) + i, y - h + j, pal[ch]!);
    }
  }
}

const TREE = [
  "...k...",
  "..kgk..",
  ".kgGgk.",
  ".kggGk.",
  "kgGggGk",
  "kggGgGk",
  ".kkkkk.",
  "...b...",
];
const PINE = ["..k..", ".kgk.", ".kgk.", "kgGgk", ".kgk.", "kgGgk", "kkkkk", "..b.."];
const MTN = [
  ".......k.......",
  "......kwk......",
  ".....kwwMk.....",
  "....kwmmMMk....",
  "...kwmmmMMMk...",
  "..kmmmmmMMMMk..",
  ".kmmmmmMMMMMMk.",
  "kmmmmmmMMMMMMMk",
  "kkkkkkkkkkkkkkk",
];

const LAND = {
  deep: "#16244a",
  sea: "#203c68",
  shal: "#30608a",
  foam: "#8ab4c8",
  sand: "#c4a870",
  sand2: "#a88c58",
  pl1: "#4e6e34",
  pl2: "#5e803c",
  pl3: "#6c8e44",
  hill: "#7a7244",
  hill2: "#8e8650",
  bl1: "#3a2838",
  bl2: "#4a3044",
  crack: "#8a2a34",
};

/** 지형을 굽는다. 노드와 길이 같으면 같은 그림이다. */
export function bakeMapTerrain(
  nodes: readonly MapPoint[],
  edges: readonly { a: string; b: string }[],
): Raster {
  const r = new Raster(MAP_W, MAP_H);
  const n1 = noise(11);
  const n2 = noise(29);
  const n3 = noise(47);
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const homeNode = nodes.find((n) => n.kind === "home");
  const home: Pt = homeNode === undefined ? [-999, -999] : px(homeNode);
  const roads = edges
    .filter((e) => byId.has(e.a) && byId.has(e.b))
    .map((e) => roadPath(byId.get(e.a)!, byId.get(e.b)!));
  const nodePts = nodes.map(px);

  const elev = new Float32Array(MAP_W * MAP_H);
  for (let y = 0; y < MAP_H; y++) {
    for (let x = 0; x < MAP_W; x++) {
      let h = n1(x / 56, y / 56) * 0.55 + n2(x / 22, y / 22) * 0.3 + n3(x / 9, y / 9) * 0.15;
      h += 0.1 + Math.max(0, (60 - y) / 60) * 0.24;
      const dHome = Math.hypot(x - home[0], y - home[1]);
      h += Math.max(0, 1 - dHome / 90) * 0.3;
      const sx = Math.max(0, (x - 470) / 170);
      const sy = Math.max(0, (y - 150) / 136);
      h -= sx * sy * 1.1 + Math.max(0, (x - 600) / 40) * 0.5;
      elev[y * MAP_W + x] = h;
      let col: string;
      if (h < 0.3) col = h < 0.18 ? LAND.deep : on(x, y, (h - 0.18) / 0.12) ? LAND.sea : LAND.deep;
      else if (h < 0.36) col = on(x, y, (h - 0.3) / 0.06) ? LAND.shal : LAND.sea;
      else if (h < 0.385) col = (x + y * 3) % 7 === 0 ? LAND.foam : LAND.sand;
      else if (h < 0.4) col = on(x, y, 0.5) ? LAND.sand : LAND.sand2;
      else {
        const blight = Math.max(0, 1 - dHome / 82) + (n3(x / 7, y / 7) - 0.5) * 0.35;
        if (blight > 0.35) {
          col =
            blight > 0.75
              ? n2(x / 3, y / 3) > 0.62
                ? LAND.crack
                : LAND.bl1
              : on(x, y, (blight - 0.35) / 0.4)
                ? LAND.bl1
                : LAND.bl2;
          if (blight < 0.5 && on(x, y, (0.5 - blight) / 0.15)) col = LAND.pl1;
        } else if (h > 0.74) col = on(x, y, (h - 0.74) / 0.08) ? LAND.hill2 : LAND.hill;
        else {
          const t = n2(x / 14 + 7, y / 14) * 0.6 + n3(x / 4, y / 4) * 0.4;
          col =
            t < 0.42
              ? LAND.pl1
              : t < 0.6
                ? on(x, y, (t - 0.42) / 0.18)
                  ? LAND.pl2
                  : LAND.pl1
                : on(x, y, (t - 0.6) / 0.2)
                  ? LAND.pl3
                  : LAND.pl2;
        }
      }
      r.set(x, y, col);
    }
  }
  const elevAt = (x: number, y: number) =>
    x < 0 || x >= MAP_W || y < 0 || y >= MAP_H ? 0 : elev[(y | 0) * MAP_W + (x | 0)]!;

  // 해안선
  for (let y = 1; y < MAP_H - 1; y++) {
    for (let x = 1; x < MAP_W - 1; x++) {
      const e = elevAt(x, y);
      if (e >= 0.36 && e < 0.385 && (elevAt(x, y + 1) < 0.36 || elevAt(x + 1, y) < 0.36)) {
        r.set(x, y, "#e0d0a0");
      }
    }
  }
  // 강: 짙은 둑, 물, 물빛
  for (const rv of RIVERS) {
    walk(rv, (x, y, _s, i) => {
      const w = i < 2 ? 2 : 3;
      r.rect(x + Math.sin(y * 0.15) * 2 - w, y - 1, w * 2 + 1, 3, "#1a2e52");
    });
  }
  for (const rv of RIVERS) {
    walk(rv, (x, y, s, i) => {
      const w = i < 2 ? 1 : 2;
      const xx = x + Math.sin(y * 0.15) * 2;
      r.rect(xx - w, y, w * 2, 1, "#3a6a9a");
      if ((s + i * 3) % 9 === 0) r.set(xx, y, "#a8d0e0");
    });
  }
  // 길: 그림자 다음 흙길, 다리
  for (const road of roads) {
    walk(road, (x, y, s, i) => {
      if ((s + i * 7) % 5 < 3) r.rect(x - 1, y, 3, 2, "#2a1d14");
    });
  }
  for (const road of roads) {
    walk(road, (x, y, s, i) => {
      if ((s + i * 7) % 5 < 3) r.rect(x, y - 1, 1, 2, "#d8bc84");
    });
  }
  for (const road of roads) {
    for (let i = 0; i < road.length - 1; i++) {
      for (const rv of RIVERS) {
        for (let j = 0; j < rv.length - 1; j++) {
          const p = segInter(road[i]!, road[i + 1]!, rv[j]!, rv[j + 1]!);
          if (p === null) continue;
          const [x, y] = [Math.round(p[0]), Math.round(p[1])];
          r.rect(x - 5, y - 4, 11, 8, "#120c18");
          r.rect(x - 4, y - 3, 9, 6, "#8a5a34");
          for (let k = -4; k < 5; k += 2) r.rect(x + k, y - 3, 1, 6, "#5a3a20");
          r.rect(x - 4, y - 3, 9, 1, "#c89a5a");
        }
      }
    }
  }
  // 숲·산·가시: 아래쪽이 앞에 오도록 y 순서로
  const nearRoad = (p: Pt, d: number) =>
    roads.some((road) =>
      road.some((a, i) => i < road.length - 1 && distSeg(p, a, road[i + 1]!) < d),
    );
  const nearRiver = (p: Pt, d: number) =>
    RIVERS.some((rv) => rv.some((a, i) => i < rv.length - 1 && distSeg(p, a, rv[i + 1]!) < d));
  const nearNode = (p: Pt, d: number) =>
    nodePts.some((n) => Math.hypot(n[0] - p[0], n[1] - p[1]) < d);
  const props: { k: "mtn" | "tree" | "pine" | "spike"; x: number; y: number }[] = [];
  const pr = rng(5);
  for (let y = 8; y < MAP_H; y += 5) {
    for (let x = 4; x < MAP_W - 4; x += 6) {
      const jx = x + Math.floor(pr() * 5) - 2;
      const jy = y + Math.floor(pr() * 4) - 2;
      const p: Pt = [jx, jy];
      const e = elevAt(jx, jy);
      if (e < 0.42 || nearNode(p, 22) || nearRoad(p, 6) || nearRiver(p, 6)) continue;
      const dh = Math.hypot(jx - home[0], jy - home[1]);
      if (e > 0.8 && pr() < 0.75) props.push({ k: "mtn", x: jx, y: jy });
      else if (dh > 86) {
        if (n2(jx / 30 + 3, jy / 30 + 9) > 0.56 && pr() < 0.85) {
          props.push({ k: jy < 106 || jx > 480 ? "pine" : "tree", x: jx, y: jy });
        }
      } else if (dh < 70 && pr() < 0.05) props.push({ k: "spike", x: jx, y: jy });
    }
  }
  props.sort((a, b) => a.y - b.y);
  for (const p of props) {
    if (p.k === "mtn")
      stamp(r, MTN, p.x, p.y + 3, { k: "#241c18", w: "#e8e4f0", m: "#9a8e78", M: "#5a5048" });
    else if (p.k === "tree")
      stamp(r, TREE, p.x, p.y, { k: "#10200c", g: "#3e7034", G: "#2a4e24", b: "#4a3020" });
    else if (p.k === "pine")
      stamp(r, PINE, p.x, p.y, { k: "#0c180e", g: "#2e5a34", G: "#1e3e24", b: "#3a2818" });
    else {
      r.rect(p.x, p.y - 6, 2, 6, "#1a1018");
      r.rect(p.x + 3, p.y - 4, 1, 4, "#1a1018");
      r.set(p.x, p.y - 7, "#8a2a34");
    }
  }
  return r;
}

function box(r: Raster, c: string, x: number, y: number, w: number, h: number) {
  r.rect(x - 1, y - 1, w + 2, h + 2, "#1c1410");
  r.rect(x, y, w, h, c);
}

function castle(r: Raster, x: number, y: number, flag: readonly [string, string], ruined: boolean) {
  const st = ruined ? "#8a8478" : "#c8c0ac";
  const sh = ruined ? "#5a564e" : "#8a8274";
  const k = "#1c1410";
  box(r, sh, x - 13, y - 16, 7, 16);
  box(r, sh, x + 6, y - 16, 7, 16);
  box(r, st, x - 9, y - 11, 18, 11);
  for (let i = -9; i < 9; i += 3) r.rect(x + i + 1, y - 12, 1, 1, k);
  box(r, st, x - 4, y - 20, 8, 20);
  if (!ruined) {
    for (const [cx, ty, w] of [
      [x - 10, y - 16, 4],
      [x + 9, y - 16, 4],
      [x, y - 20, 5],
    ] as const) {
      for (let j = 0; j < w; j++) {
        r.rect(cx - j - 1, ty - w + j, 2 * j + 3, 1, k);
        r.rect(cx - j, ty - w + j, 2 * j + 1, 1, j % 2 ? flag[1] : flag[0]);
      }
    }
  } else {
    r.rect(x - 13, y - 17, 3, 2, k);
    r.rect(x + 10, y - 18, 3, 3, k);
    r.rect(x + 1, y - 21, 3, 4, "#08070c");
    r.set(x + 8, y - 1, "#5a564e");
    r.set(x + 11, y - 1, "#5a564e");
  }
  r.rect(x - 2, y - 6, 4, 6, k);
  r.rect(x - 1, y - 5, 2, 5, "#3a2a1c");
  for (const [a, b] of [
    [x - 11, y - 11],
    [x + 9, y - 11],
    [x - 2, y - 15],
    [x + 1, y - 15],
  ] as const) {
    r.set(a, b, "#f4d060");
  }
  const fy = y - (ruined ? 21 : 25);
  r.rect(x, fy - 9, 1, 10, k);
  r.rect(x + 1, fy - 10, 7, 6, k);
  r.rect(x + 1, fy - 9, 6, 4, flag[0]);
  r.rect(x + 1, fy - 6, 6, 1, flag[1]);
}

function fortress(r: Raster, x: number, y: number) {
  const k = "#0c0810";
  const a = "#2a1834";
  const b = "#3e2448";
  const spire = (cx: number, base: number, h: number, w: number) => {
    for (let j = 0; j < h; j++) {
      const ww = Math.max(1, Math.round(w * (j / h)));
      r.rect(cx - ww - 1, base - h + j, ww * 2 + 3, 1, k);
      r.rect(cx - ww, base - h + j, ww * 2 + 1, 1, j % 3 ? a : b);
    }
  };
  r.rect(x - 17, y - 13, 35, 14, k);
  r.rect(x - 16, y - 12, 33, 12, a);
  for (let i = -16; i < 17; i += 4) r.rect(x + i, y - 12, 2, 12, b);
  spire(x - 13, y - 10, 14, 3);
  spire(x + 13, y - 10, 14, 3);
  spire(x, y - 12, 24, 5);
  spire(x - 6, y - 11, 17, 3);
  spire(x + 6, y - 11, 17, 3);
  for (const [p, q] of [
    [x - 1, y - 22],
    [x, y - 22],
    [x - 6, y - 17],
    [x + 6, y - 17],
    [x - 13, y - 13],
    [x + 13, y - 13],
  ] as const) {
    r.set(p, q, "#ff5a4a");
  }
  r.rect(x - 3, y - 7, 6, 7, k);
  r.rect(x - 2, y - 6, 4, 6, "#c2383a");
  r.rect(x - 1, y - 4, 2, 4, "#ff8a5a");
}

function cave(r: Raster, x: number, y: number) {
  for (let j = 0; j < 9; j++) {
    const w = 12 - Math.round((j * j) / 7);
    r.rect(x - w - 1, y - j - 1, w * 2 + 3, 1, "#1a1410");
    r.rect(x - w, y - j - 1, w * 2 + 1, 1, j % 2 ? "#7a7064" : "#6a6054");
  }
  for (let j = 0; j < 5; j++) r.rect(x - 4 + Math.round(j / 2), y - 5 + j, 8 - j, 1, "#0a0606");
  r.rect(x - 4, y - 1, 8, 1, "#0a0606");
  r.set(x - 2, y - 3, "#f4d060");
  r.set(x + 1, y - 3, "#f4d060");
}

function watch(r: Raster, x: number, y: number) {
  const k = "#1a1410";
  r.rect(x - 5, y - 20, 11, 21, k);
  r.rect(x - 4, y - 19, 9, 19, "#8a8274");
  r.rect(x + 1, y - 19, 4, 19, "#6a6458");
  r.rect(x + 2, y - 20, 3, 6, "#08070c");
  r.rect(x - 1, y - 12, 2, 3, k);
  for (let i = -4; i < 5; i += 3) r.rect(x + i, y - 21, 1, 1, k);
  r.rect(x + 6, y - 2, 3, 2, "#6a6458");
  r.rect(x - 8, y - 1, 2, 1, "#6a6458");
}

function canal(r: Raster, x: number, y: number) {
  r.rect(x - 12, y - 12, 25, 13, "#1a1410");
  r.rect(x - 11, y - 11, 23, 11, "#9a9284");
  for (const i of [-7, 0, 7]) {
    r.rect(x + i - 2, y - 6, 5, 6, "#1a2e52");
    r.rect(x + i - 2, y - 1, 5, 1, "#3a6a9a");
    r.rect(x + i - 2, y - 7, 5, 1, "#1a1410");
  }
  for (let i = -11; i < 12; i += 4) r.rect(x + i, y - 11, 2, 1, "#6a6458");
}

function camp(r: Raster, x: number, y: number) {
  const k = "#1a1410";
  const tent = (cx: number, cy: number, c: string, cl: string) => {
    for (let j = 0; j < 7; j++) {
      r.rect(cx - j - 1, cy - 7 + j, j * 2 + 3, 1, k);
      r.rect(cx - j, cy - 7 + j, j * 2 + 1, 1, j % 2 ? c : cl);
    }
    r.rect(cx - 1, cy - 3, 2, 3, k);
  };
  tent(x - 6, y, "#7a6a5a", "#9a8a6a");
  tent(x + 6, y + 1, "#6a5a4a", "#8a7a5a");
  r.rect(x, y - 17, 1, 15, k);
  r.rect(x + 1, y - 17, 6, 3, "#c2383a");
  r.rect(x + 1, y - 15, 6, 1, "#7a1a20");
  r.set(x, y + 2, "#ffb04a");
  r.set(x + 1, y + 2, "#ff5a2a");
  r.set(x, y + 1, "#ffd06a");
}

/** 시련 던전: 계단식 묘와 붉게 빛나는 문, 양옆의 비석(T147). */
function tomb(r: Raster, x: number, y: number) {
  const k = "#120c14";
  const [a, b] = ["#5a5060", "#4a4250"];
  for (const [w, h, top] of [
    [13, 5, 5],
    [10, 5, 10],
    [6, 5, 15],
  ] as const) {
    r.rect(x - w - 1, y - top - 1, w * 2 + 3, h + 1, k);
    r.rect(x - w, y - top, w * 2 + 1, h, b);
    r.rect(x - w, y - top, w * 2 + 1, 1, a);
  }
  r.rect(x - 3, y - 9, 7, 9, k);
  r.rect(x - 2, y - 8, 5, 8, "#7a1a20");
  r.rect(x - 1, y - 6, 3, 6, "#c2383a");
  r.rect(x, y - 19, 1, 4, k);
  r.set(x, y - 18, "#ff5a4a");
  for (const s of [x - 17, x + 16]) {
    r.rect(s - 1, y - 8, 4, 9, k);
    r.rect(s, y - 7, 2, 7, a);
  }
}

/** 지형 복사본에 노드 그림과 안개를 얹는다. 그림의 바닥이 노드 좌표 8픽셀 아래다. */
export function drawMapIcons(base: Raster, icons: readonly MapIcon[]): Raster {
  const r = new Raster(base.width, base.height);
  r.data.set(base.data);
  const sorted = [...icons].sort((a, b) => a.y - b.y);
  for (const ic of sorted) {
    const [x, y0] = px(ic);
    const y = y0 + 8;
    switch (ic.icon) {
      case "home":
        fortress(r, x, y);
        break;
      case "castle":
        castle(r, x, y, ic.flag ?? PLAYER_FLAG, false);
        break;
      case "ruined":
        castle(r, x, y, ic.flag ?? PLAYER_FLAG, true);
        break;
      case "cave":
        cave(r, x, y);
        break;
      case "watch":
        watch(r, x, y);
        break;
      case "canal":
        canal(r, x, y);
        break;
      case "camp":
        camp(r, x, y);
        break;
      case "tomb":
        tomb(r, x, y);
        break;
    }
  }
  // 안개: 노드 둘레를 디더링으로 덮는다. 가장자리로 갈수록 옅다.
  const fogs = icons.filter((i) => i.fog === true).map(px);
  if (fogs.length > 0) {
    const [fr, fg, fb] = parseHex("#0e0b14");
    const RADIUS = 44;
    for (let y = 0; y < r.height; y++) {
      for (let x = 0; x < r.width; x++) {
        let v = 0;
        for (const [fx, fy] of fogs) {
          const d = Math.hypot(x - fx, (y - fy) * 1.3);
          v = Math.max(v, Math.min(1, (RADIUS - d) / 18));
        }
        if (v > 0 && on(x, y, v * 0.7)) {
          const i = (y * r.width + x) * 4;
          r.data[i] = fr;
          r.data[i + 1] = fg;
          r.data[i + 2] = fb;
          r.data[i + 3] = 255;
        }
      }
    }
  }
  return r;
}
