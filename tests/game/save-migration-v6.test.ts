import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { withoutTraditions } from "../helpers/traditions";
import { loadContent } from "@content/load";
import { autoRun } from "@game/autoplay";
import { CURRENT_SAVE_VERSION, migrate } from "@game/migrations";
import { migrateV5toV6 } from "@game/migrations/v5to6";
import type { Result } from "@game/result";
import { withoutPrincessPortraits } from "../helpers/princessPortraits";
import { parseSave, serializeGame } from "@game/save";
import type { GameState } from "@game/types";

/**
 * 5단계 T50: 세이브 5 → 6, 지도 12국.
 * tests/fixtures/saves/v5-family.json은 4단계 코드(main c5fad02)로 만든 세이브다. seed 4 잿불, 탈환전을
 * 이기고 악마로 올려 「속국 위주」·가문 「볼모 위주」·교육 「집중」으로 24계절 돌렸다(7년 봄, 가문 1명,
 * 아이 1명). 3국 지도라 왕국은 에델·베른·크론뿐이다.
 */

const content = loadContent();
const DIR = "tests/fixtures/saves";
type Raw = Record<string, unknown>;

const OLD = ["edel", "bern", "kron"];
const NEW = content.kingdoms.map((k) => k.id).filter((id) => !OLD.includes(id));

function read(name: string): string {
  return readFileSync(`${DIR}/${name}.json`, "utf8");
}

function must(r: Result<GameState>): GameState {
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

function allNames(s: GameState): string[] {
  const armies = [s.player, ...Object.values(s.kingdoms)];
  return [
    ...armies.flatMap((a) => [...a.units.map((u) => u.name), ...a.generals.map((g) => g.name)]),
    ...Object.values(s.kingdoms).flatMap((k) =>
      k.royals.flatMap((r) => (r.profile === undefined ? [] : [r.profile.name])),
    ),
    ...s.family.map((m) => m.profile.name),
  ];
}

describe("세이브 5 → 6 (작업 지시서 T50)", () => {
  const raw = JSON.parse(read("v5-family")) as Raw;
  const loaded = must(parseSave(read("v5-family"), content));

  it("4단계 세이브가 최신 버전이 되고 왕국이 12개다. 원래 칸은 그대로다", () => {
    expect(raw.saveVersion).toBe(5);
    expect(Object.keys(raw.kingdoms as Raw).sort()).toEqual([...OLD].sort());
    expect(loaded.saveVersion).toBe(CURRENT_SAVE_VERSION);
    expect(Object.keys(loaded.kingdoms).sort()).toEqual(content.kingdoms.map((k) => k.id).sort());
    const after = withoutTraditions(
      withoutPrincessPortraits(JSON.parse(serializeGame(loaded)) as Raw),
    );
    // 군주 얼굴은 17 → 18이 더한다(tests/ui/lord-portrait.test.ts).
    delete (after.lord as Raw).portraitId;
    for (const key of Object.keys(raw)) {
      // 원정 칸은 6 → 7이 목록으로 옮긴다(save-migration-v7.test.ts).
      if (["saveVersion", "kingdoms", "dungeons", "expedition"].includes(key)) continue;
      expect(after[key], key).toEqual(raw[key]);
    }
    for (const id of OLD) {
      expect((after.kingdoms as Raw)[id], id).toEqual((raw.kingdoms as Raw)[id]);
    }
    // 게임 rng는 그대로다(새 왕족 명부는 갈라 쓴 rng로 만든다).
    expect(loaded.rngState).toEqual(raw.rngState);
  });

  it("새 왕국은 규모표대로 만들어지고 명부와 초상이 있다", () => {
    for (const id of NEW) {
      const def = content.kingdoms.find((k) => k.id === id)!;
      const size = content.campaign.kingdomSizes[def.size];
      const k = loaded.kingdoms[id]!;
      expect(k.units.length, id).toBeGreaterThanOrEqual(size.units[0]);
      expect(k.units.length, id).toBeLessThanOrEqual(size.units[1]);
      expect(k.generals.length, id).toBeGreaterThanOrEqual(size.generals[0]);
      expect(k.generals.length, id).toBeLessThanOrEqual(size.generals[1]);
      expect(k.royals.length, id).toBeGreaterThan(0);
      for (const g of k.generals) expect(g.portraitId, g.id).toBeDefined();
    }
    // 이름은 한 판 안에서 겹치지 않는다(세이브에 있던 이름을 피한다).
    const names = allNames(loaded);
    expect(new Set(names).size).toBe(names.length);
  });

  it("새 던전(사엘 바닷길, 메리단 대상로)이 보상 기록 없이 붙고, 원래 던전 기록은 그대로다", () => {
    expect(loaded.dungeons.saelSeaRoad).toEqual({ id: "saelSeaRoad", lastRewardAt: null });
    expect(loaded.dungeons.meridanCaravan).toEqual({ id: "meridanCaravan", lastRewardAt: null });
    for (const [id, d] of Object.entries(raw.dungeons as Raw)) {
      expect(loaded.dungeons[id], id).toEqual(d);
    }
  });

  it("마이그레이션은 입력을 바꾸지 않고, 두 번 적용해도 결과가 같다", () => {
    const r = JSON.parse(read("v5-family")) as Raw;
    const text = JSON.stringify(r);
    const once = migrateV5toV6(r, content);
    expect(JSON.stringify(r)).toBe(text);
    expect(migrateV5toV6(once, content)).toEqual(once);
    const up = migrate(r, content);
    expect(up.ok).toBe(true);
    if (!up.ok) return;
    expect(migrate(up.state, content)).toEqual(up);
  });

  it("다시 저장하고 불러와도 같고, 불러온 판을 이어 할 수 있다", () => {
    expect(must(parseSave(serializeGame(loaded), content))).toEqual(loaded);
    const r = autoRun(loaded, 4, "conquestVassal", content, {
      family: "hostage40",
      education: "focus",
    });
    expect(r.seasons).toHaveLength(4);
    expect(r.state.clock).toEqual({ year: 8, season: 0, week: 0 });
  });

  it("영지가 있는 3단계 세이브도 12국으로 올라가고 영지는 그대로다", () => {
    const v2 = JSON.parse(read("v2-demon")) as Raw;
    const s = must(parseSave(read("v2-demon"), content));
    expect(Object.keys(s.kingdoms)).toHaveLength(12);
    expect(JSON.parse(JSON.stringify(s.territories))).toEqual(v2.territories);
    const names = allNames(s);
    expect(new Set(names).size).toBe(names.length);
  });
});
