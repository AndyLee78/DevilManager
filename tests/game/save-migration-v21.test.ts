import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { withoutPrinces, withoutReportPrinces } from "../helpers/princes";
import { withoutTraditions } from "../helpers/traditions";
import { loadContent } from "@content/load";
import { autoRun } from "@game/autoplay";
import { CURRENT_SAVE_VERSION, migrate } from "@game/migrations";
import { parseSave, serializeGame } from "@game/save";
import { withoutTrial } from "../helpers/trial";
import { slowMinors } from "../helpers/prototypeWorld";

/**
 * 세이브 20 → 21(T117 용사 원정).
 * v20-coalition.json은 T116 코드(main 1e9e3ca)로 seed 16을 17년 가을까지 돌린 세이브다. 연합군이 선포해 있다.
 * v20-coalition.next.json은 같은 코드로 그 세이브를 불러 「속국 위주」로 2계절 더 돌린 결과다.
 * 새 봄의 위협도가 용사의 문턱 아래고 연합도 다시 맺어지므로 용사 판정은 없다.
 */

const content = slowMinors(loadContent());
const read = (name: string) => readFileSync(`tests/fixtures/saves/${name}.json`, "utf8");
type Raw = Record<string, unknown>;

function load(name: string) {
  const r = parseSave(read(name), content);
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

describe("세이브 20 → 21", () => {
  it("버전만 바뀌고 용사 원정도 쓰러진 용사도 없다", () => {
    const raw = JSON.parse(read("v20-coalition")) as Raw;
    expect(raw.saveVersion).toBe(20);
    const s = load("v20-coalition");
    expect(s.coalition).toBeDefined();
    expect(s.heroRaid).toBeUndefined();
    expect(s.fallenHeroes).toBeUndefined();
    expect(withoutTraditions(withoutPrinces(withoutTrial(JSON.parse(serializeGame(s)))))).toEqual({
      ...raw,
      saveVersion: CURRENT_SAVE_VERSION,
    });
  });

  it("입력을 바꾸지 않고, 다시 올려도 같다", () => {
    const raw = JSON.parse(read("v20-coalition")) as Raw;
    const text = JSON.stringify(raw);
    const up = migrate(raw, content);
    expect(JSON.stringify(raw)).toBe(text);
    if (!up.ok) throw new Error(up.error);
    expect(migrate(up.state, content)).toEqual(up);
  });

  it("이어 한 결과가 버전 20 코드의 결과와 같다", () => {
    const n = autoRun(load("v20-coalition"), 2, "conquestVassal", content).state;
    expect(withoutTraditions(withoutReportPrinces(n))).toEqual(
      withoutTraditions(load("v20-coalition.next")),
    );
  });
});
