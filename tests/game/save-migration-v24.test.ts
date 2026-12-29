import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { autoSeason } from "@game/autoplay";
import { CURRENT_SAVE_VERSION, migrate } from "@game/migrations";
import { parseSave, serializeGame } from "@game/save";
import { forgeError } from "@game/workshop";
import { withoutPrinces, withoutReportPrinces } from "../helpers/princes";
import { withoutTrial } from "../helpers/trial";

/**
 * 세이브 23 → 24(T128 공방).
 * v23-heroes.json은 T127 코드(main 108e1be)로 v22-heroes.json을 1계절 더 돌린 세이브다.
 * v23-heroes.next.json은 같은 코드로 2계절 더 돌린 결과다.
 */

const content = loadContent();
const read = (name: string) => readFileSync(`tests/fixtures/saves/${name}.json`, "utf8");
type Raw = Record<string, unknown>;

function load(name: string) {
  const r = parseSave(read(name), content);
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

describe("세이브 23 → 24", () => {
  it("버전만 바뀐다. 공방은 없고, 지어야 벼릴 수 있다", () => {
    const raw = JSON.parse(read("v23-heroes")) as Raw;
    expect(raw.saveVersion).toBe(23);
    const s = load("v23-heroes");
    expect(s.player.workshop).toBeUndefined();
    expect(forgeError(s, "archer", content)).toBe("noWorkshop");
    expect(withoutPrinces(withoutTrial(JSON.parse(serializeGame(s))))).toEqual({
      ...raw,
      saveVersion: CURRENT_SAVE_VERSION,
    });
  });

  it("입력을 바꾸지 않고, 다시 올려도 같다", () => {
    const raw = JSON.parse(read("v23-heroes")) as Raw;
    const text = JSON.stringify(raw);
    const up = migrate(raw, content);
    expect(JSON.stringify(raw)).toBe(text);
    if (!up.ok) throw new Error(up.error);
    expect(migrate(up.state, content)).toEqual(up);
  });

  it("이어 한 결과가 버전 23 코드의 결과와 같다: 자동 진행은 벼리지 않는다", () => {
    let s = load("v23-heroes");
    for (let i = 0; i < 2; i += 1) {
      s = autoSeason(s, "conquestRuin", content, undefined, undefined, {
        formation: "advice",
        defend: true,
        train: "potential",
      }).state;
    }
    expect(withoutReportPrinces(s)).toEqual(load("v23-heroes.next"));
  });
});
