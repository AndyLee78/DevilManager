import { DUEL_MARK, PAL_BASE } from "@render/palette";

/** 우두머리 표시(T102): 배치 화면의 우두머리 칸과 전투 중의 우두머리 부대 옆에 뜨는 왕관. */
const ROWS = [
  "....#....",
  "#..###..#",
  "#...#...#",
  "##.###.##",
  "#########",
  "#########",
  ".#######.",
] as const;

export const CROWN_W = 9;
export const CROWN_H = ROWS.length;

interface Pen {
  rect: (x: number, y: number, w: number, h: number) => { fill: (color: string) => unknown };
}

/** 가운데 아래가 (x, y)인 왕관. 부대와 안개에 묻히지 않게 검은 테를 먼저 깐다. */
export function drawCrown(pen: Pen, x: number, y: number, scale = 1): void {
  const left = Math.round(x - (CROWN_W * scale) / 2);
  const top = Math.round(y - CROWN_H * scale);
  const dots = ROWS.flatMap((line, r) =>
    [...line].flatMap((c, i) => (c === "#" ? [{ x: left + i * scale, y: top + r * scale }] : [])),
  );
  for (const d of dots) pen.rect(d.x - 1, d.y - 1, scale + 2, scale + 2).fill(PAL_BASE.k);
  for (const d of dots) pen.rect(d.x, d.y, scale, scale).fill(DUEL_MARK);
}
