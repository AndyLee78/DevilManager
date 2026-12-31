import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { t } from "@content/text";
import type { BattleEvent } from "@engine/battle/types";
import { buildRoundTimeline, duelAt, duelSkipTo, type UnitSnapshot } from "@render/battle/timeline";
import { DuelWords, roomForWords } from "@render/duel/DuelStage";
import { useBattleStore } from "@ui/battle/battleStore";
import { duelText } from "@ui/battle/duelText";

/** T94: 결투 장면의 순서, 건너뛰기, 글. */

const unit = (id: string, side: "a" | "b", generalId?: string): UnitSnapshot => ({
  id,
  side,
  cell: "M4",
  troop: "priest",
  hp: 100,
  maxHp: 100,
  morale: 80,
  alive: true,
  ...(generalId === undefined ? {} : { generalId }),
});
const units = [unit("a1", "a", "g1"), unit("b1", "b"), unit("a2", "a"), unit("b2", "b")];
const duel = (a: string, b: string): BattleEvent => ({
  t: "duel",
  round: 0,
  cell: "M4",
  a,
  b,
  exchanges: [
    { aHp: 90, bHp: 80 },
    { aHp: 80, bHp: 50 },
  ],
  result: "aWin",
  rout: false,
});
const timeline = buildRoundTimeline(0, [duel("a1", "b1"), duel("a2", "b2")], units);
const cues = timeline.cues.filter((c) => c.kind === "duel");

describe("결투 장면", () => {
  it("장군 결투가 더 길고, 결투끼리는 틈 없이 이어진다", () => {
    expect(cues.map((c) => c.general)).toEqual([true, false]);
    expect(cues[0]!.dur).toBeGreaterThan(cues[1]!.dur);
    expect(cues[1]!.at).toBe(cues[0]!.at + cues[0]!.dur);
    expect(duelAt(timeline, 0)).toBeUndefined();
    expect(duelAt(timeline, cues[0]!.at)).toEqual({ cue: cues[0], left: 1 });
    expect(duelAt(timeline, cues[1]!.at)).toEqual({ cue: cues[1], left: 0 });
  });

  it("건너뛰면 그 결투의 끝, 모두 건너뛰면 마지막 결투의 끝이다", () => {
    const at = cues[0]!.at + 10;
    const end = cues[1]!.at + cues[1]!.dur;
    expect(duelSkipTo(timeline, at, false)).toBe(cues[1]!.at);
    expect(duelSkipTo(timeline, at, true)).toBe(end);
    expect(end).toBeLessThan(timeline.durationMs);
    expect(duelSkipTo(timeline, end, true)).toBeUndefined();
    expect(duelSkipTo(null, 0, true)).toBeUndefined();
  });

  describe("스토어", () => {
    beforeEach(() => {
      useBattleStore.getState().reset();
      useBattleStore.setState({ timeline, timeMs: cues[0]!.at, phase: "paused" });
    });
    it("건너뛰어도 멈춘 채로 있고, 소리를 거르도록 횟수가 는다", () => {
      const { skips } = useBattleStore.getState();
      useBattleStore.getState().skipDuel(false);
      expect(useBattleStore.getState()).toMatchObject({
        timeMs: cues[1]!.at,
        phase: "paused",
        skips: skips + 1,
      });
      useBattleStore.getState().skipDuel(true);
      useBattleStore.getState().skipDuel(true);
      expect(useBattleStore.getState().skips).toBe(skips + 2);
    });
  });

  it("이름은 장군, 부대, 병종 순으로 찾고, 효과의 수는 밸런스에서 읽는다", () => {
    const { duel: balance } = loadContent().balance;
    const text = (over: Partial<(typeof cues)[number]>, named = true) =>
      duelText(
        { ...cues[0]!, ...over },
        units,
        balance,
        named
          ? { general: () => "바르가", unit: (id) => (id === "a2" ? "가시단" : undefined) }
          : {},
      );
    expect(text({}).a).toBe("바르가");
    expect(text({ a: "a2" }).a).toBe("가시단");
    expect(text({}, false).a).toBe(t("troop.priest"));
    const pct = (n: number) => ({ pct: Math.round(n * 100) });
    expect(text({}).outcome).toBe(t("ui.duelStage.win", pct(balance.initiativeBonus)));
    expect(text({ rout: true }).outcome).toBe(t("ui.duelStage.rout"));
    expect(text({ result: "bWin" }).outcome).toBe(t("ui.duelStage.loss", pct(balance.lossHpRatio)));
    expect(text({ result: "bWin", rout: true }).outcome).toBe(t("ui.duelStage.routed"));
    expect(text({ result: "draw" }).outcome).toBe(t("ui.duelStage.draw", pct(balance.drawHpRatio)));
  });
});

describe("작은 장면의 글 (T169)", () => {
  const cue = cues[0]!;
  const text = { title: "결투", a: "왼쪽", b: "오른쪽", place: "레인 4", outcome: "승리" };
  const at = (ms: number) => renderToStaticMarkup(createElement(DuelWords, { cue, text, ms }));

  it("이름과 칸은 처음부터 적고, 결과는 마지막 합 뒤에 적는다", () => {
    for (const word of ["왼쪽", "오른쪽", "레인 4"]) expect(at(0)).toContain(word);
    expect(at(0)).not.toContain("승리");
    expect(at(cue.dur - 1)).toContain("승리");
  });

  it("세로 전장에서만 바깥에 적는다", () => {
    expect(roomForWords(360, 360)).toBe(true);
    expect(roomForWords(336, 336)).toBe(true);
    expect(roomForWords(640, 360)).toBe(false);
  });
});
