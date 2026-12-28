import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { withoutTraditions } from "../helpers/traditions";
import { loadContent } from "@content/load";
import { noKingdomEval, prototypeContent, withoutShapes } from "../helpers/prototypeWorld";
import { autoRun } from "@game/autoplay";
import { CURRENT_SAVE_VERSION, migrate } from "@game/migrations";
import { migrateV2toV3 } from "@game/migrations/v2to3";
import type { Result } from "@game/result";
import { parseSave, serializeGame } from "@game/save";
import type { GameState } from "@game/types";

/**
 * 4단계 T37: 세이브 2 → 3. 데이터 명세 10.2.
 * tests/fixtures/saves/v2-demon.json은 3단계 코드(main ac78432)로 seed 3을 「속국 위주」 방침으로
 * 24계절 돌린 세이브다(7년 봄, 악마, 속국 3, 반란 1 대기). v2-demon.next.json은 같은 코드로 그 세이브를
 * 같은 방침으로 2계절 더 돌린 결과의 일부다. 마이그레이션 뒤에도 같아야 한다.
 * v2-demon.next.json은 4단계 수정(돌아온 주둔 부대와 공성 이탈 부대로 출전 편성의 빈 칸을 채움)으로
 * 다시 뽑았다. 3단계 코드는 반란으로 독립한 영지의 주둔 부대가 돌아와도 편성에 넣지 않아 10칸으로 싸웠다.
 * 5단계 T51(Q-021 (2) B)로 주둔 전투에도 7장 뒤처리가 붙어 다시 뽑았다. 바뀐 값은 에델 반란에서 패주한
 * 주둔 부대 둘(p-u12, p-u13)의 연대 −5뿐이다.
 * 5단계 T60 수치 맞춤(Q-036)으로 다시 뽑았다. 고참 부대 보조금 10→1로 군주 경험 4510→4292, 레벨 23→22만 바뀐다.
 */

// 골든 세이브는 3국 지도의 코드로 만들었으므로 같은 지도로 돌린다(5단계 T50). 12국 올리기는 v6 테스트가 본다.
// 왕국의 배치 평가(Q-037)는 그 코드에 없었으므로 끈다.
const content = noKingdomEval(prototypeContent(loadContent()));
const DIR = "tests/fixtures/saves";
type Raw = Record<string, unknown>;

function read(name: string): string {
  return readFileSync(`${DIR}/${name}.json`, "utf8");
}

function omit(o: object, keys: readonly string[]): Raw {
  return Object.fromEntries(Object.entries(o).filter(([k]) => !keys.includes(k)));
}

function must(r: Result<GameState>): GameState {
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

describe("세이브 2 → 3 (작업 지시서 T37)", () => {
  it("3단계 세이브가 최신 버전이 되고, 군주 출신은 철뿔, 무료 정찰은 없다", () => {
    const raw = JSON.parse(read("v2-demon")) as Raw;
    expect(raw.saveVersion).toBe(2);
    const s = must(parseSave(read("v2-demon"), content));
    expect(s.saveVersion).toBe(CURRENT_SAVE_VERSION);
    // 군주 얼굴은 17 → 18이 더한다(tests/ui/lord-portrait.test.ts).
    expect(omit(s.lord, ["portraitId"])).toEqual({
      ...(raw.lord as Raw),
      lineage: content.campaign.lineageLegacy,
      freeScout: false,
    });
    expect(content.campaign.lineageLegacy).toBe("ironhorn");
    // 군주 밖의 칸은 그대로다. 철뿔의 시작 보정(병영 +1)은 주지 않는다.
    // 왕국의 왕족 명부와 리포트의 왕족 칸은 3 → 4가 더한다(save-migration-v4.test.ts).
    // 가문과 구애 칸은 4 → 5가 더한다.
    // 원정 칸은 6 → 7이 목록으로 옮긴다(save-migration-v7.test.ts). 시장 칸은 7 → 8, 참모 칸은 9 → 10, 평의회 칸은 10 → 11,
    // 연대기 칸은 15 → 16이 더한다.
    const keys = [
      "lord",
      "saveVersion",
      "kingdoms",
      "intel",
      "prevIntel",
      "family",
      "courtship",
      "expedition",
      "expeditions",
      "market",
      "staff",
      "council",
      "chronicle",
    ];
    expect(omit(withoutTraditions(JSON.parse(serializeGame(s)) as Raw), keys)).toEqual(
      omit(raw, keys),
    );
  });

  it("다시 저장하고 불러와도 같다", () => {
    const s = must(parseSave(read("v2-demon"), content));
    expect(must(parseSave(serializeGame(s), content))).toEqual(s);
  });

  it("마이그레이션은 입력을 바꾸지 않고, 두 번 적용해도 결과가 같다", () => {
    const raw = JSON.parse(read("v2-demon")) as Raw;
    const text = JSON.stringify(raw);
    const once = migrateV2toV3(raw, content);
    expect(JSON.stringify(raw)).toBe(text);
    expect(migrateV2toV3(once, content)).toEqual(once);
    const up = migrate(raw, content);
    expect(up.ok).toBe(true);
    if (!up.ok) return;
    expect(migrate(up.state, content)).toEqual(up);
  });

  it("이미 출신이 있는 군주는 건드리지 않는다", () => {
    const raw = JSON.parse(read("v2-demon")) as Raw;
    raw.lord = { ...(raw.lord as Raw), lineage: "shadow", freeScout: true };
    expect((migrateV2toV3(raw, content).lord as Raw).lineage).toBe("shadow");
    expect((migrateV2toV3(raw, content).lord as Raw).freeScout).toBe(true);
  });

  it("불러와 2계절 이어 한 결과가 3단계 코드의 결과와 같다", () => {
    const loaded = must(parseSave(read("v2-demon"), content));
    expect(loaded.rebellions.length).toBeGreaterThan(0);
    const n = autoRun(loaded, 2, "conquestVassal", content).state;
    const want = JSON.parse(read("v2-demon.next")) as Raw;
    const lord = omit(n.lord, ["lineage", "freeScout", "portraitId"]);
    expect({
      clock: n.clock,
      tribute: n.tribute,
      rngState: n.rngState,
      battleHistory: withoutShapes(n.battleHistory),
      lord,
      territories: n.territories,
      units: withoutTraditions(n.player.units),
    }).toEqual(want);
  });
});
