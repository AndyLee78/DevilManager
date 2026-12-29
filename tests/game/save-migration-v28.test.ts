import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { autoSeason } from "@game/autoplay";
import { CURRENT_SAVE_VERSION, migrate } from "@game/migrations";
import { parseSave, serializeGame } from "@game/save";
import type { GameState } from "@game/types";

/**
 * 세이브 27 → 28(T148 외교 혼인과 동맹).
 * v27-grown.json은 T147 코드로 v26-grown.json을 다시 저장한 세이브다. 다 자란 자식이 하나 있다.
 * v27-grown.next.json은 같은 코드로 2계절 더 돌린 결과다.
 */

const content = loadContent();
const read = (name: string) => readFileSync(`tests/fixtures/saves/${name}.json`, "utf8");
type Raw = Record<string, unknown> & GameState;

function load(name: string) {
  const r = parseSave(read(name), content);
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

describe("세이브 27 → 28", () => {
  it("다 자란 자식의 성별을 이름에서 되찾는다. 나머지는 그대로고 동맹은 없다", () => {
    const raw = JSON.parse(read("v27-grown")) as Raw;
    expect(raw.saveVersion).toBe(27);
    const s = JSON.parse(serializeGame(load("v27-grown"))) as Raw;
    const child = s.player.generals.find((g) => g.origin === "family")!;
    expect(child.sex).toBe("m");
    delete child.sex;
    expect(s).toEqual({ ...raw, saveVersion: CURRENT_SAVE_VERSION });
    expect(s.alliance).toBeUndefined();
  });

  it("이름으로 알 수 없으면 지어내지 않는다. 입력은 바꾸지 않는다", () => {
    const raw = JSON.parse(read("v27-grown")) as Raw;
    raw.player.generals.find((g) => g.origin === "family")!.name = "?";
    const text = JSON.stringify(raw);
    const up = migrate(raw, content);
    expect(JSON.stringify(raw)).toBe(text);
    if (!up.ok) throw new Error(up.error);
    const g = (up.state as Raw).player.generals.find((x) => x.origin === "family")!;
    expect(g.sex).toBeUndefined();
    expect(migrate(up.state, content)).toEqual(up);
  });

  it("이어 한 결과가 버전 27 코드의 결과와 같다", () => {
    let s = load("v27-grown");
    for (let i = 0; i < 2; i += 1) {
      s = autoSeason(s, "conquestRuin", content, undefined, undefined, {
        formation: "advice",
        defend: true,
        train: "potential",
      }).state;
    }
    expect(s).toEqual(load("v27-grown.next"));
  });
});
