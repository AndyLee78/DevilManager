import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { autoSeason } from "@game/autoplay";
import { CURRENT_SAVE_VERSION } from "@game/migrations";
import { parseSave, serializeGame } from "@game/save";
import { noMeridanRoad, slowMinors } from "../helpers/prototypeWorld";

/**
 * 세이브 28 → 29(T149 괴뢰 왕조).
 * v28-allied.json은 T148 코드로 외교 혼인을 막 맺은 판이고, v28-allied.next.json은 같은 코드로 2계절 돌린 결과다.
 */

const content = noMeridanRoad(slowMinors(loadContent()));
const read = (name: string) => readFileSync(`tests/fixtures/saves/${name}.json`, "utf8");

function load(name: string) {
  const r = parseSave(read(name), content);
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

describe("세이브 28 → 29", () => {
  it("버전 말고는 바뀌지 않는다", () => {
    const raw = JSON.parse(read("v28-allied")) as Record<string, unknown>;
    expect(raw.saveVersion).toBe(28);
    expect(raw.alliance).toBeDefined();
    expect(JSON.parse(serializeGame(load("v28-allied")))).toEqual({
      ...raw,
      saveVersion: CURRENT_SAVE_VERSION,
    });
  });

  it("이어 한 결과가 버전 28 코드의 결과와 같다", () => {
    // 왕국을 이긴 적이 있는 판으로 견준다. 그래야 변방 던전이 28의 코드처럼 닫혀 있다(T172).
    const beaten = (name: string) => {
      const state = load(name);
      const when = { year: 0, season: 0, week: 0 } as const;
      state.chronicle.events.unshift({ id: "fieldWon:test", when, kind: "fieldWon" });
      return state;
    };
    let s = beaten("v28-allied");
    for (let i = 0; i < 2; i += 1) {
      s = autoSeason(s, "conquestRuin", content, undefined, undefined, {
        formation: "advice",
        defend: true,
        train: "potential",
      }).state;
    }
    expect(s).toEqual(beaten("v28-allied.next"));
  });
});
