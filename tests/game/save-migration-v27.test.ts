import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { autoSeason } from "@game/autoplay";
import { CURRENT_SAVE_VERSION, migrate } from "@game/migrations";
import { parseSave, serializeGame } from "@game/save";
import type { GameState } from "@game/types";
import { withoutTrial } from "../helpers/trial";

/**
 * 세이브 26 → 27(T146 혈통 각성).
 * v26-grown.json은 T145 코드로 v24-heroes.json을 26년 차 봄까지 돌린 세이브다. 첫 자식이 막 어른이 됐다.
 * v26-grown.next.json은 같은 코드로 2계절 더 돌린 결과다.
 */

const content = loadContent();
const read = (name: string) => readFileSync(`tests/fixtures/saves/${name}.json`, "utf8");
type Raw = Record<string, unknown> & GameState;

function load(name: string) {
  const r = parseSave(read(name), content);
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

describe("세이브 26 → 27", () => {
  it("군주와 어머니가 같은 특성이면 자식에게 그 특성을 돌려준다. 나머지는 그대로다", () => {
    const raw = JSON.parse(read("v26-grown")) as Raw;
    expect(raw.saveVersion).toBe(26);
    const s = withoutTrial(JSON.parse(serializeGame(load("v26-grown")))) as Raw;
    const child = s.player.generals.find((g) => g.origin === "family")!;
    expect(child).toMatchObject({ id: "arden-r1-c1", traits: ["spear"] });
    expect(child.bloodTrait).toBeUndefined();
    delete child.traits;
    // 성별은 세이브 28에서 이름으로 되찾는다(save-migration-v28.test.ts).
    delete child.sex;
    expect(s).toEqual({ ...raw, saveVersion: CURRENT_SAVE_VERSION });
  });

  it("어머니의 특성이 다르거나 가문에 없으면 지어내지 않는다", () => {
    for (const change of [
      (r: Raw) => void (r.family.find((m) => m.id === "arden-r1")!.profile.traits = ["riding"]),
      (r: Raw) => void (r.family = r.family.filter((m) => m.id !== "arden-r1")),
    ]) {
      const raw = JSON.parse(read("v26-grown")) as Raw;
      change(raw);
      const up = migrate(raw, content);
      if (!up.ok) throw new Error(up.error);
      const g = (up.state as Raw).player.generals.find((x) => x.origin === "family")!;
      expect(g.traits).toBeUndefined();
    }
  });

  it("입력을 바꾸지 않고, 다시 올려도 같다", () => {
    const raw = JSON.parse(read("v26-grown")) as Raw;
    const text = JSON.stringify(raw);
    const up = migrate(raw, content);
    expect(JSON.stringify(raw)).toBe(text);
    if (!up.ok) throw new Error(up.error);
    expect(migrate(up.state, content)).toEqual(up);
  });

  it("이어 한 결과가 버전 26 코드의 결과와 같다", () => {
    let s = load("v26-grown");
    for (let i = 0; i < 2; i += 1) {
      s = autoSeason(s, "conquestRuin", content, undefined, undefined, {
        formation: "advice",
        defend: true,
        train: "potential",
      }).state;
    }
    expect(s).toEqual(load("v26-grown.next"));
  });
});
