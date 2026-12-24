import { describe, expect, it } from "vitest";
import {
  barsAt,
  duelHits,
  duelTiming,
  duelTrack,
  hitStop,
  sampleTrack,
  type DuelFacts,
} from "@render/duel/plan";

/** T94: 결투 장면의 시간표는 엔진의 합과 승패를 그대로 따른다. */

const FULL = 100;
const win: DuelFacts = {
  exchanges: [
    { aHp: 90, bHp: 76 },
    { aHp: 72, bHp: 58 },
    { aHp: 62, bHp: 30 },
  ],
  result: "aWin",
  rout: false,
  general: true,
};
const draw: DuelFacts = { ...win, exchanges: [{ aHp: 60, bHp: 55 }], result: "draw" };
const lost: DuelFacts = {
  exchanges: win.exchanges.map((x) => ({ aHp: x.bHp, bHp: x.aHp })),
  result: "bWin",
  rout: true,
  general: false,
};

describe("결투 장면의 시간표", () => {
  it("합마다 한 번 부딪히고, 모두 장면 안에 든다", () => {
    for (const general of [true, false]) {
      for (const n of [1, 2, 3]) {
        const { hits, open, dur } = duelTiming(n, general);
        expect(hits).toHaveLength(n);
        expect([open, ...hits, dur]).toEqual([open, ...hits, dur].sort((x, y) => x - y));
      }
    }
    expect(duelTiming(3, true).dur).toBeLessThanOrEqual(4000);
    expect(duelTiming(3, false).dur).toBeLessThan(duelTiming(3, true).dur);
  });

  it("더 크게 때린 쪽이 치고, 비슷하면 맞부딪히며, 마지막은 엔진의 승패다", () => {
    expect(duelHits(win, FULL).map((h) => h.kind)).toEqual(["a", "clash", "a"]);
    expect(duelHits(lost, FULL).map((h) => h.kind)).toEqual(["b", "clash", "b"]);
    expect(duelHits(draw, FULL).map((h) => h.kind)).toEqual(["clash"]);
    // 마지막 합에서 덜 때렸어도 이긴 쪽이 마무리한다.
    const late: DuelFacts = {
      ...win,
      exchanges: [
        { aHp: 95, bHp: 40 },
        { aHp: 60, bHp: 38 },
      ],
    };
    expect(duelHits(late, FULL).at(-1)!.kind).toBe("a");
  });

  it("막대는 부딪힌 뒤에만 바뀌어 결과를 미리 드러내지 않는다", () => {
    const { hits, dur } = duelTiming(3, true);
    expect(barsAt(win, FULL, hits[0]! - 1)).toEqual({ aHp: FULL, bHp: FULL, shown: 0 });
    expect(barsAt(win, FULL, hits[1]!)).toEqual({ aHp: 72, bHp: 58, shown: 2 });
    expect(barsAt(win, FULL, dur)).toEqual({ aHp: 62, bHp: 30, shown: 3 });
  });

  it("끝 자세가 결과와 맞는다: 이기면 서고, 압승을 내주면 무릎을 꿇고, 비기면 둘 다 물러선다", () => {
    const end = (d: DuelFacts, side: "a" | "b") => duelTrack(d, side, FULL).at(-1)!.pose;
    expect([end(win, "a"), end(win, "b")]).toEqual(["stand", "tired"]);
    expect([end(lost, "a"), end(lost, "b")]).toEqual(["kneel", "stand"]);
    expect([end(draw, "a"), end(draw, "b")]).toEqual(["tired", "tired"]);
  });

  it("몸짓의 시각은 늘 앞으로 가고 장면 길이를 넘지 않으며, 같은 시각이면 같은 자세다", () => {
    for (const d of [win, draw, lost, { ...win, rout: true }, { ...draw, general: false }]) {
      const { dur } = duelTiming(d.exchanges.length, d.general);
      for (const side of ["a", "b"] as const) {
        const track = duelTrack(d, side, FULL);
        const times = track.map((k) => k.t);
        expect(times.every((t, i) => i === 0 || t > times[i - 1]!)).toBe(true);
        expect(times.at(-1)).toBeLessThanOrEqual(dur + 1);
        for (let t = 0; t <= dur; t += 40) {
          const now = sampleTrack(track, t);
          expect(now).toEqual(sampleTrack(track, t));
          expect(Number.isFinite(now.x + Object.values(now.pose).reduce((p, v) => p + v, 0))).toBe(
            true,
          );
        }
      }
    }
  });

  it("맞는 순간의 멈춤은 시간을 되돌리지 않는다", () => {
    const hits = duelHits(win, FULL);
    let prev = 0;
    for (let t = 0; t < 4000; t += 5) {
      const now = hitStop(hits, t);
      expect(now).toBeLessThanOrEqual(t);
      expect(now).toBeGreaterThanOrEqual(prev);
      prev = now;
    }
  });
});
