import type { Graphics } from "pixi.js";

/** 3×5 픽셀 숫자. 피해·치유 수치와 용사의 결투 배율(x1.5)을 그린다. */
const GLYPHS: Record<string, readonly string[]> = {
  "0": ["###", "#.#", "#.#", "#.#", "###"],
  "1": [".#.", "##.", ".#.", ".#.", "###"],
  "2": ["###", "..#", "###", "#..", "###"],
  "3": ["###", "..#", ".##", "..#", "###"],
  "4": ["#.#", "#.#", "###", "..#", "..#"],
  "5": ["###", "#..", "###", "..#", "###"],
  "6": ["###", "#..", "###", "#.#", "###"],
  "7": ["###", "..#", ".#.", ".#.", ".#."],
  "8": ["###", "#.#", "###", "#.#", "###"],
  "9": ["###", "#.#", "###", "..#", "###"],
  "+": ["...", ".#.", "###", ".#.", "..."],
  x: ["...", "#.#", ".#.", "#.#", "..."],
  ".": ["...", "...", "...", "...", ".#."],
  "-": ["...", "...", "###", "...", "..."],
};

export function digitsWidth(text: string): number {
  return Math.max(0, text.length * 4 - 1);
}

/** 윤곽(outline 색)을 두른 숫자를 (x, y) 왼쪽 위부터 찍는다. */
export function drawDigits(
  g: Graphics,
  x: number,
  y: number,
  text: string,
  color: string,
  outline: string,
): void {
  const draw = (ox: number, oy: number, c: string) => {
    let cx = x + ox;
    for (const ch of text) {
      const glyph = GLYPHS[ch];
      if (glyph !== undefined) {
        glyph.forEach((row, gy) => {
          for (let gx = 0; gx < row.length; gx++) {
            if (row[gx] === "#") g.rect(cx + gx, y + oy + gy, 1, 1).fill(c);
          }
        });
      }
      cx += 4;
    }
  };
  for (const [ox, oy] of [
    [-1, 0],
    [1, 0],
    [0, -1],
    [0, 1],
  ] as const) {
    draw(ox, oy, outline);
  }
  draw(0, 0, color);
}
