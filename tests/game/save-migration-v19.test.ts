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
 * 세이브 18 → 19(T108 엔딩).
 * v18-demon.json은 T107 코드(main d2723db)로 seed 3을 「속국 위주」 방침으로 24계절 돌린 세이브다.
 * v18-demon.next.json은 같은 코드로 그 세이브를 불러 2계절 더 돌린 결과다.
 */

const content = noMeridanRoad(slowMinors(loadContent()));
const read = (name: string) => readFileSync(`tests/fixtures/saves/${name}.json`, "utf8");
type Raw = Record<string, unknown>;

function load(name: string) {
  const r = parseSave(read(name), content);
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

describe("세이브 18 → 19", () => {
  it("버전만 바뀌고 엔딩은 없다", () => {
    const raw = JSON.parse(read("v18-demon")) as Raw;
    expect(raw.saveVersion).toBe(18);
    const s = load("v18-demon");
    expect(s.ending).toBeUndefined();
    expect(withoutTraditions(withoutPrinces(withoutTrial(JSON.parse(serializeGame(s)))))).toEqual({
      ...raw,
      saveVersion: CURRENT_SAVE_VERSION,
    });
  });

  it("입력을 바꾸지 않고, 다시 올려도 같다", () => {
    const raw = JSON.parse(read("v18-demon")) as Raw;
    const text = JSON.stringify(raw);
    const up = migrate(raw, content);
    expect(JSON.stringify(raw)).toBe(text);
    if (!up.ok) throw new Error(up.error);
    expect(migrate(up.state, content)).toEqual(up);
  });

  it("이어 한 결과가 버전 18 코드의 결과와 같다", () => {
    const n = autoRun(load("v18-demon"), 2, "conquestVassal", content).state;
    // 잠잠한 계절을 세는 칸(T112)만 새로 생긴다.
    const old = load("v18-demon.next");
    expect(withoutReportPrinces(n)).toEqual({ ...old, lord: { ...old.lord, calmSeasons: 2 } });
  });
});
