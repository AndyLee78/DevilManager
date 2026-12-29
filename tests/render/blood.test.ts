import { describe, expect, it } from "vitest";
import { BLOOD_STILL, BLOOD_TIMES, bloodGlow, bloodHall, bloodPose } from "@render/art/blood";
import { BLOOD_TRAIT } from "@render/palette";

/** 피가 깨어나는 장면(T147). */
const TRAITS = ["spear", "fortress", "arcana", "riding"] as const;

describe("피가 깨어나는 장면", () => {
  it("홈의 빛, 문장, 둘레의 차례로 밝아지고 끝은 멈춘 한 장과 같다", () => {
    expect(bloodPose(0)).toEqual({ flow: 0, crest: 0, aura: 0 });
    const mid = bloodPose(BLOOD_TIMES.flow[1]);
    expect(mid.flow).toBe(1);
    expect(mid.aura).toBe(0);
    expect(bloodPose(BLOOD_TIMES.end)).toEqual(BLOOD_STILL);
  });

  it("특성마다 문장이 다르고, 켜지기 전에는 특성의 빛이 없다", () => {
    expect(new Set(TRAITS.map((x) => bloodGlow(x, BLOOD_STILL, true).hash())).size).toBe(4);
    for (const x of TRAITS) {
      const dark = bloodGlow(x, bloodPose(0), true);
      const seen = new Set<number>();
      for (let i = 0; i < dark.data.length; i += 4) {
        seen.add((dark.data[i]! << 16) | (dark.data[i + 1]! << 8) | dark.data[i + 2]!);
      }
      for (const c of BLOOD_TRAIT[x]) expect(seen.has(parseInt(c.slice(1), 16)), c).toBe(false);
    }
  });

  it("아이면 사람을 그리지 않는다. 방의 색은 16개를 넘지 않는다", () => {
    expect(bloodGlow("spear", BLOOD_STILL, false).hash()).not.toBe(
      bloodGlow("spear", BLOOD_STILL, true).hash(),
    );
    expect(bloodHall().colorCount()).toBeLessThanOrEqual(16);
    expect(bloodHall().hash()).toBe(bloodHall().hash());
  });
});
