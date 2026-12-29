import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { CURRENT_SAVE_VERSION, migrate } from "@game/migrations";
import { parseSave, serializeGame } from "@game/save";
import { withoutPrinces } from "../helpers/princes";
import { withoutTrial } from "../helpers/trial";

/**
 * 세이브 25 → 26(T143 왕자).
 * v25-princes.json은 T133 코드로 finale-lab이 남긴 세이브다(13년 차 가을, 성년 왕자 일곱, 속국 하나).
 */

const content = loadContent();
const text = readFileSync("tests/fixtures/saves/v25-princes.json", "utf8");
type Raw = Record<string, unknown>;

function load() {
  const r = parseSave(text, content);
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

describe("세이브 25 → 26", () => {
  it("성년 왕자에게만 신상이 생기고 나머지는 그대로다", () => {
    const raw = JSON.parse(text) as Raw;
    expect(raw.saveVersion).toBe(25);
    const s = load();
    const royals = Object.values(s.kingdoms).flatMap((k) => k.royals);
    const adult = content.campaign.royals.adultAge;
    expect(royals.filter((r) => r.prince !== undefined)).toHaveLength(7);
    for (const r of royals) {
      expect(r.prince !== undefined).toBe(r.sex === "m" && r.age >= adult);
      if (r.sex === "m") expect(r.profile).toBeUndefined();
    }
    expect(withoutPrinces(withoutTrial(JSON.parse(serializeGame(s))))).toEqual({
      ...raw,
      saveVersion: CURRENT_SAVE_VERSION,
    });
  });

  it("이름이 겹치지 않고, 같은 세이브에서는 늘 같은 사람이 나온다", () => {
    const names = Object.values(load().kingdoms).flatMap((k) => [
      ...k.generals.map((g) => g.name),
      ...k.royals.flatMap((r) => r.prince?.name ?? r.profile?.name ?? []),
    ]);
    expect(new Set(names).size).toBe(names.length);
    expect(load()).toEqual(load());
  });

  it("입력을 바꾸지 않고, 다시 올려도 같다", () => {
    const raw = JSON.parse(text) as Raw;
    const up = migrate(raw, content);
    expect(JSON.stringify(raw)).toBe(JSON.stringify(JSON.parse(text)));
    if (!up.ok) throw new Error(up.error);
    expect(migrate(up.state, content)).toEqual(up);
  });
});
