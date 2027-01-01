import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { withoutTraditions } from "../helpers/traditions";
import { loadContent } from "@content/load";
import { noKingdomEval } from "../helpers/prototypeWorld";
import { finishBattle, isFinished, stepRound } from "@engine/battle/simulate";
import { conquer } from "@game/conquest";
import {
  advanceWeek,
  battleExpedition,
  conquestExpedition,
  resolveExpeditionBattle,
  startExpeditionBattle,
} from "@game/expedition";
import { CURRENT_SAVE_VERSION, migrate } from "@game/migrations";
import { migrateV6toV7 } from "@game/migrations/v6to7";
import type { Result } from "@game/result";
import { withoutPrinces } from "../helpers/princes";
import { withoutPrincessPortraits } from "../helpers/princessPortraits";
import { parseSave, serializeGame } from "@game/save";
import type { GameState } from "@game/types";
import { withoutTrial } from "../helpers/trial";

/**
 * 5단계 T52: 세이브 6 → 7, 원정 하나 → 원정 목록.
 * tests/fixtures/saves/v6-expedition.json은 5단계 T51 코드(main a2865ad)로 만든 세이브다. seed 4 잿불,
 * 탈환전을 이기고 악마로 올려 부대를 키운 뒤(전투 결과를 확실히 하려는 장치) 에델에 원정을 선포하고,
 * 도착해 배치 화면에서 두 칸을 맞바꾸고 예비대 하나를 출전에 넣었다(6까지는 이것이 본거지 편성을 바꾼다).
 * v6-expedition.next.json은 같은 코드로 그 뒤를 이어 간 결과다: 야전 → 공성 → 속국 → 회군 끝.
 * 5단계 T60 수치 맞춤(Q-036)으로 고쳤다: 각성 확률 0.004→0.012로 p-u9 부대에서 각성 장군 p-g3이 나오고,
 * 야전·점령 경험이 바뀌어 군주 경험 2660→2640. 나머지는 6의 코드 결과 그대로다.
 */

// 왕국의 배치 평가(Q-037)는 6의 코드에 없었으므로 끈다.
const content = noKingdomEval(loadContent());
const DIR = "tests/fixtures/saves";
type Raw = Record<string, unknown>;

function read(name: string): string {
  return readFileSync(`${DIR}/${name}.json`, "utf8");
}

function must(r: Result<GameState>): GameState {
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

/** v6-expedition.next.json을 만든 것과 같은 순서로 원정을 끝까지 진행한다. */
function finish(start: GameState): GameState {
  let s = start;
  for (let i = 0; i < 60 && s.expeditions.some((e) => e.phase !== "done"); i += 1) {
    if (battleExpedition(s) !== undefined) {
      const session = startExpeditionBattle(s, content, { recordEvents: false });
      while (!isFinished(session)) stepRound(session);
      s = must(resolveExpeditionBattle(s, finishBattle(session), content));
    } else if (conquestExpedition(s) !== undefined) {
      s = must(conquer(s, "vassal", content));
    } else {
      s = must(advanceWeek(s, "continue", content));
    }
  }
  return s;
}

describe("세이브 6 → 7 (작업 지시서 T52)", () => {
  const raw = JSON.parse(read("v6-expedition")) as Raw;
  const loaded = must(parseSave(read("v6-expedition"), content));

  it("단일 원정이 목록으로 옮겨지고, 본거지 편성이 그 원정의 편성이 된다", () => {
    expect(raw.saveVersion).toBe(6);
    expect(loaded.saveVersion).toBe(CURRENT_SAVE_VERSION);
    const old = raw.expedition as Raw;
    expect(old.phase).toBe("battle");
    expect(loaded.expeditions).toHaveLength(1);
    const e = loaded.expeditions[0]!;
    const { formation, home, ...rest } = e;
    expect(JSON.parse(JSON.stringify(rest))).toEqual(old);
    expect(home).toBe(true);
    expect(formation).toEqual(loaded.player.formation);
    // 원정 칸 말고는 그대로다.
    const after = withoutTraditions(
      withoutPrincessPortraits(withoutTrial(JSON.parse(serializeGame(loaded))) as Raw),
    );
    // 군주 얼굴은 17 → 18이 더한다(tests/ui/lord-portrait.test.ts).
    delete (after.lord as Raw).portraitId;
    for (const key of Object.keys(raw)) {
      if (key === "saveVersion" || key === "expedition") continue;
      expect(after[key], key).toEqual(raw[key]);
    }
    expect("expedition" in after).toBe(false);
  });

  it("원정이 없던 세이브는 빈 목록이 된다", () => {
    const s = must(parseSave(read("v5-family"), content));
    expect(s.expeditions).toEqual([]);
  });

  it("마이그레이션은 입력을 바꾸지 않고, 두 번 적용해도 결과가 같다", () => {
    const r = JSON.parse(read("v6-expedition")) as Raw;
    const text = JSON.stringify(r);
    const once = migrateV6toV7(r);
    expect(JSON.stringify(r)).toBe(text);
    expect(migrateV6toV7(once)).toEqual(once);
    const up = migrate(r, content);
    expect(up.ok).toBe(true);
    if (!up.ok) return;
    expect(migrate(up.state, content)).toEqual(up);
  });

  it("옮긴 원정을 이어 가면 6의 코드와 같은 결과다(야전·공성·속국·회군)", () => {
    const want = JSON.parse(read("v6-expedition.next")) as Raw;
    const got = withoutTraditions(
      withoutPrincessPortraits(
        withoutPrinces(withoutTrial(JSON.parse(serializeGame(finish(loaded)))) as Raw),
      ),
    );
    // 야전에서 이탈한 왕국 부대의 충원 대기(5단계 T55)는 6의 코드에 없던 칸이다.
    for (const k of Object.values(got.kingdoms as Record<string, Raw>)) delete k.routed;
    // 왕국을 처음 이기면 변방 던전이 닫혔다는 소식이 온다(T172).
    got.news = (got.news as Raw[]).filter((n) => n.textKey !== "news.dungeon.frontierClosed");
    // 군주 얼굴(T84)도 6의 코드에 없던 칸이다.
    delete (got.lord as Raw).portraitId;
    // 전투 기록의 배치 모양(Q-037)도 6의 코드에 없던 칸이다.
    for (const b of got.battleHistory as Raw[]) delete b.shape;
    // 공성 편성의 배정 차례가 바뀌었다(Q-039). 나온 부대와 채운 칸은 같고, 어느 부대가 어느 칸에 서는지만 다르다.
    type Placed = { formation: { cells: Record<string, string> } };
    const gotEdel = (got.kingdoms as Record<string, Placed>).edel!;
    const wantEdel = (want.kingdoms as Record<string, Placed>).edel!;
    const sorted = (xs: string[]) => [...xs].sort();
    const [now, before] = [gotEdel.formation.cells, wantEdel.formation.cells];
    expect(sorted(Object.keys(now))).toEqual(sorted(Object.keys(before)));
    expect(sorted(Object.values(now))).toEqual(sorted(Object.values(before)));
    gotEdel.formation.cells = before;
    const old = want.expedition as Raw;
    expect(old.phase).toBe("done");
    expect(old.siege).toBeDefined();
    for (const key of Object.keys(want)) {
      if (key === "saveVersion" || key === "expedition") continue;
      // 야전 목격 표시(sighting)는 13 → 14에서 생긴 칸이다(T64).
      const value =
        key === "intel"
          ? Object.fromEntries(
              Object.entries(got.intel as Record<string, Raw>).map(([id, r]) => {
                const rest = { ...r };
                delete rest.sighting;
                return [id, rest];
              }),
            )
          : got[key];
      expect(value, key).toEqual(want[key]);
    }
    const e = { ...(got.expeditions as Raw[])[0]! };
    delete e.formation;
    delete e.home;
    expect(e).toEqual(old);
  });
});
