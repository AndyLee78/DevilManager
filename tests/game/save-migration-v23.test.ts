import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { withoutPrinces } from "../helpers/princes";
import { withoutTraditions } from "../helpers/traditions";
import { chronicleUnitNo } from "@game/chronicle";
import { CURRENT_SAVE_VERSION, migrate } from "@game/migrations";
import { parseSave, serializeGame } from "@game/save";
import { withoutTrial } from "../helpers/trial";

/**
 * 세이브 22 → 23(T124 부대 전통, Q-068).
 * v22-heroes.json은 T123 코드(main e8412c3)로 v21-heroes.next.json을 1계절 더 돌린 세이브다.
 * 공성을 11번 이기고 용사를 2번 물리쳤다.
 */

const content = loadContent();
const text = readFileSync("tests/fixtures/saves/v22-heroes.json", "utf8");
type Raw = Record<string, unknown>;

function load(raw: unknown = JSON.parse(text)) {
  const r = parseSave(JSON.stringify(raw), content);
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

describe("세이브 22 → 23", () => {
  it("더한 칸 말고는 그대로다", () => {
    const raw = JSON.parse(text) as Raw;
    expect(raw.saveVersion).toBe(22);
    expect(
      withoutTraditions(withoutPrinces(withoutTrial(JSON.parse(serializeGame(load()))))),
    ).toEqual({
      ...raw,
      saveVersion: CURRENT_SAVE_VERSION,
    });
  });

  it("전통은 연대기에 남은 공성 승리와 용사 격퇴에서만 나온다", () => {
    const s = load();
    const c = s.chronicle;
    let found = 0;
    for (const u of s.player.units) {
      const no = chronicleUnitNo(c, u);
      const first = (kind: string) =>
        c.events.find((e) => e.kind === kind && no !== undefined && e.units?.includes(no) === true);
      const want = [
        ["underWalls", first("siegeWon")],
        ["heroHunter", first("heroesWon")],
      ] as const;
      const got = u.traditions ?? [];
      expect(got).toHaveLength(want.filter(([, e]) => e !== undefined).length);
      for (const [id, e] of want) {
        if (e === undefined) continue;
        expect(got).toContainEqual({ id, at: e.when, place: e.place });
        found += 1;
      }
    }
    expect(found).toBeGreaterThan(5);
  });

  it("창설 연도와 이탈은 지어내지 않고 지금부터 센다", () => {
    const s = load();
    expect(s.player.units.every((u) => u.since === s.clock.year)).toBe(true);
    expect(s.player.units.some((u) => u.routs !== undefined)).toBe(false);
    expect(Object.values(s.kingdoms).some((k) => k.units.some((u) => u.since !== undefined))).toBe(
      false,
    );
  });

  it("연대기의 전통은 그 전투 바로 뒤에, 부대마다 한 번만 있다", () => {
    const { events } = load().chronicle;
    const seen = new Set<string>();
    events.forEach((e, i) => {
      if (e.kind !== "tradition") return;
      expect(events[i - 1]).toMatchObject({ when: e.when, place: e.place });
      for (const no of e.units!) {
        const key = `${e.tradition}/${no}`;
        expect(seen.has(key)).toBe(false);
        seen.add(key);
      }
    });
    expect(seen.size).toBeGreaterThan(5);
    expect(new Set(events.map((e) => e.id)).size).toBe(events.length);
  });

  it("용병은 전통도 창설 연도도 얻지 않는다", () => {
    const raw = JSON.parse(text) as { player: { units: Raw[] } };
    const i = load().player.units.findIndex((u) => (u.traditions ?? []).length > 0);
    raw.player.units[i]!.mercenary = { fee: 1, seasons: 4, seasonsLeft: 2, kingdomId: "bern" };
    const hired = load(raw);
    const u = hired.player.units[i]!;
    expect(u.traditions).toBeUndefined();
    expect(u.since).toBeUndefined();
    const no = chronicleUnitNo(hired.chronicle, u)!;
    const lines = hired.chronicle.events.filter((e) => e.kind === "tradition");
    expect(lines.some((e) => e.units!.includes(no))).toBe(false);
  });

  it("입력을 바꾸지 않고, 다시 올려도 같다", () => {
    const raw = JSON.parse(text) as Raw;
    const before = JSON.stringify(raw);
    const up = migrate(raw, content);
    expect(JSON.stringify(raw)).toBe(before);
    if (!up.ok) throw new Error(up.error);
    expect(migrate(up.state, content)).toEqual(up);
  });
});
