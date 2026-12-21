import { describe, expect, it } from "vitest";
import { loadAudio } from "@content/audio";
import picks from "../../tools/sfx/picks.json";
import { RECIPES, render, SFX_IDS, type SfxId } from "../../tools/sfx/recipes";
import { specError } from "../../tools/sfx/spec";
import { measure } from "../../tools/sfx/synth";

/** T87: 코드로 합성하는 효과음. 파일이 된 뒤의 규격은 `pnpm sfx check`가 잰다. */

describe("효과음 레시피", () => {
  it("목록의 효과음마다 후보가 셋 이상 있다", () => {
    const listed = Object.keys(loadAudio().sounds).filter((id) => id.startsWith("sfx."));
    expect([...SFX_IDS].sort()).toEqual(listed.sort());
    for (const id of SFX_IDS) expect(RECIPES[id].takes.length, id).toBeGreaterThanOrEqual(3);
  });

  it.each(SFX_IDS)("%s: 후보가 모두 규격(길이, 앞 무음, 최대 음량)에 맞고 소리가 난다", (id) => {
    for (const take of RECIPES[id].takes.keys()) {
      const data = render(id, take);
      const m = measure(data);
      expect(specError(id, m), `${id} ${take}`).toBeUndefined();
      expect(data.every(Number.isFinite), `${id} ${take}`).toBe(true);
      // 맞춘 크기에서 크게 벗어나면 잘렸거나 비었다.
      expect(Math.abs(m.loud - RECIPES[id].level.loud), `${id} ${take}`).toBeLessThan(2.5);
    }
  });

  it("같은 레시피는 늘 같은 소리다", () => {
    expect(render("sfx.unit.rout", 0)).toEqual(render("sfx.unit.rout", 0));
  });

  it("고른 것은 후보 안에 있고, 고른 소리만 목록에서 켜져 있다", () => {
    const chosen = picks as Partial<Record<SfxId, number>>;
    const { sounds } = loadAudio();
    for (const id of SFX_IDS) {
      if (chosen[id] !== undefined) expect(RECIPES[id].takes[chosen[id]], id).toBeDefined();
      expect(sounds[id].ready, id).toBe(chosen[id] !== undefined);
    }
  });
});
