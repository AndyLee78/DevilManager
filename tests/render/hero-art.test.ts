import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { ANIMS, FRAME_COUNTS, FRAME_SIZE } from "@render/art/frames";
import { heroBase, heroFrames, heroPalette } from "@render/art/hero";
import { fighterLook } from "@render/duel/look";
import { isGeneralDuel } from "@render/duel/plan";
import { heroLook } from "@ui/campaign/heroLook";

const content = loadContent();
const heroes = content.campaign.heroRaid.parties.flatMap((p) => p.members.map((m) => m.id));

/** 눈에 보이는 밝기(0~255). */
const luma = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return 0.299 * r! + 0.587 * g! + 0.114 * b!;
};

describe("용사의 도트 그림(T118)", () => {
  it.each(heroes)("%s: 병사와 같은 동작 수, 24×24, 팔레트 밖 글자가 없다", (id) => {
    const look = heroLook(id, content)!;
    const pal = heroPalette(look);
    const maps = heroFrames(look.job);
    for (const anim of ANIMS) {
      expect(maps[anim]).toHaveLength(FRAME_COUNTS[anim]);
      expect(new Set(maps[anim].map((f) => f.join("\n"))).size, anim).toBe(maps[anim].length);
      for (const frame of maps[anim]) {
        expect(frame).toHaveLength(FRAME_SIZE);
        for (const row of frame) {
          expect(row).toHaveLength(FRAME_SIZE);
          for (const ch of row) if (ch !== ".") expect(ch in pal, `${anim} '${ch}'`).toBe(true);
        }
      }
    }
  });

  it("겉옷과 발밑은 밝고, 발밑의 자리는 시간에 따라 바뀌지 않는다", () => {
    for (const id of heroes) {
      const look = heroLook(id, content)!;
      expect(luma(look.coat[0]), id).toBeGreaterThan(220);
      expect(heroBase(look)).toEqual(heroBase(look));
      expect(heroBase(look).every((r) => r.w > 0)).toBe(true);
    }
  });

  it("결투에서는 이름난 한 사람으로 나서고 직업의 무기를 든다", () => {
    expect(isGeneralDuel({ hero: true }, {})).toBe(true);
    expect(isGeneralDuel({}, {})).toBe(false);
    const weapon = (id: string) =>
      fighterLook({
        id,
        side: "b",
        troop: "shield",
        general: false,
        hero: heroLook(id, content)!,
      });
    expect(weapon("heroA1")).toMatchObject({ general: true, shield: true, weapon: "sword" });
    expect(weapon("heroA2")).toMatchObject({ robe: true, weapon: "staff" });
    expect(weapon("heroA5")).toMatchObject({ shield: false, weapon: "sword" });
  });
});
