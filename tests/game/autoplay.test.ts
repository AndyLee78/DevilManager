import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { finishBattle, isFinished, stepRound } from "@engine/battle/simulate";
import { autoRun, autoSeason } from "@game/autoplay";
import { advanceWeek, declareExpedition, startExpeditionBattle } from "@game/expedition";
import { atRank } from "@game/levels";
import { newGame as freshGame } from "@game/newGame";
import type { Result } from "@game/result";
import type { Clock, GameState } from "@game/types";

/** 2단계 T23: 세월 넘기기. */

const content = loadContent();

/** 3단계 T28: 잔불은 왕국에 원정할 수 없다. 왕국 원정을 다루는 이 테스트들은 흉마귀에서 시작한다. */
function newGame(seed: number, c: typeof content) {
  return atRank(freshGame(seed, c), "fiend", c);
}
const SEASONS = 8;

function must(r: Result<GameState>): GameState {
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

function index(c: Clock): number {
  return c.year * 4 + c.season;
}

describe("autoRun", () => {
  it("같은 시드와 방침이면 같은 결과다", () => {
    const a = autoRun(newGame(11, content), 4, "scoutWeakest", content);
    const b = autoRun(newGame(11, content), 4, "scoutWeakest", content);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });

  it("8계절을 진행하면 시계가 8계절 나아가고 계절마다 요약이 하나씩 나온다", () => {
    for (const policy of ["idle", "scoutWeakest", "dungeon"] as const) {
      const start = newGame(3, content);
      const r = autoRun(start, SEASONS, policy, content);
      expect(index(r.state.clock) - index(start.clock)).toBe(SEASONS);
      expect(r.seasons).toHaveLength(SEASONS);
      expect(r.seasons.map((s) => index(s.clock))).toEqual(
        Array.from({ length: SEASONS }, (_, i) => index(start.clock) + i),
      );
    }
  });

  it("idle은 싸우지 않는다", () => {
    const r = autoRun(newGame(5, content), 4, "idle", content);
    expect(r.seasons.every((s) => s.battles.length === 0 && s.retreats.length === 0)).toBe(true);
  });

  it("dungeon은 던전하고만 싸운다", () => {
    const r = autoRun(freshGame(5, content), 4, "dungeon", content);
    const ids = new Set(content.dungeons.map((d) => d.id));
    const battles = r.seasons.flatMap((s) => s.battles);
    expect(battles.length).toBeGreaterThan(0);
    expect(battles.every((b) => ids.has(b.targetId))).toBe(true);
  });

  it("scoutWeakest는 왕국에 원정하고, 싸우거나 회군한다", () => {
    const r = autoRun(newGame(9, content), SEASONS, "scoutWeakest", content);
    const kingdoms = new Set(content.kingdoms.map((k) => k.id));
    const touched = r.seasons.flatMap((s) => [...s.battles.map((b) => b.targetId), ...s.retreats]);
    expect(touched.length).toBeGreaterThan(0);
    expect(touched.every((id) => kingdoms.has(id))).toBe(true);
  });

  it("8계절 세월 넘기기가 10초 안에 끝난다", () => {
    const t0 = performance.now();
    autoRun(newGame(21, content), SEASONS, "scoutWeakest", content);
    expect(performance.now() - t0).toBeLessThan(10_000);
  });

  it("계절을 넘긴 원정도 다음 계절에 마저 끝낸다", () => {
    let s = freshGame(13, content);
    const units = Object.values(s.player.formation.cells) as string[];
    s = { ...s, clock: { ...s.clock, week: content.campaign.season.weeks - 1 } };
    s = must(
      declareExpedition(s, { kind: "dungeon", id: content.dungeons[0]!.id }, units, [], content),
    );
    s = must(advanceWeek(s, "continue", content));
    expect(s.expedition!.phase).not.toBe("done");
    const r = autoSeason(s, "idle", content);
    expect(r.state.expedition?.phase ?? "done").toBe("done");
  });
});

describe("startExpeditionBattle recordEvents", () => {
  it("이벤트를 기록하지 않아도 결과는 같다", () => {
    let s = newGame(17, content);
    const units = Object.values(s.player.formation.cells) as string[];
    s = must(
      declareExpedition(s, { kind: "kingdom", id: content.kingdoms[0]!.id }, units, [], content),
    );
    while (s.expedition!.phase !== "battle") s = must(advanceWeek(s, "continue", content));
    const run = (recordEvents: boolean) => {
      const session = startExpeditionBattle(s, content, { recordEvents });
      while (!isFinished(session)) stepRound(session);
      return finishBattle(session);
    };
    const full = run(true);
    const fast = run(false);
    expect(fast.events).toHaveLength(0);
    expect(full.events.length).toBeGreaterThan(0);
    expect({ ...fast, events: [] }).toEqual({ ...full, events: [] });
  });
});
