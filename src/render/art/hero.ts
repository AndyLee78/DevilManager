import type { HeroJob } from "@content/schema";
import type { Side } from "@engine/battle/types";
import { PAL_BASE, SIDE_PALETTE } from "@render/palette";
import { bakeFrame, footFrames, type Anim } from "./frames";
import type { Coat } from "./flag";

/**
 * 용사의 도트 그림(T118, 기획서 21.2절). 부대가 아니라 한 사람이라 혼자 서고, 병사보다 조금 크고 망토를 두른다.
 * 겉옷은 늘 밝은 색이고 발밑에 밝은 자리를 깔아 어두운 땅과 부대 사이에서 갈라 보인다.
 * 오른쪽을 보는 24×24 지도다. a·A 머리, h·H 밝은 겉옷, c·C 파티의 색.
 */
export interface HeroLook {
  job: HeroJob;
  coat: Coat;
  accent: Coat;
  hair: Coat;
}

const PLATE = [
  "........................",
  "........kkkkk...........",
  ".......kaaaaak..........",
  "......kaaaaaaak.........",
  "......kaaAasssk.........",
  "......kaAasksek.........",
  "......kaAsssssk.........",
  ".......kkSsssk..........",
  "......kkkkSSkk..........",
  "....kkhhkwmmwmkk........",
  "...khhhkwmmcmmmmk.......",
  "...khhhkmmcccmkmk.......",
  "..khhhHkmmmcmmkssk......",
  "..khhhHkMmmcmMkssk......",
  "..khhHHkkgggggkkk.......",
  "..khhHHkchhchhck........",
  ".khhhHHkchhchhck........",
  ".khhHHHkhhkkhhk.........",
  ".khhHHkkmmk.kmmk........",
  ".khHHHk.kmMk.kmMk.......",
  "..kkkk..kmMk.kmMk.......",
  "........kMMkk.kMMkk.....",
  "........kkkkk.kkkkk.....",
  "........................",
] as const;

const ROBE = [
  "........................",
  "........kkkkk...........",
  ".......khhhhhk..........",
  "......khhaaaahk.........",
  "......khaAasssk.........",
  "......khaAsksek.........",
  "......khAsssssk.........",
  "......khhkSssk..........",
  "......kkhhkSkk..........",
  ".....khhhcccchkk........",
  "....khhhhhcchhhhk.......",
  "....khhHhhcchhkhhk......",
  "...khhHkhhcchhkkssk.....",
  "...khhHkhhcchhhksSk.....",
  "...khHHkggggggggkk......",
  "...khHHkhhcchhhk........",
  "..khhHHkhhcchhhk........",
  "..khhHkhhhcchhhhk.......",
  "..khHHkhHhcchhhhk.......",
  "..khHHkhHhcchhhhhk......",
  "...kkkkhHHcchhhhhk......",
  "......kcccccccccck......",
  "......kkkkkkkkkkkk......",
  "........................",
] as const;

const LIGHT = [
  "........................",
  "........kkkkk...........",
  ".......khhhhhk..........",
  "......khhaaaahk.........",
  "......khaAasssk.........",
  "......khaAsksek.........",
  "......khhAssssk.........",
  ".......khhSssk..........",
  "......kkhhhkkk..........",
  "....kkhhhhcckk..........",
  "...khhhHkbbcchk.........",
  "...khhHkbbbbcckkk.......",
  "..khhhHkbbbcbbkssk......",
  "..khhHHkbbcbbbkkkk......",
  "..khhHHkkggggkk.........",
  "..khHHkccbbbbck.........",
  ".khhHHkcbbbbbck.........",
  ".khHHk.kbbkkbbk.........",
  "..kkk..kbbk.kbbk........",
  ".......kBbk.kBbk........",
  ".......kBBk..kBBk.......",
  ".......kBBkk.kBBkk......",
  ".......kkkkk.kkkkk......",
  "........................",
] as const;

/** 든 것. 몸 위에 덧그린다. 둘째는 내지르는 순간에만 더하는 것이다. */
const ARMS: Record<HeroJob, readonly [readonly string[], readonly string[]]> = {
  // 큰 방패와 곧은 검.
  knight: [
    [
      "..................k.....",
      ".................kwk....",
      ".................kwk....",
      ".................kwk....",
      ".................kwk....",
      ".................kwk....",
      ".................kwk....",
      ".................kwk....",
      ".................kwk....",
      "...............kgggggk..",
      ".............kkkkkbkk...",
      "............kwwwwwwk....",
      "............kwhcchwk....",
      "............kwhcchwk....",
      "............kwccccwk....",
      "............kwccccwk....",
      "............kwhcchwk....",
      ".............kwhhwk.....",
      "..............kwwk......",
      "...............kk.......",
    ],
    ["", "....................yy..", "....................y.y.", "......................y."],
  ],
  // 어깨에 닿는 큰 검.
  swordsman: [
    [
      "....................kkk.",
      "...................kwwk.",
      "..................kwwmk.",
      ".................kwwmk..",
      "................kwwmk...",
      "...............kwwmk....",
      "..............kwwmk.....",
      "..............kwmk......",
      ".............kwwmk......",
      ".............kwmk.......",
      "............kgggggk.....",
      ".............kgkkk......",
      "..............kbk.......",
    ],
    [
      "................yyy.....",
      "...................y....",
      ".....................y..",
      "......................y.",
      "......................y.",
      "......................y.",
      ".....................y..",
      "....................y...",
    ],
  ],
  // 끝에 빛이 맺힌 성물 지팡이.
  priest: [
    [
      "..................kkk...",
      ".................kgygk..",
      "................kgyyygk.",
      ".................kgygk..",
      "..................kgk...",
      "..................kbk...",
      "..................kbk...",
      "..................kbk...",
      "..................kbk...",
      "..................kbk...",
      "..................kbk...",
      "..................kbk...",
      "..................kbk...",
      "..................kbk...",
      "..................kbk...",
      "..................kbk...",
      "..................kbk...",
      "..................kbk...",
      "..................kbk...",
      "..................kbk...",
      "..................kbk...",
      "..................kkk...",
    ],
    ["................y...y...", "", "...............y.....y..", "", "................y...y..."],
  ],
  // 굽은 나무 지팡이와 파티 색의 보석.
  mage: [
    [
      ".................kkkk...",
      "................kbbbbk..",
      "................kbkkbbk.",
      "................kkcckbk.",
      ".................kcckbk.",
      "..................kkbk..",
      "..................kbk...",
      "..................kbk...",
      "..................kbk...",
      "..................kbk...",
      "..................kbk...",
      "..................kbk...",
      "..................kbk...",
      "..................kbk...",
      "..................kbk...",
      "..................kbk...",
      "..................kbk...",
      "..................kbk...",
      "..................kbk...",
      "..................kbk...",
      "..................kbk...",
      "..................kkk...",
    ],
    [
      "",
      "",
      "...............f.f......",
      "..................yy....",
      "...............f.yy.....",
      "................f.......",
    ],
  ],
  // 키만 한 활.
  archer: [
    [
      "",
      "..................kk....",
      "..................kbk...",
      "..................wkbk..",
      "..................w.kbk.",
      "..................w..kbk",
      "..................w..kbk",
      "..................w..kbk",
      "..................w..kbk",
      "..................w..kbk",
      "..................w..kbk",
      "..................w..kbk",
      "..................w.kkgk",
      "..................w.kkgk",
      "..................w..kbk",
      "..................w..kbk",
      "..................w..kbk",
      "..................w..kbk",
      "..................w.kbk.",
      "..................wkbk..",
      "..................kbk...",
      "..................kk....",
    ],
    ["", "", "", "", "", "", "", "", "", "", "", "", "..............bbbbbbbbww"],
  ],
  // 쌍검.
  ranger: [
    [
      "",
      "",
      "",
      "",
      "",
      "",
      "....................kk..",
      "...................kwwk.",
      "..................kwmk..",
      ".................kwmk...",
      "................kwmk....",
      "................kgk.....",
      "",
      "",
      "...............kkk......",
      "...............kgkkkk...",
      "...............kkwwwwk..",
      ".................kkkk...",
    ],
    [
      "",
      "",
      "",
      "",
      "",
      "...................yyy..",
      "......................y.",
      "",
      "",
      "",
      "",
      "",
      "",
      "......................y.",
      "",
      "",
      ".......................y",
    ],
  ],
};

const BODY: Record<HeroJob, { rows: readonly string[]; leg: number }> = {
  knight: { rows: PLATE, leg: 18 },
  swordsman: { rows: PLATE, leg: 18 },
  priest: { rows: ROBE, leg: 20 },
  mage: { rows: ROBE, leg: 20 },
  archer: { rows: LIGHT, leg: 17 },
  ranger: { rows: LIGHT, leg: 17 },
};

const frames = new Map<HeroJob, Record<Anim, string[][]>>();

/** 직업마다의 동작 지도. 병사와 같은 동작 수다(기획서 24.1.2절). */
export function heroFrames(job: HeroJob): Record<Anim, string[][]> {
  let hit = frames.get(job);
  if (hit === undefined) {
    const { rows, leg } = BODY[job];
    const [held, strike] = ARMS[job];
    hit = footFrames(rows, held, strike, leg);
    frames.set(job, hit);
  }
  return hit;
}

export function heroPalette(look: HeroLook): Record<string, string> {
  return {
    ...PAL_BASE,
    // 살갗은 언제나 사람의 것이다.
    ...SIDE_PALETTE.b,
    m: "#c4cad6",
    M: "#7d8598",
    h: look.coat[0],
    H: look.coat[1],
    c: look.accent[0],
    C: look.accent[1],
    a: look.hair[0],
    A: look.hair[1],
  };
}

/** 같은 생김새를 가르는 키. */
export function heroKey(look: HeroLook): string {
  return `${look.job}:${look.coat.join()}:${look.accent.join()}:${look.hair.join()}`;
}

const canvases = new Map<string, HTMLCanvasElement>();

export function heroCanvas(
  look: HeroLook,
  side: Side,
  anim: Anim,
  index: number,
): HTMLCanvasElement {
  const key = `${heroKey(look)}:${side}:${anim}:${index}`;
  let cv = canvases.get(key);
  if (cv === undefined) {
    cv = bakeFrame(heroFrames(look.job)[anim][index]!, heroPalette(look), side === "b");
    canvases.set(key, cv);
  }
  return cv;
}

export interface BaseRect {
  x: number;
  y: number;
  w: number;
  color: string;
  alpha: number;
}

/** 발밑의 밝은 자리. 가운데가 (0, 0)인 납작한 원이고 테두리는 파티의 색이다. */
export function heroBase(look: HeroLook): BaseRect[] {
  const out: BaseRect[] = [];
  [7, 11, 13, 14, 13, 11, 7].forEach((half, i) => {
    const y = i - 5;
    const next = [0, 7, 11, 13, 13, 11, 7][i]!;
    out.push({ x: -half, y, w: half * 2, color: look.coat[0], alpha: 0.42 });
    // 윗줄과 아랫줄은 통째로, 가운데 줄은 양 끝만 테두리다.
    const edge = i === 0 || i === 6 ? half : Math.max(2, half - next);
    out.push({ x: -half, y, w: edge, color: look.accent[0], alpha: 0.95 });
    out.push({ x: half - edge, y, w: edge, color: look.accent[0], alpha: 0.95 });
  });
  return out;
}
