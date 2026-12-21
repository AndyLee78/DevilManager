import type { Side, TroopId } from "@engine/battle/types";
import type { Coat } from "./art/flag";
import { PAL_BASE, SIDE_PALETTE, SILHOUETTE, TROOP_COLORS } from "./palette";

/** Pixel maps from docs/style/battle-sample.html (face right). */
export const SPR: Record<string, readonly string[]> = {
  shield: [
    "................",
    "..............k.",
    ".............kwk",
    "....kkkk.....kmk",
    "...kmwmmk.....b.",
    "..kmmmmmMk....b.",
    "..khhhhhhk....b.",
    "..kMkskeek....b.",
    "...kksSssk....b.",
    "....kkSSk.....b.",
    "...kcchhkkkkkkb.",
    "..kcCchhkmmwmmmk",
    "..kcCchhkmccccMk",
    "..kcCchkmmcggcMk",
    "..ksCchkmmcggcMk",
    "..kskhhkmmccccMk",
    "...kkbgbkmmmmmMk",
    "...kHhhhkMmmmMk.",
    "...kHhkHhkMMMk..",
    "...kHk.kHkkkk...",
    "..kMmk..kMmk....",
    "..kBbk..kBbbk...",
    "..kkkk..kkkkk...",
    "................",
  ],
  priest: [
    "...........kkk..",
    "..........kyyyk.",
    "..........kygyk.",
    "...........kgk..",
    "....kkkk....kb..",
    "...kccCck...kb..",
    "..kccccCCk..kb..",
    "..kcCkseek..kb..",
    "..kcCksSsk..kb..",
    "..kcCkkSSk..kb..",
    "..kccCkkk...kb..",
    "..kcchhhhkkkSb..",
    "..kcchhhhhhkSb..",
    "..kcChhhwhhhkb..",
    "..kcChhwghhk.b..",
    "...kChhhwhhk.b..",
    "...kchhhhhhk.b..",
    "...kchhhhhhhkb..",
    "...kcHhhhhhhkb..",
    "..kcHHhhhhhhhkb.",
    "..kcHHhhhhhhhhk.",
    "..kkHHHhhhhhhhk.",
    "...kkkkkkkkkkkk.",
    "................",
  ],
  archer: [
    "................",
    "...........kk...",
    "....kkkk....kbk.",
    "...khhhhk....kbk",
    "..khhhhhHk...kbk",
    "..khHkseek....kb",
    "..kHHksSsk....kb",
    "..kBk.kSSk....kb",
    "..kBkkcckk..kkkb",
    "..kBkcccCcksSskb",
    "..kBkcccCkkkk.kb",
    "..kBkcchhk....kb",
    "..kBkcchhk....kb",
    "...kkcchhk...kbk",
    "....kbgbbk...kbk",
    "....kcccCk..kbk.",
    "....kcckCk...kk.",
    "....kCk.kCk.....",
    "....kBk..kBk....",
    "...kBBk..kBBk...",
    "...kkkk..kkkk...",
    "................",
    "................",
    "................",
  ],
  cavalry: [
    "........................",
    "..........kkk...........",
    ".........kmwmk..........",
    ".........khhhk..........",
    ".........kseek.....k....",
    "..........kSk.....kgk...",
    ".........kcchk....kmk...",
    "........kcCchkkkkkkmk...",
    "........kcCchhskkb.k....",
    "...kk...kkcchkk.kbk.....",
    "..kBBk.kcCcchk..kkkBk...",
    "..kBkkkhhhhhhhkkkkBBBk..",
    "..kBkbbbbbbbbbbbbbkBBek.",
    "...kkbbbbbbbbbbbbbbbbBk.",
    "....kbbbbbbbbbbbbbbbbkk.",
    "....kbBbbbbbbbbbbbBbk...",
    ".....kBBbbbbbbbbBBBk....",
    ".....kbkBk.....kbkBk....",
    ".....kbk.kb...kbk.kbk...",
    "....kbk..kbk..kbk..kbk..",
    "....kBk...kBk.kBk...kBk.",
    "...kkk....kkkkkk...kkk..",
    "........................",
    "........................",
  ],
};

const SPRITE_ALIAS: Record<TroopId, keyof typeof SPR> = {
  shield: "shield",
  priest: "priest",
  archer: "archer",
  cavalry: "cavalry",
  scout: "archer",
  band: "cavalry",
  mage: "priest",
};

export function spriteKey(troop: TroopId): keyof typeof SPR {
  return SPRITE_ALIAS[troop];
}

export function squadCount(troop: TroopId): number {
  return spriteKey(troop) === "cavalry" ? 2 : 3;
}

export function squadStep(troop: TroopId): number {
  return spriteKey(troop) === "cavalry" ? 22 : 15;
}

/** coat가 있으면 그 진영의 군복을 소속색으로 바꾼다(기획서 24.1.2절). 병종 색과 살갗은 그대로다. */
export function resolvePalette(troop: TroopId, side: Side, coat?: Coat): Record<string, string> {
  const key = spriteKey(troop);
  const colors = TROOP_COLORS[key] ?? TROOP_COLORS.shield!;
  return {
    ...PAL_BASE,
    ...SIDE_PALETTE[side],
    ...(coat === undefined ? {} : { h: coat[0], H: coat[1] }),
    c: colors[0],
    C: colors[1],
  };
}

export function bakeSpriteCanvas(
  troop: TroopId,
  side: Side,
  options?: { silhouette?: boolean; coat?: Coat },
): HTMLCanvasElement {
  const key = spriteKey(troop);
  const rows = SPR[key]!;
  const flip = side === "b";
  const W = rows[0]!.length;
  const H = rows.length;
  const pal = resolvePalette(troop, side, options?.coat);
  const cv = document.createElement("canvas");
  cv.width = W;
  cv.height = H;
  const ctx = cv.getContext("2d");
  if (ctx === null) {
    throw new Error("2d context unavailable");
  }
  const silhouette = options?.silhouette === true;
  for (let y = 0; y < H; y++) {
    const row = rows[y]!;
    for (let i = 0; i < W; i++) {
      const ch = row[i] ?? ".";
      if (ch === ".") {
        continue;
      }
      ctx.fillStyle = silhouette ? SILHOUETTE : (pal[ch] ?? "#ff00ff");
      ctx.fillRect(flip ? W - 1 - i : i, y, 1, 1);
    }
  }
  return cv;
}

const textureCache = new Map<string, HTMLCanvasElement>();

export function cachedSpriteCanvas(
  troop: TroopId,
  side: Side,
  silhouette = false,
  coat?: Coat,
): HTMLCanvasElement {
  const key = `${spriteKey(troop)}:${side}:${silhouette ? "s" : (coat?.join() ?? "c")}`;
  const hit = textureCache.get(key);
  if (hit !== undefined) {
    return hit;
  }
  const baked = bakeSpriteCanvas(troop, side, {
    silhouette,
    ...(coat === undefined ? {} : { coat }),
  });
  textureCache.set(key, baked);
  return baked;
}

/** Clear bake cache (tests / HMR). */
export function clearSpriteCache(): void {
  textureCache.clear();
}
