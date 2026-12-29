import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { autoSeason } from "@game/autoplay";
import { CURRENT_SAVE_VERSION, migrate } from "@game/migrations";
import { assignRelic } from "@game/relics";
import { parseSave, serializeGame } from "@game/save";
import { withoutPrinces, withoutReportPrinces } from "../helpers/princes";
import { withoutTrial } from "../helpers/trial";

/**
 * 세이브 24 → 25(T131 유물).
 * v24-heroes.json은 T130 코드(main c92f9c4)로 v23-heroes.next.json에 공방을 짓고 궁대 1단을 벼리며 2계절 더 돌린 세이브다.
 * 용사를 이미 두 번 이겼다. v24-heroes.next.json은 같은 코드로 2계절 더 돌린 결과다.
 */

const content = loadContent();
const read = (name: string) => readFileSync(`tests/fixtures/saves/${name}.json`, "utf8");
type Raw = Record<string, unknown>;

function load(name: string) {
  const r = parseSave(read(name), content);
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

describe("세이브 24 → 25", () => {
  it("버전만 바뀐다. 이미 이긴 용사의 유물을 지어내지 않는다", () => {
    const raw = JSON.parse(read("v24-heroes")) as Raw;
    expect(raw.saveVersion).toBe(24);
    const s = load("v24-heroes");
    expect(s.chronicle.events.filter((e) => e.kind === "heroesWon")).toHaveLength(2);
    expect(s.player.relics).toBeUndefined();
    expect(s.player.workshop).toEqual({ gear: { archer: 1 } });
    expect(assignRelic(s, "A", s.player.units[0]!.id)).toEqual({ ok: false, error: "noRelic" });
    expect(withoutPrinces(withoutTrial(JSON.parse(serializeGame(s))))).toEqual({
      ...raw,
      saveVersion: CURRENT_SAVE_VERSION,
    });
  });

  it("입력을 바꾸지 않고, 다시 올려도 같다", () => {
    const raw = JSON.parse(read("v24-heroes")) as Raw;
    const text = JSON.stringify(raw);
    const up = migrate(raw, content);
    expect(JSON.stringify(raw)).toBe(text);
    if (!up.ok) throw new Error(up.error);
    expect(migrate(up.state, content)).toEqual(up);
  });

  it("이어 한 결과가 버전 24 코드의 결과와 같다", () => {
    let s = load("v24-heroes");
    for (let i = 0; i < 2; i += 1) {
      s = autoSeason(s, "conquestRuin", content, undefined, undefined, {
        formation: "advice",
        defend: true,
        train: "potential",
      }).state;
    }
    expect(withoutReportPrinces(s)).toEqual(load("v24-heroes.next"));
  });
});
