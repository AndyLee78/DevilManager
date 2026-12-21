import { DUEL_MARK, FX } from "@render/palette";

/** 겹침 칸의 표시(T91). plain은 유불리를 말하지 않는 표시다(연습 전투). 색만으로 구분하지 않도록 모양이 다르다. */
export type DuelGlyph = "plain" | "good" | "even" | "bad" | "unknown";

const COLOR: Record<DuelGlyph, string> = {
  plain: DUEL_MARK,
  good: DUEL_MARK,
  even: FX.shot,
  bad: FX.hpLow,
  unknown: FX.shot,
};

/** 7×7 점 그림. 위로 뾰족하면 유리, 아래면 불리, 네모는 접전, 물음표는 모름. */
const DOTS: Record<DuelGlyph, readonly string[]> = {
  plain: ["..###..", ".#####.", "#######", "#######", "#######", ".#####.", "..###.."],
  good: ["...#...", "...#...", "..###..", "..###..", ".#####.", ".#####.", "#######"],
  even: [".......", ".#####.", ".#####.", ".#####.", ".#####.", ".#####.", "......."],
  bad: ["#######", ".#####.", ".#####.", "..###..", "..###..", "...#...", "...#..."],
  unknown: [".#####.", "##...##", ".....##", "...###.", "...##..", ".......", "...##.."],
};

export const GLYPH_SIZE = 7;

export interface GlyphDot {
  x: number;
  y: number;
  color: string;
}

/** 가운데가 (0, 0)인 점들. */
export function glyphDots(glyph: DuelGlyph): GlyphDot[] {
  const half = (GLYPH_SIZE - 1) / 2;
  return DOTS[glyph].flatMap((line, y) =>
    [...line].flatMap((c, x) =>
      c === "#" ? [{ x: x - half, y: y - half, color: COLOR[glyph] }] : [],
    ),
  );
}
