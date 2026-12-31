import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { withoutPrinces, withoutReportPrinces } from "../helpers/princes";
import { withoutTraditions } from "../helpers/traditions";
import { loadContent } from "@content/load";
import { autoRun } from "@game/autoplay";
import { CURRENT_SAVE_VERSION, migrate } from "@game/migrations";
import { parseSave, serializeGame } from "@game/save";
import { withoutTrial } from "../helpers/trial";
import { noMeridanRoad, slowMinors } from "../helpers/prototypeWorld";

/**
 * 세이브 19 → 20(T114 연합군).
 * v19-demon.json은 T113 코드(main f0f2d61)로 seed 3을 「속국 위주」 방침으로 24계절 돌린 세이브다.
 * v19-demon.next.json은 같은 코드로 그 세이브를 불러 2계절 더 돌린 결과다.
 */

const content = noMeridanRoad(slowMinors(loadContent()));
const read = (name: string) => readFileSync(`tests/fixtures/saves/${name}.json`, "utf8");
type Raw = Record<string, unknown>;

function load(name: string) {
  const r = parseSave(read(name), content);
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

describe("세이브 19 → 20", () => {
  it("버전만 바뀌고 연합군도 빼앗긴 땅도 없다", () => {
    const raw = JSON.parse(read("v19-demon")) as Raw;
    expect(raw.saveVersion).toBe(19);
    const s = load("v19-demon");
    expect(s.coalition).toBeUndefined();
    expect(s.occupied).toBeUndefined();
    expect(withoutTraditions(withoutPrinces(withoutTrial(JSON.parse(serializeGame(s)))))).toEqual({
      ...raw,
      saveVersion: CURRENT_SAVE_VERSION,
    });
  });

  it("입력을 바꾸지 않고, 다시 올려도 같다", () => {
    const raw = JSON.parse(read("v19-demon")) as Raw;
    const text = JSON.stringify(raw);
    const up = migrate(raw, content);
    expect(JSON.stringify(raw)).toBe(text);
    if (!up.ok) throw new Error(up.error);
    expect(migrate(up.state, content)).toEqual(up);
  });

  it("이어 한 결과가 버전 19 코드의 결과와 같다", () => {
    const n = autoRun(load("v19-demon"), 2, "conquestVassal", content).state;
    expect(withoutReportPrinces(n)).toEqual(load("v19-demon.next"));
  });
});
