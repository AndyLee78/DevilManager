import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { t } from "@content/text";
import { startBattle } from "@engine/battle/simulate";
import type { ArmyInput, CellId, Side, TroopId } from "@engine/battle/types";
import { createRng } from "@engine/rng";
import type { SubstitutionAdvice } from "@game/substitutionAdvice";
import { battleAdvice } from "@ui/battle/battleAdvice";
import { BattleAdviceBar } from "@ui/battle/BattleAdviceBar";
import { useBattleStore } from "@ui/battle/battleStore";

/** T93: 제안은 재생된 것만 보고 뜨고, 받아들이면 직접 고른 교체와 같다. */

const content = loadContent();
const store = () => useBattleStore.getState();

function army(side: Side, ability: number): ArmyInput {
  const unit = (id: string, troop: TroopId, cell: CellId) => ({
    id,
    troop,
    cell,
    ability,
    cohesion: 50,
  });
  return {
    units: content.tactics.bulwark.map((s) =>
      unit(`${side}-${s.cell}`, s.troop as TroopId, s.cell as CellId),
    ),
    reserves: (["shield", "shield", "priest", "archer"] as const).map((x, i) =>
      unit(`${side}-res${i}`, x, "F1"),
    ),
  };
}

function begin(playerSide: Side = "a"): void {
  store().reset();
  useBattleStore.setState({ watchMode: "full", speed: 1 });
  const weak = { [playerSide]: 60, [playerSide === "a" ? "b" : "a"]: 72 } as Record<Side, number>;
  const input = { a: army("a", weak.a), b: army("b", weak.b), recordEvents: true };
  store().beginFromSession(startBattle(input, content, createRng(5)), playerSide);
}

const now = (): SubstitutionAdvice | undefined => {
  const s = store();
  return s.session === null || s.phase === "finished"
    ? undefined
    : battleAdvice({ ...s, session: s.session, dismissed: s.dismissedAdvice });
};

/** 제안이 처음 뜨는 순간까지 재생한다. */
function playToAdvice(): SubstitutionAdvice {
  for (let i = 0; i < 5000 && store().phase !== "finished"; i += 1) {
    const advice = now();
    if (advice !== undefined) return advice;
    if (store().tick(50)) store().onSceneEnded();
  }
  throw new Error("no advice");
}

/** 지금 장면을 끝내고 다음 라운드를 계산한다. */
function nextRound(): void {
  while (!store().tick(100));
  store().onSceneEnded();
}

describe("화면의 교체 제안 (T93)", () => {
  beforeEach(() => begin());

  it.each(["a", "b"] as const)(
    "쓰러지는 장면이 끝나기 전에는 뜨지 않는다 (플레이어 %s)",
    (side) => {
      begin(side);
      const advice = playToAdvice();
      const s = store();
      const out = s.timeline!.cues.find((c) => c.kind === "out" && c.unitId === advice.fallenId)!;
      expect(out.at).toBeGreaterThan(0);
      expect(out.kind === "out" && out.at + out.dur).toBeLessThanOrEqual(s.timeMs);
      // 세션은 장면이 시작될 때 이미 이 부대를 잃었다.
      expect(s.session!.units.find((u) => u.id === advice.fallenId)!.alive).toBe(false);
      for (const timeMs of [out.at - 1, out.at + 1]) {
        useBattleStore.setState({ timeMs });
        expect(now()?.fallenId).not.toBe(advice.fallenId);
      }
    },
  );

  it.each(["a", "b"] as const)(
    "받아들이면 직접 고른 교체와 같은 전투가 된다 (플레이어 %s)",
    (side) => {
      begin(side);
      const advice = playToAdvice();
      store().acceptAdvice(advice.cell, advice.inReserveId);
      expect(store().phase).toBe("playing");
      const accepted = store().pendingSubs;
      nextRound();
      const first = structuredClone(store().session!);
      expect(first.subsUsed[side]).toBe(1);
      expect(store().lastSubFailures).toEqual([]);

      begin(side);
      playToAdvice();
      store().openIntervene();
      // 화면에서는 플레이어가 늘 왼쪽(a)이다.
      store().selectSubTarget("a", advice.cell);
      store().queueReserveIn(advice.inReserveId);
      expect(store().pendingSubs).toEqual(accepted);
      store().togglePause();
      nextRound();
      const second = store().session!;
      expect(second.events).toEqual(first.events);
      expect(second.units).toEqual(first.units);
      expect(second.rngState).toEqual(first.rngState);
    },
  );

  it("받아들인 칸은 부대가 들어서는 장면 전에도 다시 권하지 않는다", () => {
    const advice = playToAdvice();
    store().acceptAdvice(advice.cell, advice.inReserveId);
    nextRound();
    expect(store().timeMs).toBe(0);
    expect(store().timeline!.cues.some((c) => c.kind === "sub" && c.at > 0)).toBe(true);
    expect(now()?.cell).not.toBe(advice.cell);
  });

  it("거절하면 그 부대의 자리는 다시 권하지 않고, 새 전투에서는 잊는다", () => {
    const advice = playToAdvice();
    store().dismissAdvice(advice.fallenId);
    expect(now()?.fallenId).not.toBe(advice.fallenId);
    expect(store().pendingSubs).toEqual([]);
    begin();
    expect(store().dismissedAdvice).toEqual([]);
  });

  it("멈추기: 같은 제안에는 한 번만 멈추고, 답하면 다시 흐른다. 직접 멈춘 것은 그대로 둔다", () => {
    const advice = playToAdvice();
    store().pauseForAdvice(advice.fallenId);
    expect(store().phase).toBe("paused");
    store().togglePause();
    store().pauseForAdvice(advice.fallenId);
    expect(store().phase).toBe("playing");
    store().pauseForAdvice("other");
    store().acceptAdvice(advice.cell, advice.inReserveId);
    expect(store().phase).toBe("playing");
    store().togglePause();
    store().dismissAdvice("other");
    expect(store().phase).toBe("paused");
  });

  it("제안 줄은 까닭, 자리, 예비대와 남은 교체를 말한다", () => {
    const advice: SubstitutionAdvice = {
      reason: "rout",
      cell: "M3",
      fallenId: "x",
      inReserveId: "r",
      toRout: 1,
    };
    const props = { advice, reserve: "방패대", subsLeft: 2, onAccept() {}, onDismiss() {} };
    const html = renderToStaticMarkup(createElement(BattleAdviceBar, props));
    expect(html).toContain(t("ui.advice.rout", { row: t("row.M"), lane: 3, n: 1 }));
    expect(html).toContain(t("ui.advice.reserve", { unit: "방패대" }));
    expect(html).toContain(t("ui.advice.accept", { n: 2 }));
    expect(html).not.toContain("ui.advice");
  });
});
