import { describe, expect, it } from "vitest";
import { parseHex } from "@render/art/raster";
import { fighterLook, rampOf, readFaceColors } from "@render/duel/look";
import { POSES } from "@render/duel/pose";
import { FOOT_X, RIG_H, RIG_W, RigRaster, drawFighter } from "@render/duel/rig";

/** T94: 결투에 나서는 큰 장수의 생김새. */

const LIGHT = {
  front: "#80b8ff",
  frontAmount: 0.3,
  back: "#ff4860",
  backAmount: 0.5,
  flash: 0,
  wind: 4,
  time: 0,
};
const TROOPS = ["shield", "cavalry", "archer", "priest"] as const;

describe("결투 장수", () => {
  it("병종마다 무기가 다르고, 악마와 사람은 뿔로 나뉜다", () => {
    const a = TROOPS.map((troop) => fighterLook({ id: "u", side: "a", troop, general: false }));
    expect(a.map((l) => l.weapon)).toEqual(["sword", "spear", "blade", "staff"]);
    expect(a.every((l) => l.horns)).toBe(true);
    expect(fighterLook({ id: "u", side: "b", troop: "shield", general: false }).horns).toBe(false);
  });

  it("초상의 종족이 진영보다 앞선다. 우리 편 사람 장군에는 뿔이 없다", () => {
    const look = fighterLook({
      id: "g",
      side: "a",
      troop: "shield",
      general: true,
      face: { horns: false, longHair: true, hair: "#604020", skin: "#d0a080" },
    });
    expect(look).toMatchObject({ horns: false, longHair: true });
    expect(look.hair).toEqual(rampOf("#604020", 96));
  });

  it("아주 어두운 초상도 얼굴이 밤 배경에 묻히지 않게 밝힌다", () => {
    const mid = parseHex(rampOf("#140c10", 170)[2]!);
    expect(Math.max(...mid)).toBeGreaterThan(130);
    expect(rampOf("#ffffff")).toHaveLength(5);
  });

  it("초상의 머리와 뺨 자리에서 색을 읽는다", () => {
    const [w, h] = [60, 80];
    const data = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        data.set(y < h * 0.2 ? [200, 40, 20, 255] : [220, 180, 150, 255], (y * w + x) * 4);
      }
    }
    expect(readFaceColors(data, w, h)).toEqual({ hair: "#c82814", skin: "#dcb496" });
  });

  it("모든 병종과 자세가 도트 판 안에 그려진다", () => {
    const r = new RigRaster(RIG_W, RIG_H);
    for (const troop of TROOPS) {
      for (const general of [true, false]) {
        const look = fighterLook({ id: "u", side: "a", troop, general });
        for (const [id, pose] of Object.entries(POSES)) {
          drawFighter(r, pose, look, LIGHT);
          const cols = Array.from({ length: RIG_W }, (_, x) =>
            Array.from({ length: RIG_H }, (_, y) => r.data[(y * RIG_W + x) * 4 + 3]!).some(
              (v) => v > 0,
            ),
          );
          expect(cols[FOOT_X], `${troop} ${id}`).toBe(true);
          expect([cols[0], cols[RIG_W - 1]], `${troop} ${id} ${general}`).toEqual([false, false]);
        }
      }
    }
  });
});
