import { describe, expect, it } from "vitest";
import type { TroopId } from "@engine/battle/types";
import { ANIMS, FRAME_COUNTS, FRAME_SIZE, frameMaps } from "@render/art/frames";
import { resolvePalette } from "@render/sprites";

const TROOPS: TroopId[] = ["shield", "priest", "archer", "cavalry"];

describe("병사 동작 프레임", () => {
  it.each(TROOPS)("%s: 동작별 프레임 수가 기획서 24.1.2절과 같다", (troop) => {
    const maps = frameMaps(troop);
    for (const anim of ANIMS) {
      expect(maps[anim]).toHaveLength(FRAME_COUNTS[anim]);
    }
  });

  it.each(TROOPS)("%s: 모든 프레임이 24×24이고 팔레트 밖 글자가 없다", (troop) => {
    const pal = { ...resolvePalette(troop, "a"), ".": "" };
    const palB = resolvePalette(troop, "b");
    for (const anim of ANIMS) {
      for (const frame of frameMaps(troop)[anim]) {
        expect(frame).toHaveLength(FRAME_SIZE);
        for (const row of frame) {
          expect(row).toHaveLength(FRAME_SIZE);
          for (const ch of row) {
            expect(ch in pal, `${troop} ${anim} '${ch}'`).toBe(true);
            if (ch !== ".") expect(ch in palB, `${troop} ${anim} b '${ch}'`).toBe(true);
          }
        }
      }
    }
  });

  it.each(TROOPS)("%s: 한 동작 안의 프레임은 서로 다르다", (troop) => {
    const maps = frameMaps(troop);
    for (const anim of ANIMS) {
      const keys = maps[anim].map((f) => f.join("\n"));
      expect(new Set(keys).size, anim).toBe(keys.length);
    }
    expect(maps.fall[1]!.join("")).not.toBe(maps.idle[0]!.join(""));
  });

  it("쓰러진 마지막 프레임은 바닥에 닿는다", () => {
    for (const troop of TROOPS) {
      const last = frameMaps(troop).fall[1]!;
      expect(/[^.]/.test(last[FRAME_SIZE - 1]!), troop).toBe(true);
    }
  });
});
