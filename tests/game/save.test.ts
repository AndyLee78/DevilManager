import { IDBFactory } from "fake-indexeddb";
import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { CURRENT_SAVE_VERSION } from "@game/migrations";
import { advanceWeek, declareExpedition } from "@game/expedition";
import { migrate } from "@game/migrations";
import { atRank } from "@game/levels";
import { newGame as freshGame } from "@game/newGame";
import type { Result } from "@game/result";
import { AUTO_SLOT, parseSave, SAVE_SLOTS, serializeGame, shouldAutosave } from "@game/save";
import { applyDecision, endSeason } from "@game/season";
import type { GameState } from "@game/types";
import { createIndexedDbStorage, createMemoryStorage } from "@platform/storage";

/** 2단계 T20: 세이브. 기술 설계서 8절. */

const content = loadContent();

/** 3단계 T28: 잔불은 왕국에 원정할 수 없다. 왕국 원정을 다루는 이 테스트들은 흉마귀에서 시작한다. */
function newGame(seed: number, c: typeof content) {
  return atRank(freshGame(seed, c), "fiend", c);
}

function must(r: Result<GameState>): GameState {
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

/** 정찰, 원정 도중, 계절 한 번이 지난 상태. 상태의 거의 모든 칸이 채워진다. */
function midGame(seed: number): GameState {
  let s = newGame(seed, content);
  s = must(applyDecision(s, { kind: "scout", kingdomId: "bern", mode: "force" }, content));
  s = endSeason(s, content);
  const units = Object.values(s.player.formation.cells) as string[];
  s = must(declareExpedition(s, { kind: "kingdom", id: "edel" }, units, [], content));
  s = must(advanceWeek(s, "continue", content));
  s = must(advanceWeek(s, "continue", content));
  return s;
}

/** 1계절 진행: 원정을 회군시켜 끝내고 계절을 넘긴다. */
function playSeason(s: GameState): GameState {
  let cur = must(advanceWeek(s, "retreat", content));
  while (cur.expeditions.some((e) => e.phase !== "done")) {
    cur = must(advanceWeek(cur, "continue", content));
  }
  cur = must(applyDecision(cur, { kind: "scout", kingdomId: "kron", mode: "scout" }, content));
  return endSeason(cur, content);
}

describe("세이브 (작업 지시서 T20)", () => {
  it("슬롯은 자동 1개, 수동 3개다", () => {
    expect(SAVE_SLOTS).toEqual(["auto", "manual1", "manual2", "manual3"]);
  });

  it("저장 → 불러오기는 원래 상태와 같다", () => {
    const s = midGame(1);
    expect(must(parseSave(serializeGame(s), content))).toEqual(s);
  });

  for (const seed of [1, 2, 3]) {
    it(`seed ${seed}: 저장 → 불러오기 → 1계절 진행 = 저장 없이 1계절 진행 (난수 상태 포함)`, async () => {
      const s = midGame(seed);
      const storage = createMemoryStorage(() => 0);
      await storage.write(AUTO_SLOT, serializeGame(s));
      const loaded = must(parseSave((await storage.read(AUTO_SLOT))!, content));
      const direct = playSeason(s);
      const viaSave = playSeason(loaded);
      expect(serializeGame(viaSave)).toBe(serializeGame(direct));
    });
  }

  it("난수 상태가 다르면 결과가 달라진다(위 검사가 난수 상태를 실제로 보고 있다)", () => {
    const s = midGame(1);
    const other = must(parseSave(serializeGame(s), content));
    other.rngState = midGame(99).rngState;
    expect(serializeGame(playSeason(other))).not.toBe(serializeGame(playSeason(s)));
  });

  it("IndexedDB 저장소로도 같다", async () => {
    const storage = await createIndexedDbStorage(new IDBFactory(), () => 0);
    const s = midGame(4);
    await storage.write("manual2", serializeGame(s));
    const loaded = must(parseSave((await storage.read("manual2"))!, content));
    expect(serializeGame(playSeason(loaded))).toBe(serializeGame(playSeason(s)));
  });

  it("깨진 세이브와 미래 버전은 거부한다", () => {
    const text = serializeGame(newGame(5, content));
    expect(parseSave("{not json", content)).toEqual({ ok: false, error: "saveCorrupt" });
    expect(parseSave("[]", content)).toEqual({ ok: false, error: "saveCorrupt" });
    expect(
      parseSave(
        text.replace(
          `"saveVersion":${CURRENT_SAVE_VERSION}`,
          `"saveVersion":${CURRENT_SAVE_VERSION + 1}`,
        ),
        content,
      ),
    ).toEqual({
      ok: false,
      error: "saveTooNew",
    });
    const missing = JSON.parse(text) as Record<string, unknown>;
    delete missing.rngState;
    expect(parseSave(JSON.stringify(missing), content)).toEqual({
      ok: false,
      error: "saveCorrupt",
    });
    const wrongType = JSON.parse(text) as GameState;
    (wrongType.clock as unknown as Record<string, unknown>).season = 7;
    expect(parseSave(JSON.stringify(wrongType), content)).toEqual({
      ok: false,
      error: "saveCorrupt",
    });
  });

  it("마이그레이션: 최신 버전은 항등이고, 단계 함수를 차례로 부른다", () => {
    const raw = JSON.parse(serializeGame(newGame(6, content))) as Record<string, unknown>;
    expect(migrate(raw, content)).toEqual({ ok: true, state: raw });
    const v1 = { ...raw, saveVersion: 1 };
    const chain = {
      1: (d: Record<string, unknown>) => ({ ...d, a: 1 }),
      2: (d: Record<string, unknown>) => ({ ...d, b: (d.a as number) + 1 }),
    };
    const up = migrate(v1, content, chain, 3);
    expect(up.ok && up.state).toMatchObject({ saveVersion: 3, a: 1, b: 2 });
    expect(migrate(v1, content, {}, 2)).toEqual({ ok: false, error: "saveNoMigration" });
    expect(migrate({ saveVersion: 0 }, content)).toEqual({ ok: false, error: "saveCorrupt" });
    expect(migrate(null, content)).toEqual({ ok: false, error: "saveCorrupt" });
  });

  describe("자동 저장 시점", () => {
    const s0 = newGame(7, content);
    const units = Object.values(s0.player.formation.cells) as string[];

    it("계절이 끝나면 저장한다", () => {
      expect(shouldAutosave(s0, endSeason(s0, content))).toBe(true);
    });

    it("결정만 쓰거나 원정이 이동 중이면 저장하지 않는다", () => {
      const scouted = must(applyDecision(s0, { kind: "pass" }, content));
      expect(shouldAutosave(s0, scouted)).toBe(false);
      const declared = must(
        declareExpedition(s0, { kind: "kingdom", id: "edel" }, units, [], content),
      );
      expect(shouldAutosave(s0, declared)).toBe(false);
      const gathered = must(advanceWeek(declared, "continue", content));
      expect(shouldAutosave(declared, gathered)).toBe(false);
    });

    it("원정이 도착해 전투를 기다릴 때와 원정이 끝날 때 저장한다", () => {
      let s = must(declareExpedition(s0, { kind: "kingdom", id: "bern" }, units, [], content));
      s = must(advanceWeek(s, "continue", content)); // 집결
      const arrived = must(advanceWeek(s, "continue", content)); // 이동 1주 → 도착
      expect(arrived.expeditions[0]!.phase).toBe("battle");
      expect(shouldAutosave(s, arrived)).toBe(true);
      const confirmed = must(advanceWeek(arrived, "confirmScout", content));
      expect(shouldAutosave(arrived, confirmed)).toBe(true);
      const back = must(advanceWeek(confirmed, "retreat", content));
      expect(back.expeditions[0]!.phase).toBe("done");
      expect(shouldAutosave(confirmed, back)).toBe(true);
      expect(shouldAutosave(back, back)).toBe(false);
    });
  });
});
