import { describe, expect, it } from "vitest";
import type { BattleEvent } from "@engine/battle/types";
import {
  ROUND_MS_MAX,
  ROUND_MS_MIN,
  buildRoundTimeline,
  highlightRateAt,
  type UnitSnapshot,
} from "@render/battle/timeline";

function unit(
  id: string,
  side: "a" | "b",
  cell: UnitSnapshot["cell"],
  troop = "shield",
): UnitSnapshot {
  return {
    id,
    side,
    cell,
    troop,
    hp: 100,
    maxHp: 100,
    morale: 80,
    alive: true,
  };
}

describe("battle timeline", () => {
  const units = [
    unit("a-F2", "a", "F2"),
    unit("b-F2", "b", "F2"),
    unit("a-B4", "a", "B4", "archer"),
    unit("b-F4", "b", "F4"),
    unit("a-M4", "a", "M4", "priest"),
  ];

  const events: BattleEvent[] = [
    { t: "phase", round: 1, phase: "initiativeFire" },
    {
      t: "hit",
      round: 1,
      phase: "initiativeFire",
      src: "a-B4",
      dst: "b-F4",
      amount: 8,
      crit: false,
      bypass: false,
      covered: 0,
    },
    { t: "phase", round: 1, phase: "rangedFire" },
    {
      t: "hit",
      round: 1,
      phase: "rangedFire",
      src: "a-B4",
      dst: "b-F2",
      amount: 12,
      crit: true,
      bypass: true,
      covered: 2,
    },
    { t: "phase", round: 1, phase: "frontClash" },
    {
      t: "hit",
      round: 1,
      phase: "frontClash",
      src: "a-F2",
      dst: "b-F2",
      amount: 15,
      crit: false,
      bypass: false,
      covered: 0,
    },
    { t: "phase", round: 1, phase: "middle" },
    { t: "heal", round: 1, src: "a-M4", dst: "a-F2", amount: 6 },
    { t: "phase", round: 1, phase: "morale" },
    { t: "morale", round: 1, unit: "b-F2", delta: -10, cause: "damage" },
    { t: "out", round: 1, unit: "b-F2", cause: "hp" },
  ];

  it("같은 이벤트에서 같은 타임라인이 나온다", () => {
    const a = buildRoundTimeline(1, events, units);
    const b = buildRoundTimeline(1, events, units);
    expect(b).toEqual(a);
  });

  it("단계 순서를 지킨다 (주도권 사격 → 후열 → 전열 → 중열)", () => {
    const tl = buildRoundTimeline(1, events, units);
    const firstInit = tl.cues.find((c) => c.kind === "projectile" && c.src === "a-B4" && !c.crit);
    const firstBypass = tl.cues.find((c) => c.kind === "projectile" && c.crit);
    const firstLunge = tl.cues.find((c) => c.kind === "lunge");
    const firstHeal = tl.cues.find((c) => c.kind === "healFx");
    expect(firstInit).toBeDefined();
    expect(firstBypass).toBeDefined();
    expect(firstLunge).toBeDefined();
    expect(firstHeal).toBeDefined();
    expect(firstInit!.at).toBeLessThan(firstBypass!.at);
    expect(firstBypass!.at).toBeLessThan(firstLunge!.at);
    expect(firstLunge!.at).toBeLessThan(firstHeal!.at);
  });

  it("라운드 길이가 8~10초 범위다", () => {
    const tl = buildRoundTimeline(1, events, units);
    expect(tl.durationMs).toBeGreaterThanOrEqual(ROUND_MS_MIN);
    expect(tl.durationMs).toBeLessThanOrEqual(ROUND_MS_MAX);
  });

  it("이탈이 마지막 타격 뒤에 온다", () => {
    const tl = buildRoundTimeline(1, events, units);
    const lastDamage = Math.max(
      0,
      ...tl.cues.filter((c) => c.kind === "damageNum" || c.kind === "healNum").map((c) => c.at),
    );
    const out = tl.cues.find((c) => c.kind === "out");
    expect(out).toBeDefined();
    expect(out!.at).toBeGreaterThan(lastDamage);
  });

  it("결투 타임라인은 하이라이트 구간을 남긴다", () => {
    const duelEvents: BattleEvent[] = [
      {
        t: "duel",
        round: 0,
        cell: "F2",
        a: "a-F2",
        b: "b-F2",
        exchanges: [
          { aHp: 90, bHp: 80 },
          { aHp: 85, bHp: 60 },
          { aHp: 80, bHp: 40 },
        ],
        result: "aWin",
        rout: false,
      },
    ];
    const tl = buildRoundTimeline(0, duelEvents, units);
    expect(tl.cues.some((c) => c.kind === "duel")).toBe(true);
    expect(tl.highlightSpans.some((s) => s.reason === "duel")).toBe(true);
    expect(highlightRateAt(tl.highlightSpans[0]!.start, tl.highlightSpans)).toBe(1);
    expect(highlightRateAt(tl.durationMs - 1, tl.highlightSpans)).toBe(8);
  });
});
