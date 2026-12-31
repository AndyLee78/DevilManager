import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { withoutTraditions } from "../helpers/traditions";
import { loadContent } from "@content/load";
import { prototypeContent, slowMinors, withoutShapes } from "../helpers/prototypeWorld";
import { ROW_TROOP } from "@engine/battle/build";
import { finishBattle, isFinished, stepRound } from "@engine/battle/simulate";
import type { Row } from "@engine/battle/types";
import { autoRun } from "@game/autoplay";
import { advanceWeek, resolveExpeditionBattle, startExpeditionBattle } from "@game/expedition";
import { defaultLordPortrait } from "@game/portraits";
import { CURRENT_SAVE_VERSION, migrate } from "@game/migrations";
import { migrateV1toV2 } from "@game/migrations/v1to2";
import type { Result } from "@game/result";
import { parseSave, serializeGame } from "@game/save";
import { endSeason } from "@game/season";
import type { GameState } from "@game/types";
import { generalAbility } from "@game/units";

/**
 * 3단계 T27: 세이브 1 → 2. 데이터 명세 9.4.
 * tests/fixtures/saves/v1-*.json은 2단계 코드(main 16030fa)로 만든 세이브다.
 * v1-*.next.json은 같은 코드로 그 세이브를 불러 이어 한 결과다. 마이그레이션 뒤에도 같아야 한다.
 */

// 골든 세이브는 3국 지도의 코드로 만들었으므로 같은 지도로 돌린다(5단계 T50). 12국 올리기는 v6 테스트가 본다.
const content = slowMinors(prototypeContent(loadContent()));
const DIR = "tests/fixtures/saves";
const SAVES = ["v1-new", "v1-expedition", "v1-late"] as const;

type Raw = Record<string, unknown>;
interface V1General {
  id: string;
  name: string;
  ability: number;
  naturalRow: Row;
}

function read(name: string): string {
  return readFileSync(`${DIR}/${name}.json`, "utf8");
}

function must(r: Result<GameState>): GameState {
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

function v1Generals(raw: Raw): V1General[] {
  const player = raw.player as { generals: V1General[] };
  const kingdoms = Object.values(raw.kingdoms as Record<string, { generals: V1General[] }>);
  return [...player.generals, ...kingdoms.flatMap((k) => k.generals)];
}

/** 기록할 때와 같은 칸만 고른다. */
function pick(s: GameState) {
  return {
    clock: s.clock,
    tribute: s.tribute,
    rngState: s.rngState,
    battleHistory: withoutShapes(s.battleHistory),
    log: s.log,
    units: withoutTraditions(s.player.units),
    kingdomUnits: Object.values(s.kingdoms).map((k) => k.units),
  };
}

describe("세이브 1 → 2 (작업 지시서 T27)", () => {
  it("현재 버전은 29이다(괴뢰 왕조). 1에서 올릴 때 2~28을 거친다", () => {
    expect(CURRENT_SAVE_VERSION).toBe(29);
  });

  for (const name of SAVES) {
    it(`${name}: 불러오면 최신 버전이 되고 새 필드는 초기값이다`, () => {
      const raw = JSON.parse(read(name)) as Raw;
      expect(raw.saveVersion).toBe(1);
      const s = must(parseSave(read(name), content));
      expect(s.saveVersion).toBe(CURRENT_SAVE_VERSION);
      // 출신은 3 단계에서 철뿔로 붙는다(T37).
      expect(s.lord).toEqual({
        level: 1,
        xp: 0,
        rank: "ember",
        threat: 0,
        lineage: "ironhorn",
        freeScout: false,
        // 군주 얼굴은 17 → 18이 더한다(T84).
        portraitId: defaultLordPortrait(raw.seed as number, "ironhorn", content),
      });
      expect(s.construction).toBeNull();
      expect(s.territories).toEqual({});
      expect(s.player.facilities.wall).toBe(0);
      // 장군 밖의 칸은 그대로다.
      expect(withoutTraditions(s.player.units)).toEqual((raw.player as Raw).units);
      expect(s.rngState).toEqual(raw.rngState);
      expect(s.clock).toEqual(raw.clock);
    });

    it(`${name}: 장군은 주 능력 3개 = 능력, 나머지 × 0.6, 통솔 = 교섭 = 능력, 나이 32`, () => {
      const raw = JSON.parse(read(name)) as Raw;
      const before = v1Generals(raw);
      const s = must(parseSave(read(name), content));
      const after = [...s.player.generals, ...Object.values(s.kingdoms).flatMap((k) => k.generals)];
      expect(after.map((g) => g.id)).toEqual(before.map((g) => g.id));
      const off = content.balance.unit.offStatMult;
      before.forEach((old, i) => {
        const g = after[i]!;
        const mains = new Set(
          content.troops.find((t) => t.id === ROW_TROOP[old.naturalRow])!.mainStats,
        );
        expect(mains.size).toBe(3);
        for (const [stat, v] of Object.entries(g.stats)) {
          expect(v).toBe(mains.has(stat as never) ? old.ability : old.ability * off);
        }
        expect(generalAbility(g, content)).toBe(old.ability);
        expect(g).toMatchObject({
          name: old.name,
          naturalRow: old.naturalRow,
          lead: old.ability,
          neg: old.ability,
          age: 32,
          origin: "retainer",
          adaptWeeksLeft: 0,
          retired: false,
        });
        expect("ability" in g).toBe(false);
      });
    });

    it(`${name}: 다시 저장하고 불러와도 같다`, () => {
      const s = must(parseSave(read(name), content));
      expect(must(parseSave(serializeGame(s), content))).toEqual(s);
    });

    it(`${name}: 마이그레이션은 입력을 바꾸지 않고, 두 번 적용해도 결과가 같다`, () => {
      const raw = JSON.parse(read(name)) as Raw;
      const text = JSON.stringify(raw);
      const once = migrateV1toV2(raw, content);
      expect(JSON.stringify(raw)).toBe(text);
      expect(migrateV1toV2(once, content)).toEqual(once);
      const up = migrate(raw, content);
      expect(up.ok).toBe(true);
      if (!up.ok) return;
      expect(migrate(up.state, content)).toEqual(up);
    });
  }

  it("v1-expedition: 불러와 원정을 끝내고 계절을 넘긴 결과가 2단계 코드의 결과와 같다", () => {
    let cur = must(parseSave(read("v1-expedition"), content));
    while (cur.expeditions.some((e) => e.phase !== "done")) {
      if (cur.expeditions[0]!.phase === "battle" && cur.expeditions[0]!.result === undefined) {
        const session = startExpeditionBattle(cur, content, { recordEvents: false });
        while (!isFinished(session)) stepRound(session);
        cur = must(resolveExpeditionBattle(cur, finishBattle(session), content));
      } else {
        cur = must(advanceWeek(cur, "continue", content));
      }
    }
    // 2단계 코드에는 패주 부대 충원(5단계 T55)과 왕국의 배치 평가(Q-037)가 없었다. 둘 다 끈다.
    const noRecruit = {
      ...content,
      campaign: {
        ...content.campaign,
        kingdomAi: { ...content.campaign.kingdomAi, recruitPull: 0, evalChance: 0 },
      },
    };
    cur = endSeason(cur, noRecruit);
    expect(cur.battleHistory.length).toBeGreaterThan(0);
    expect(pick(cur)).toEqual(JSON.parse(read("v1-expedition.next")));
  });

  // 잔불은 왕국에 원정하지 못하므로(T28) 던전 방침으로 이어 한다. 기록은 2단계 코드(main 4272776)로 만들었다.
  it("v1-late: 장군이 붙은 군대로 두 계절 더 싸운 결과가 2단계 코드의 결과와 같다", () => {
    const loaded = must(parseSave(read("v1-late"), content));
    expect(loaded.player.units.some((u) => u.generalId !== undefined)).toBe(true);
    // 2단계 코드에는 왕국 시장·국경 전투(5단계 T56)와 충원(T55), 왕국의 배치 평가(Q-037)가 없었다. 모두 꺼서 넘긴다.
    const c = content.campaign;
    const legacy = {
      ...content,
      campaign: {
        ...c,
        kingdomAi: { ...c.kingdomAi, recruitPull: 0, evalChance: 0 },
        market: { ...c.market, kingdom: { ...c.market.kingdom, buy: 0, sell: 0 } },
        border: { ...c.border, chance: 0 },
      },
    };
    const r = autoRun(loaded, 2, "dungeon", legacy);
    expect(r.seasons.flatMap((x) => x.battles).length).toBeGreaterThan(0);
    // T29부터 전사한 장군(diedRoll)을 지우고 그 부대 연대와 봉급이 바뀐다. 2단계 코드에는 없던 규칙이라
    // 전투 자체(전투 기록, 난수 상태, 왕국 부대)만 비교한다. 이 기록에서는 p-g1이 전사한다.
    const want = JSON.parse(read("v1-late.next")) as ReturnType<typeof pick>;
    const got = pick(r.state);
    expect(got.battleHistory).toEqual(want.battleHistory);
    expect(got.rngState).toEqual(want.rngState);
    expect(got.clock).toEqual(want.clock);
    expect(got.kingdomUnits).toEqual(want.kingdomUnits);
    expect(r.state.player.generals.map((g) => g.id)).toEqual(["p-g2"]);
  });

  it("등급 4 리포트에 담긴 장군도 바꾼다", () => {
    const raw = JSON.parse(read("v1-late")) as Raw;
    const kingdoms = raw.kingdoms as Record<string, { generals: V1General[] }>;
    const [id, k] = Object.entries(kingdoms)[0]!;
    const intel = raw.intel as Record<string, Raw>;
    intel[id] = {
      ...intel[id],
      level: 4,
      takenLevel: 4,
      snapshot: { level: 4, powerGauge: 5, exact: { units: [], generals: k.generals } },
    };
    const s = must(parseSave(JSON.stringify(raw), content));
    const snap = s.intel[id]!.snapshot;
    expect(snap.level).toBe(4);
    if (snap.level !== 4) return;
    expect(snap.exact.generals).toEqual(s.kingdoms[id]!.generals);
  });
});
