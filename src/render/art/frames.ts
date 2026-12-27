import type { Side, TroopId } from "@engine/battle/types";
import type { Coat } from "./flag";
import { SPR, resolvePalette, spriteKey } from "@render/sprites";

/** 기획서 24.1.2절의 동작별 프레임 수. */
export const FRAME_COUNTS = { idle: 2, walk: 2, attack: 3, hit: 1, fall: 2 } as const;
export type Anim = keyof typeof FRAME_COUNTS;
export const ANIMS = Object.keys(FRAME_COUNTS) as Anim[];

/** 모든 프레임은 같은 크기의 정사각 칸에 그린다(보병은 좌우로 4픽셀씩 여백). */
export const FRAME_SIZE = 24;

type Grid = string[][];
type SprKey = "shield" | "priest" | "archer" | "cavalry";

/** 다리가 시작하는 줄(그 위가 몸통). 픽셀 지도 기준. */
const LEG_ROW: { readonly [K in SprKey]: number } = {
  shield: 17,
  priest: 18,
  archer: 16,
  cavalry: 17,
};
/** 기병은 말 위 기수만 움직인다. 기수 몸통의 끝 줄. */
const RIDER_END = 11;

/**
 * 공격 둘째 프레임(내지르기)에 덧그리는 무기 픽셀. 오른쪽을 보는 기준, 여백을 넣은 24×24 좌표.
 * 방패대는 창끝, 사제대는 지팡이 빛, 궁대는 날아가는 화살, 경기병은 앞으로 내민 창.
 */
const STRIKE_OVERLAY: { readonly [K in SprKey]: readonly string[] } = {
  shield: [
    "........................",
    "........................",
    "....................kk..",
    "...................kwwk.",
    "..................kmmk..",
    ".................kbk....",
  ],
  priest: [
    "...............y.y......",
    "..............y...y.....",
    "................y.......",
    "..............y...y.....",
    "...............y.y......",
  ],
  archer: [
    "........................",
    "........................",
    "........................",
    "........................",
    "........................",
    "........................",
    "........................",
    "........................",
    "........................",
    "......................bw",
  ],
  cavalry: [
    "........................",
    "........................",
    "........................",
    "........................",
    "......................mw",
    ".....................m..",
  ],
};

function pad(rows: readonly string[]): Grid {
  const w = rows[0]!.length;
  const left = Math.floor((FRAME_SIZE - w) / 2);
  const top = FRAME_SIZE - rows.length;
  const g: Grid = Array.from({ length: FRAME_SIZE }, () => Array<string>(FRAME_SIZE).fill("."));
  rows.forEach((row, y) => {
    for (let x = 0; x < w; x++) g[y + top]![x + left] = row[x] ?? ".";
  });
  return g;
}

function clone(g: Grid): Grid {
  return g.map((r) => [...r]);
}

function empty(): Grid {
  return Array.from({ length: FRAME_SIZE }, () => Array<string>(FRAME_SIZE).fill("."));
}

/** [y0, y1) 줄을 dx, dy만큼 옮긴다. 비는 자리는 투명. */
function shiftRows(g: Grid, y0: number, y1: number, dx: number, dy: number): Grid {
  const out = clone(g);
  for (let y = y0; y < y1; y++) out[y]!.fill(".");
  for (let y = y0; y < y1; y++) {
    for (let x = 0; x < FRAME_SIZE; x++) {
      const ch = g[y]![x]!;
      if (ch === ".") continue;
      const nx = x + dx;
      const ny = y + dy;
      if (nx >= 0 && nx < FRAME_SIZE && ny >= 0 && ny < FRAME_SIZE) out[ny]![nx] = ch;
    }
  }
  return out;
}

/** 다리 줄에서 앞(오른쪽) 절반과 뒤 절반을 반대로 벌린다. */
function stride(g: Grid, y0: number, y1: number, split: number, dir: 1 | -1): Grid {
  const out = clone(g);
  for (let y = y0; y < y1; y++) out[y]!.fill(".");
  for (let y = y0; y < y1; y++) {
    for (let x = 0; x < FRAME_SIZE; x++) {
      const ch = g[y]![x]!;
      if (ch === ".") continue;
      const nx = x + (x < split ? -dir : dir);
      if (nx >= 0 && nx < FRAME_SIZE && out[y]![nx] === ".") out[y]![nx] = ch;
    }
  }
  return out;
}

function overlay(g: Grid, rows: readonly string[]): Grid {
  const out = clone(g);
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      const ch = row[x]!;
      if (ch !== ".") out[y]![x] = ch;
    }
  });
  return out;
}

/** 뒤로 젖히며 기운다: 위로 갈수록 뒤(왼쪽)로 민다. */
function tiltBack(g: Grid, pivot: number, per: number): Grid {
  const out = empty();
  for (let y = 0; y < FRAME_SIZE; y++) {
    const dx = y < pivot ? -Math.floor((pivot - y) / per) : 0;
    for (let x = 0; x < FRAME_SIZE; x++) {
      const ch = g[y]![x]!;
      if (ch === ".") continue;
      const nx = x + dx;
      if (nx >= 0 && nx < FRAME_SIZE) out[y]![nx] = ch;
    }
  }
  return out;
}

/** 뒤로 쓰러져 누운 보병: 시계 반대 방향으로 눕히고 바닥에 붙인다. */
function lieDown(g: Grid): Grid {
  const out = empty();
  let maxY = 0;
  const pts: [number, number, string][] = [];
  for (let y = 0; y < FRAME_SIZE; y++) {
    for (let x = 0; x < FRAME_SIZE; x++) {
      const ch = g[y]![x]!;
      if (ch === ".") continue;
      const nx = y;
      const ny = FRAME_SIZE - 1 - x;
      pts.push([nx, ny, ch]);
      maxY = Math.max(maxY, ny);
    }
  }
  const drop = FRAME_SIZE - 1 - maxY;
  for (const [x, y, ch] of pts) out[y + drop]![x] = ch;
  return out;
}

/** 쓰러진 말과 기수: 말 몸통을 바닥에 내리고 기수를 뒤로 떨군다. */
function horseDown(g: Grid): Grid {
  const out = empty();
  // 말 몸통(다리 위)을 바닥까지 내린다.
  const drop = FRAME_SIZE - LEG_ROW.cavalry;
  for (let y = RIDER_END; y < LEG_ROW.cavalry; y++) {
    for (let x = 0; x < FRAME_SIZE; x++) {
      const ch = g[y]![x]!;
      if (ch !== ".") out[y + drop]![x] = ch;
    }
  }
  // 기수는 뒤로 3칸 떨어진다.
  for (let y = 0; y < RIDER_END; y++) {
    for (let x = 0; x < FRAME_SIZE; x++) {
      const ch = g[y]![x]!;
      const nx = x - 3;
      if (ch !== "." && nx >= 0 && out[y + drop]![nx] === ".") out[y + drop]![nx] = ch;
    }
  }
  return out;
}

function buildFrames(key: SprKey): Record<Anim, Grid[]> {
  const base = pad(SPR[key]!);
  const cav = key === "cavalry";
  const body = cav ? RIDER_END : LEG_ROW[key] + (FRAME_SIZE - SPR[key]!.length);
  const legs0 = cav ? LEG_ROW.cavalry : body;
  const split = cav ? 12 : 12;

  const bob = shiftRows(base, 0, body, 0, 1);
  const lean = (g: Grid, dx: number) => shiftRows(g, 0, body, dx, 0);

  return {
    idle: [base, bob],
    walk: [stride(base, legs0, FRAME_SIZE, split, 1), stride(bob, legs0, FRAME_SIZE, split, -1)],
    attack: [lean(base, -1), overlay(lean(base, 2), STRIKE_OVERLAY[key]), lean(base, 1)],
    hit: [lean(shiftRows(base, 0, FRAME_SIZE, -1, 0), -1)],
    fall: cav
      ? [tiltBack(base, legs0, 5), horseDown(base)]
      : [tiltBack(base, body, 4), lieDown(base)],
  };
}

/** 걷는 사람 한 명의 동작(용사, T118). held는 늘 든 것, strike는 내지르는 순간에만 덧그리는 것, leg는 다리의 첫 줄. */
export function footFrames(
  rows: readonly string[],
  held: readonly string[],
  strike: readonly string[],
  leg: number,
): Record<Anim, string[][]> {
  const body = pad(rows);
  const base = overlay(body, held);
  const split = FRAME_SIZE / 2;
  const bob = shiftRows(base, 0, leg, 0, 1);
  // 발을 벌리는 것은 다리뿐이다. 땅에 닿은 지팡이와 방패는 그대로 둔다.
  const step = (dir: 1 | -1, dy: number) =>
    overlay(shiftRows(stride(body, leg, FRAME_SIZE, split, dir), 0, leg, 0, dy), held);
  const lean = (dx: number) => shiftRows(base, 0, leg, dx, 0);
  const built: Record<Anim, Grid[]> = {
    idle: [base, bob],
    walk: [step(1, 0), step(-1, 1)],
    attack: [lean(-1), overlay(lean(2), strike), lean(1)],
    hit: [shiftRows(shiftRows(base, 0, FRAME_SIZE, -1, 0), 0, leg, -1, 0)],
    fall: [tiltBack(base, leg, 4), lieDown(base)],
  };
  return Object.fromEntries(
    ANIMS.map((a) => [a, built[a].map((g) => g.map((r) => r.join("")))]),
  ) as Record<Anim, string[][]>;
}

const frameCache = new Map<SprKey, Record<Anim, string[][]>>();

/** 동작 프레임의 픽셀 지도(오른쪽을 본다). 문자열 한 줄이 한 행이다. */
export function frameMaps(troop: TroopId): Record<Anim, string[][]> {
  const key = spriteKey(troop) as SprKey;
  const hit = frameCache.get(key);
  if (hit !== undefined) return hit;
  const built = buildFrames(key);
  const asRows = Object.fromEntries(
    ANIMS.map((a) => [a, built[a].map((g) => g.map((r) => r.join("")))]),
  ) as Record<Anim, string[][]>;
  frameCache.set(key, asRows);
  return asRows;
}

const canvasCache = new Map<string, HTMLCanvasElement>();

/** 프레임 하나를 캔버스로 굽는다. 적군(b)은 좌우를 뒤집는다. */
export function frameCanvas(
  troop: TroopId,
  side: Side,
  anim: Anim,
  index: number,
  coat?: Coat,
): HTMLCanvasElement {
  const ck = `${spriteKey(troop)}:${side}:${anim}:${index}:${coat?.join() ?? ""}`;
  const hit = canvasCache.get(ck);
  if (hit !== undefined) return hit;
  const cv = bakeFrame(
    frameMaps(troop)[anim][index]!,
    resolvePalette(troop, side, coat),
    side === "b",
  );
  canvasCache.set(ck, cv);
  return cv;
}

/** 픽셀 지도 하나를 팔레트로 칠한다. flip이면 왼쪽을 본다. */
export function bakeFrame(
  rows: readonly string[],
  pal: Readonly<Record<string, string>>,
  flip: boolean,
): HTMLCanvasElement {
  const cv = document.createElement("canvas");
  cv.width = FRAME_SIZE;
  cv.height = FRAME_SIZE;
  const ctx = cv.getContext("2d");
  if (ctx === null) throw new Error("2d context unavailable");
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      const ch = row[x]!;
      if (ch === ".") continue;
      ctx.fillStyle = pal[ch] ?? "#ff00ff";
      ctx.fillRect(flip ? FRAME_SIZE - 1 - x : x, y, 1, 1);
    }
  });
  return cv;
}
