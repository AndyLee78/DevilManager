import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { createRng } from "@engine/rng";
import { CURRENT_SAVE_VERSION, migrate } from "@game/migrations";
import { migrateV3toV4 } from "@game/migrations/v3to4";
import { newGame } from "@game/newGame";
import type { Result } from "@game/result";
import { parseSave, serializeGame } from "@game/save";
import { sendScout } from "@game/intel";
import type { GameState } from "@game/types";

/** 4단계 T38: 세이브 3 → 4. 왕족 명부를 만들고 리포트에 빈 왕족 칸을 더한다. */

const content = loadContent();
type Raw = Record<string, unknown>;

function must(r: Result<GameState>): GameState {
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

/** 지금 상태를 버전 3 모양으로 되돌린다(왕족 칸을 뺀다). */
function asV3(s: GameState): Raw {
  const raw = JSON.parse(serializeGame(s)) as Raw;
  raw.saveVersion = 3;
  delete raw.family;
  delete raw.courtship;
  for (const k of Object.values(raw.kingdoms as Record<string, Raw>)) {
    delete k.royals;
    delete k.royalSeq;
  }
  for (const r of Object.values(raw.intel as Record<string, { snapshot: Raw }>)) {
    delete r.snapshot.adultPrincesses;
    delete r.snapshot.minorRoyals;
  }
  return raw;
}

describe("세이브 3 → 4 (작업 지시서 T38)", () => {
  it("현재 버전은 29이다(괴뢰 왕조)", () => {
    expect(CURRENT_SAVE_VERSION).toBe(29);
  });

  it("왕국마다 시작 명부를 만들고, 게임 rng와 다른 칸은 그대로다", () => {
    const s = newGame(6, content);
    s.tribute = 500;
    expect(sendScout(s, "bern", "force", content, createRng(1))).toBeUndefined();
    s.clock.week = 11;
    const raw = asV3(s);
    raw.intel = {
      bern: {
        kingdomId: "bern",
        level: 2,
        takenAt: { year: 1, season: 0, week: 0 },
        takenLevel: 2,
        detected: false,
        snapshot: {
          level: 2,
          powerGauge: 4,
          units: [],
          generals: [],
          usualTactic: "bulwark",
          troopCounts: {},
          treasury: "normal",
        },
      },
    };
    const got = must(parseSave(JSON.stringify(raw), content));
    expect(got.saveVersion).toBe(CURRENT_SAVE_VERSION);
    expect(got.rngState).toEqual(s.rngState);
    for (const k of Object.values(got.kingdoms)) {
      expect(k.royals.length).toBeGreaterThan(0);
      expect(k.royalSeq).toBe(k.royals.length);
    }
    const snap = got.intel.bern!.snapshot;
    expect(snap.level).toBe(2);
    if (snap.level !== 2) return;
    expect(snap.adultPrincesses).toEqual([]);
    expect(snap.minorRoyals).toEqual([]);
    // 새 이름은 이미 쓰인 이름과 겹치지 않는다.
    const names = [
      ...got.player.units.map((u) => u.name),
      ...got.player.generals.map((g) => g.name),
      ...Object.values(got.kingdoms).flatMap((k) => [
        ...k.units.map((u) => u.name),
        ...k.generals.map((g) => g.name),
        ...k.royals.flatMap((x) => (x.profile === undefined ? [] : [x.profile.name])),
      ]),
    ];
    expect(new Set(names).size).toBe(names.length);
  });

  it("멸망 왕국은 빈 명부다", () => {
    const s = newGame(7, content);
    s.territories.edel = {
      kingdomId: "edel",
      status: "ruined",
      since: { ...s.clock },
      garrison: [],
    };
    const got = must(parseSave(JSON.stringify(asV3(s)), content));
    expect(got.kingdoms.edel!.royals).toEqual([]);
    expect(got.kingdoms.bern!.royals.length).toBeGreaterThan(0);
  });

  it("입력을 바꾸지 않고, 두 번 적용해도 결과가 같다", () => {
    const raw = asV3(newGame(9, content));
    const text = JSON.stringify(raw);
    const once = migrateV3toV4(raw, content);
    expect(JSON.stringify(raw)).toBe(text);
    expect(migrateV3toV4(once, content)).toEqual(once);
    const up = migrate(raw, content);
    expect(up.ok).toBe(true);
    if (!up.ok) return;
    expect(migrate(up.state, content)).toEqual(up);
  });

  it("3단계 세이브(v2-demon)도 4까지 올라가 명부가 생긴다", () => {
    const s = must(parseSave(readFileSync("tests/fixtures/saves/v2-demon.json", "utf8"), content));
    expect(s.saveVersion).toBe(CURRENT_SAVE_VERSION);
    for (const k of Object.values(s.kingdoms)) expect(k.royals.length).toBeGreaterThan(0);
  });
});
