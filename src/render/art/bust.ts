import type { Side } from "@engine/battle/types";
import { BUST } from "@render/palette";
import { Raster } from "./raster";

/** 픽셀 흉상 크기(mockup.html bust()와 같다). */
export const BUST_W = 32;
export const BUST_H = 36;

export interface BustLook {
  demon: boolean;
  skin: readonly [string, string];
  cloth: readonly [string, string];
  hair: readonly [string, string];
}

function hashId(id: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

type Pair = readonly [string, string];

function pick(list: readonly Pair[], n: number): Pair {
  return list[n % list.length]!;
}

/** id마다 정해진 생김새. 악마 군단(a)은 뿔과 붉은 피부, 왕국군(b)은 사람. */
export function bustLook(id: string, side: Side): BustLook {
  const h = hashId(id);
  const demon = side === "a";
  return {
    demon,
    skin: pick(demon ? BUST.demonSkin : BUST.humanSkin, h),
    cloth: pick(demon ? BUST.demonCloth : BUST.humanCloth, h >>> 4),
    hair: pick(BUST.hair, h >>> 8),
  };
}

/** mockup.html의 bust()를 옮긴 것. 오른쪽(상대 쪽)을 보게 하려면 그릴 때 뒤집는다. */
export function bustRaster(look: BustLook): Raster {
  const r = new Raster(BUST_W, BUST_H);
  const cx = 16;
  const head = (x: number, y: number) => (x - cx) ** 2 / 30 + (y - 13) ** 2 / 42 < 1;
  const neck = (x: number, y: number) => y >= 18 && y < 23 && Math.abs(x - cx) < 3;
  const body = (x: number, y: number) => y >= 22 && Math.abs(x - cx) < (y - 18) * 1.6 + 4;
  for (let y = 0; y < BUST_H; y++) {
    for (let x = 0; x < BUST_W; x++) {
      let c: string = (x + y) % 2 === 0 && y > BUST_H * 0.55 ? BUST.bg2 : BUST.bg;
      if (body(x, y)) c = (x + y) % 2 === 0 && x > cx + 3 ? look.cloth[1] : look.cloth[0];
      else if (neck(x, y)) c = look.skin[1];
      else if (head(x, y)) c = x > cx + 2 && (x + y) % 2 === 0 ? look.skin[1] : look.skin[0];
      if (head(x, y) && (y < 10 || (y < 17 && Math.abs(x - cx) > 3))) {
        c = (x + y) % 3 === 0 ? look.hair[1] : look.hair[0];
      }
      if (look.demon && y >= 2 && y < 9) {
        const k = (8 - y) >> 1;
        if (x === cx - 5 - k || x === cx - 6 - k || x === cx + 5 + k || x === cx + 6 + k)
          c = BUST.horn;
      }
      r.set(x, y, c);
    }
  }
  const eye = look.demon ? BUST.eyeDemon : BUST.eyeHuman;
  r.rect(cx - 3, 13, 2, 1, eye);
  r.rect(cx + 2, 13, 2, 1, eye);
  r.rect(cx - 6, 23, 13, 1, look.demon ? BUST.collarDemon : BUST.collarHuman);
  return r;
}
