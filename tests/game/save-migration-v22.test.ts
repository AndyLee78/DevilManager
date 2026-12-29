import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { withoutPrinces, withoutReportPrinces } from "../helpers/princes";
import { withoutTraditions } from "../helpers/traditions";
import { loadContent } from "@content/load";
import { autoSeason } from "@game/autoplay";
import { CURRENT_SAVE_VERSION, migrate } from "@game/migrations";
import { loadedPowers, powersSealedUntil } from "@game/powers";
import { parseSave, serializeGame } from "@game/save";
import type { GameState } from "@game/types";
import { withoutTrial } from "../helpers/trial";

/**
 * 세이브 21 → 22(T121 권능).
 * v21-heroes.json은 T120 코드(main f51a525)로 finale-lab이 seed 9를 17년 여름까지 돌린 세이브다. 용사가 오고 있다.
 * v21-heroes.next.json은 같은 코드로 2계절 더 돌린 결과다. 그 가을에 용사를 격퇴했다.
 */

const content = loadContent();
const read = (name: string) => readFileSync(`tests/fixtures/saves/${name}.json`, "utf8");
type Raw = Record<string, unknown>;

function load(name: string) {
  const r = parseSave(read(name), content);
  if (!r.ok) throw new Error(r.error);
  return r.state;
}
const step = (s: GameState) =>
  autoSeason(s, "conquestRuin", content, undefined, undefined, {
    formation: "advice",
    defend: true,
    train: "potential",
  });

describe("세이브 21 → 22", () => {
  it("버전만 바뀌고, 장전은 먼저 열린 권능으로 채워지고, 봉인은 없다", () => {
    const raw = JSON.parse(read("v21-heroes")) as Raw;
    expect(raw.saveVersion).toBe(21);
    const s = load("v21-heroes");
    expect(s.heroRaid).toBeDefined();
    expect(s.lord.powers).toBeUndefined();
    expect(loadedPowers(s, content)).toEqual(["dreadCry", "bloodPact"]);
    expect(powersSealedUntil(s)).toBeUndefined();
    expect(withoutTraditions(withoutPrinces(withoutTrial(JSON.parse(serializeGame(s)))))).toEqual({
      ...raw,
      saveVersion: CURRENT_SAVE_VERSION,
    });
  });

  it("입력을 바꾸지 않고, 다시 올려도 같다", () => {
    const raw = JSON.parse(read("v21-heroes")) as Raw;
    const text = JSON.stringify(raw);
    const up = migrate(raw, content);
    expect(JSON.stringify(raw)).toBe(text);
    if (!up.ok) throw new Error(up.error);
    expect(migrate(up.state, content)).toEqual(up);
  });

  it("이어 한 결과가 버전 21 코드의 결과와 같다: 자동 진행은 권능을 쓰지 않는다", () => {
    const a = step(load("v21-heroes"));
    const b = step(a.state);
    expect([...a.summary.heroBattles, ...b.summary.heroBattles].map((h) => h.won)).toEqual([true]);
    // 그 사이에 이긴 용사의 유물(T131)만 새로 생긴다.
    const { relics, ...player } = b.state.player;
    expect(relics).toEqual(["A"]);
    const events = b.state.chronicle.events.filter((e) => e.kind !== "relic");
    const rest = { ...b.state, player, chronicle: { ...b.state.chronicle, events } };
    expect(withoutTraditions(withoutReportPrinces(rest))).toEqual(
      withoutTraditions(load("v21-heroes.next")),
    );
  });
});
