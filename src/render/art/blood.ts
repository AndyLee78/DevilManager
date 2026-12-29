import type { TraitId } from "@game/types";
import { createRng } from "@engine/rng";
import { BLOOD_PAL, BLOOD_TRAIT } from "@render/palette";
import { Raster, dither } from "./raster";

/**
 * 피가 깨어나는 장면(T147): 혈족의 묘. 바닥의 홈을 따라 빛이 벽의 문장으로 흘러가고, 문장이 켜지고,
 * 앞에 선 사람의 둘레가 물든다. 번쩍이지 않고 천천히 밝아진다.
 */

export const BLOOD_W = 320;
export const BLOOD_H = 180;
export const BLOOD_STEP_MS = 80;

/** 장면의 때(ms). */
export const BLOOD_TIMES = {
  flow: [300, 1600],
  crest: [1400, 2300],
  aura: [2100, 3000],
  end: 3200,
} as const;

/** 모두 0~1. */
export interface BloodPose {
  /** 바닥의 홈을 따라 흐른 만큼. */
  flow: number;
  /** 벽의 문장이 켜진 만큼. */
  crest: number;
  /** 사람 둘레가 물든 만큼. */
  aura: number;
}

export const BLOOD_STILL: BloodPose = { flow: 1, crest: 1, aura: 1 };

function ease(t: number, [from, to]: readonly [number, number]): number {
  const x = Math.min(1, Math.max(0, (t - from) / (to - from)));
  return x * x * (3 - 2 * x);
}

export function bloodPose(ms: number): BloodPose {
  return {
    flow: ease(ms, BLOOD_TIMES.flow),
    crest: ease(ms, BLOOD_TIMES.crest),
    aura: ease(ms, BLOOD_TIMES.aura),
  };
}

const FLOOR_Y = 120;
const CX = 160;
/** 벽감: 위가 둥근 움푹한 자리. 문장이 그 안에 있다. */
const NICHE = { half: 34, top: 14, bottom: 104 } as const;
const CREST = { y: 58, scale: 3 } as const;
/** 사람의 발. */
const FOOT_Y = 164;

/** 특성의 문장. 엇갈린 창, 성탑, 별, 말굽. */
const CRESTS: Record<TraitId, readonly string[]> = {
  spear: [
    "##.........##",
    "###.......###",
    ".###.....###.",
    "..###...###..",
    "....#...#....",
    ".....#.#.....",
    "......#......",
    ".....#.#.....",
    "....#...#....",
    "...#.....#...",
    "..#.......#..",
    ".#.........#.",
    "#...........#",
  ],
  fortress: [
    "#..#..#..#..#",
    "#############",
    ".###########.",
    ".###########.",
    "..#########..",
    "..###...###..",
    "..##.....##..",
    "..##.....##..",
    "..##.....##..",
    "..##.....##..",
    ".###.....###.",
    "#############",
    "#############",
  ],
  arcana: [
    "......#......",
    "......#......",
    ".....###.....",
    "..#..###..#..",
    "...#######...",
    "...##...##...",
    "#####.#.#####",
    "...##...##...",
    "...#######...",
    "..#..###..#..",
    ".....###.....",
    "......#......",
    "......#......",
  ],
  riding: [
    "...#######...",
    "..#########..",
    ".####...####.",
    ".###.....###.",
    "####.....####",
    "###.......###",
    "###.......###",
    "###.......###",
    "####.....####",
    ".###.....###.",
    ".####...####.",
    "..###...###..",
    ".####...####.",
  ],
};

function inNiche(x: number, y: number): boolean {
  const dx = Math.abs(x + 0.5 - CX);
  if (dx >= NICHE.half || y >= NICHE.bottom) return false;
  const round = 30 * (1 - Math.sqrt(1 - (dx / NICHE.half) ** 2));
  return y >= NICHE.top + round;
}

/** 묘의 방. 특성과 때가 달라도 같다. */
export function bloodHall(): Raster {
  const P = BLOOD_PAL;
  const r = new Raster(BLOOD_W, BLOOD_H);
  const rng = createRng(147);
  for (let y = 0; y < BLOOD_H; y++) {
    for (let x = 0; x < BLOOD_W; x++) {
      if (y >= FLOOR_Y) {
        r.set(x, y, dither(x, y, 0.55 - Math.abs(x - CX) / 260, P.floorDark, P.floor));
        continue;
      }
      r.set(x, y, dither(x, y, 0.7 - Math.abs(x - CX) / 190, P.wallDark, P.wall));
    }
  }
  // 벽돌의 이음매
  for (let y = 12; y < FLOOR_Y; y += 12) {
    r.rect(0, y, BLOOD_W, 1, P.seam);
    for (let x = (y / 12) % 2 === 0 ? 10 : 24; x < BLOOD_W; x += 28)
      r.rect(x, y - 11, 1, 11, P.seam);
  }
  // 벽감과 테두리
  for (let y = 0; y < NICHE.bottom; y++) {
    for (let x = CX - NICHE.half - 5; x < CX + NICHE.half + 5; x++) {
      if (inNiche(x, y)) r.set(x, y, P.niche);
      else if ([-4, 0, 4].some((dx) => inNiche(x + dx, y) || inNiche(x + dx, y + 4))) {
        r.set(x, y, P.frame);
      }
    }
  }
  // 묘석: 벽감 양옆에 둘씩 기대어 있다
  for (const x of [38, 84, 220, 266]) {
    r.rect(x, 70, 18, FLOOR_Y - 70, P.frameDark);
    r.rect(x + 1, 69, 16, FLOOR_Y - 69, P.frame);
    r.rect(x + 3, 67, 12, 2, P.frame);
    // 혈족의 뿔. 십자는 혈족을 몰아낸 교단의 것이라 쓰지 않는다.
    [3, 3, 4, 5, 7].forEach((dx, i) => {
      const half = i < 4 ? 2 : 3;
      r.rect(x + dx, 75 + i, half, 1, P.frameDark);
      r.rect(x + 18 - dx - half, 75 + i, half, 1, P.frameDark);
    });
    for (let i = 0; i < 3; i++)
      r.rect(x + 4, 92 + i * 5, 10 - Math.floor(rng.next() * 4), 1, P.frameDark);
  }
  // 제단
  r.rect(CX - 44, NICHE.bottom, 88, 5, P.frame);
  r.rect(CX - 40, NICHE.bottom + 5, 80, FLOOR_Y - NICHE.bottom - 5, P.frameDark);
  r.rect(0, FLOOR_Y, BLOOD_W, 1, P.seam);
  // 바닥의 홈
  for (const [x, y] of CHANNELS) r.set(x, y, P.seam);
  // 촛불 둘
  for (const x of [CX - 51, CX + 50]) {
    r.rect(x - 1, 98, 3, FLOOR_Y - 98 + 4, P.frameDark);
    r.rect(x - 4, 97, 9, 2, P.frameDark);
    r.rect(x - 1, 91, 3, 6, P.wax);
    r.rect(x, 87, 1, 4, P.flame);
    r.set(x - 1, 89, P.flame);
  }
  return r;
}

/** 사람의 발치에서 제단까지 이어지는 홈의 점. 흐르는 차례다. 가운데 하나와 양옆으로 굽은 둘. */
const CHANNELS: readonly (readonly [number, number])[] = (() => {
  const dots: [number, number][] = [];
  for (let y = FOOT_Y; y > FLOOR_Y; y--) {
    const t = (FOOT_Y - y) / (FOOT_Y - FLOOR_Y);
    const out = Math.round(34 * Math.sin(Math.PI * t) + 10 * t);
    for (const x of [CX - 1, CX, CX - out - 1, CX - out, CX + out, CX + out - 1]) dots.push([x, y]);
  }
  return dots;
})();

function drawCrest(r: Raster, trait: TraitId, lit: number): void {
  const [dim, mid, bright] = BLOOD_TRAIT[trait];
  const rows = CRESTS[trait];
  const s = CREST.scale;
  const x0 = CX - Math.floor((rows[0]!.length * s) / 2);
  const y0 = CREST.y - Math.floor((rows.length * s) / 2);
  rows.forEach((line, j) => {
    [...line].forEach((c, i) => {
      if (c !== "#") return;
      for (let y = y0 + j * s; y < y0 + (j + 1) * s; y++) {
        for (let x = x0 + i * s; x < x0 + (i + 1) * s; x++) {
          const base = lit <= 0 ? BLOOD_PAL.frame : dither(x, y, lit * 2, BLOOD_PAL.frame, dim);
          r.set(x, y, lit <= 0.5 ? base : dither(x, y, lit * 2 - 1, mid, bright));
        }
      }
    });
  });
}

/** 망토를 두른 사람의 뒷모습. 누구든 같은 그림이다. */
function inFigure(x: number, y: number): boolean {
  const dx = Math.abs(x + 0.5 - CX);
  const up = FOOT_Y - y;
  if (up < 0 || up > 62) return false;
  // 뿔, 머리, 어깨, 아래로 퍼지는 망토
  if (up > 54) return dx > 4 && dx < 8 && dx > 4 + (up - 54) / 3;
  if (up > 42) return dx < 6.5 - Math.max(0, up - 51) * 0.8;
  if (up > 40) return dx < 4;
  return dx < 11 + (40 - up) * 0.17;
}

/** 때와 특성에 따라 바뀌는 것: 홈의 빛, 문장, 사람과 둘레. 나머지는 비어 있다. */
export function bloodGlow(trait: TraitId, pose: BloodPose, figure: boolean): Raster {
  const [dim, mid, bright] = BLOOD_TRAIT[trait];
  const r = new Raster(BLOOD_W, BLOOD_H);
  // 문장의 빛이 벽감 안에 번진다
  if (pose.crest > 0) {
    for (let y = NICHE.top; y < NICHE.bottom; y++) {
      for (let x = CX - NICHE.half; x < CX + NICHE.half; x++) {
        const d = Math.hypot(x - CX, y - CREST.y) / 44;
        if (inNiche(x, y) && dither(x, y, (1 - d) * 0.75 * pose.crest, "", dim) !== "") {
          r.set(x, y, dim);
        }
      }
    }
  }
  drawCrest(r, trait, pose.crest);
  const shown = Math.floor(CHANNELS.length * pose.flow);
  for (let i = 0; i < shown; i++) {
    const [x, y] = CHANNELS[i]!;
    r.set(x, y, shown - i < 24 && pose.flow < 1 ? bright : mid);
  }
  if (!figure) return r;
  for (let y = FOOT_Y - 74; y <= FOOT_Y + 3; y++) {
    for (let x = CX - 34; x < CX + 34; x++) {
      if (inFigure(x, y)) {
        const edge = !inFigure(x - 1, y) || !inFigure(x + 1, y) || !inFigure(x, y - 1);
        r.set(x, y, edge && pose.aura > 0.3 ? bright : BLOOD_PAL.figure);
        continue;
      }
      const d = Math.hypot((x - CX) / 30, (y - (FOOT_Y - 30)) / 42);
      if (d < 1 && dither(x, y, (1 - d) * 1.1 * pose.aura, "", mid) !== "") r.set(x, y, mid);
    }
  }
  return r;
}
