import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { t } from "@content/text";
import { createRng } from "@engine/rng";
import { standingOutcome } from "@engine/battle/outcome";
import { startBattle } from "@engine/battle/simulate";
import type {
  ArmyInput,
  BattleInput,
  BattleSession,
  CellId,
  Side,
  TroopId,
} from "@engine/battle/types";
import { gateAt, unitsAt } from "@render/battle/timeline";
import { battleBoard, wingState, type BattleBoard } from "@ui/battle/battleBoard";
import { BattleBoardPanel, JudgeRows } from "@ui/battle/BattleBoardPanel";
import { useBattleStore } from "@ui/battle/battleStore";

/** T90 전황판: 판정이 엔진의 승패와 같고, 재생되지 않은 결과를 미리 보여 주지 않는다. */

const content = loadContent();
type Tactic = keyof typeof content.tactics;
const TACTICS = ["bulwark", "wedge", "wings"] as const;

function army(side: Side, tactic: Tactic, ability: number, boss?: CellId): ArmyInput {
  const unit = (id: string, troop: TroopId, cell: CellId) => ({
    id,
    troop,
    cell,
    ability,
    cohesion: content.devPresets.unitCohesion,
  });
  return {
    units: content.tactics[tactic].map((s) =>
      unit(`${side}-${s.cell}`, s.troop as TroopId, s.cell as CellId),
    ),
    reserves: [unit(`${side}-res`, "shield", "F1")],
    ...(boss === undefined ? {} : { bossUnitId: `${side}-${boss}` }),
  };
}

/** 패주 기준이 다른 군대(T113). */
function few(n: number, ability: number): ArmyInput {
  const all = army("b", "wings", ability);
  return { units: all.units.slice(0, n), routAtOrBelow: 2 };
}

const SIEGE = { gateHp: 300, wall: 10, defenderThrMult: 1.1, gateDamageRatio: 0.25 };

const CASES: [string, BattleInput, Side][] = [
  ...TACTICS.flatMap((a) =>
    TACTICS.map((b): [string, BattleInput, Side] => [
      `야전 ${a}-${b}`,
      { a: army("a", a, 70), b: army("b", b, 70) },
      "a",
    ]),
  ),
  ["일방적인 야전", { a: army("a", "bulwark", 50), b: army("b", "wedge", 90) }, "a"],
  ["던전", { a: army("a", "wedge", 80), b: army("b", "bulwark", 60, "F3") }, "a"],
  ["공성", { a: army("a", "bulwark", 60), b: army("b", "wedge", 80), siege: SIEGE }, "b"],
  ["못 뚫는 공성", { a: army("a", "bulwark", 90), b: army("b", "wedge", 60), siege: SIEGE }, "b"],
  ["소수 정예", { a: army("a", "bulwark", 60), b: few(6, 95) }, "a"],
  ["소수 정예를 막는 공성", { a: army("a", "wedge", 84), b: few(4, 95), siege: SIEGE }, "a"],
];

const store = () => useBattleStore.getState();

function boardNow(): BattleBoard {
  const s = store();
  return battleBoard({
    units: unitsAt(s.displayUnits, s.timeline, s.timeMs),
    gateHp: gateAt(s.gateHp, s.timeline, s.timeMs),
    session: s.session!,
    playerSide: s.playerSide,
  });
}

function begin(input: BattleInput, side: Side): BattleSession {
  const session = startBattle({ ...input, recordEvents: true }, content, createRng(3));
  store().beginFromSession(session, side);
  return session;
}

/** 장면마다 부른다. 장면의 끝에서는 다음 장면으로 넘긴다. */
function playScenes(each: () => void): void {
  for (let i = 0; i < 20 && store().phase !== "finished"; i++) {
    each();
    store().onSceneEnded();
  }
  expect(store().phase).toBe("finished");
}

beforeEach(() => {
  store().reset();
  store().setWatchMode("full");
});

describe("전황판", () => {
  it.each(CASES)("%s: 끝난 뒤의 판정이 엔진의 승패와 같다", (_, input, side) => {
    const session = begin(input, side);
    playScenes(() => undefined);
    const board = boardNow();
    expect(board.verdict).toEqual({
      win: session.result!.winner === side,
      reason: session.result!.reason,
    });
    expect(board.units.ours).toBe(session.result!.survivors[side]);
  });

  it.each(CASES)("%s: 장면이 시작될 때는 이 라운드의 결과를 모른다", (_, input, side) => {
    begin(input, side);
    let last: BattleBoard | undefined;
    playScenes(() => {
      const now = boardNow();
      if (last !== undefined) expect(now).toEqual(last);
      // 장면을 끝까지 튼 뒤의 값이 다음 장면의 시작 값이다.
      const s = store();
      useBattleStore.setState({ timeMs: s.timeline!.durationMs });
      const shown = boardNow();
      last = battleBoard({
        units: s.session!.units.map((u) => ({
          ...u,
          side: u.side === side ? ("a" as const) : ("b" as const),
        })),
        gateHp: s.session!.siege?.gateHp,
        session: s.session!,
        playerSide: side,
      });
      expect(shown.units).toEqual(last.units);
      expect(shown.front).toEqual(last.front);
      // 부서진 성문은 0까지만 보인다.
      if (last.gate !== undefined) last.gate.hp = Math.max(0, last.gate.hp);
      expect(shown.gate).toEqual(last.gate);
    });
  });

  it.each(CASES)("%s: 세 구역의 합이 전체와 같다", (_, input, side) => {
    begin(input, side);
    playScenes(() => {
      const b = boardNow();
      for (const k of ["ours", "theirs"] as const) {
        expect(b.wings.reduce((n, w) => n + w.front[k], 0)).toBe(b.front[k]);
        expect(b.wings.reduce((n, w) => n + w.hp[k], 0)).toBeCloseTo(b.hp[k]);
      }
    });
  });

  it("교체 장면에서 나가는 부대와 들어오는 부대를 함께 세지 않는다", () => {
    const session = begin(CASES[0]![1], "a");
    store().openIntervene();
    store().selectSubTarget("a", "F3");
    store().queueReserveIn("a-res");
    store().onSceneEnded();
    expect(session.subsUsed.a).toBe(1);
    expect(boardNow().units.ours).toBe(11);
    expect(
      unitsAt(store().displayUnits, store().timeline, 0).find((u) => u.id === "a-res")?.alive,
    ).toBe(false);
    useBattleStore.setState({ timeMs: 1000 });
    expect(boardNow().units.ours).toBe(11);
    expect(
      unitsAt(store().displayUnits, store().timeline, 1000).find((u) => u.id === "a-F3")?.alive,
    ).toBe(false);
  });

  it("전열과 체력이 모두 같으면 수비 측이 이긴다", () => {
    const u = (id: string, side: Side, cell: CellId) => ({ id, side, cell, hp: 10, alive: true });
    const units = (["F1", "F2", "F3", "F4", "F5"] as const).flatMap((c) => [
      u(`a${c}`, "a", c),
      u(`b${c}`, "b", c),
    ]);
    const now = (list: typeof units) => standingOutcome(list, content.balance, {}, undefined);
    expect(now(units)).toMatchObject({ winner: "a", reason: "defenderTie" });
    // 아직 라운드가 남았어도 4개 이하면 패주로 본다.
    expect(now(units.filter((x) => x.id !== "aF1"))).toMatchObject({ winner: "b", reason: "rout" });
  });
});

describe("구역의 상태", () => {
  it.each([
    [60, 40, "ahead"],
    [59, 41, "even"],
    [41, 59, "even"],
    [40, 60, "behind"],
    [0, 10, "noAlly"],
    [10, 0, "noEnemy"],
    [0, 0, "empty"],
  ] as const)("아군 %i, 적군 %i이면 %s", (ours, theirs, state) => {
    expect(wingState({ ours, theirs })).toBe(state);
  });
});

describe("전황판 그림", () => {
  it("야전은 전열과 체력을, 공성은 성문을 보인다", () => {
    begin(CASES[0]![1], "a");
    const field = renderToStaticMarkup(createElement(BattleBoardPanel, { board: boardNow() }));
    expect(field).toContain(t("ui.board.front"));
    for (const w of ["left", "center", "right"]) expect(field).toContain(t(`ui.board.wing.${w}`));
    store().reset();
    begin({ ...CASES[0]![1], siege: SIEGE }, "b");
    const siege = renderToStaticMarkup(createElement(BattleBoardPanel, { board: boardNow() }));
    // 「성문」은 누르는 말이라(T170) 태그를 걷고 글만 본다.
    expect(siege.replace(/<[^>]+>/g, "")).toContain(t("ui.board.gate", { hp: 300, max: 300 }));
    expect(siege).not.toContain(t("ui.board.front"));
  });

  it("결과 창은 승패를 가른 줄에 표시를 단다", () => {
    begin(CASES[0]![1], "a");
    const html = renderToStaticMarkup(
      createElement(JudgeRows, { board: boardNow(), reason: "frontLanes" }),
    );
    expect(html.split(t("ui.board.decided"))).toHaveLength(2);
    expect(html.indexOf(t("ui.board.decided"))).toBeGreaterThan(html.indexOf(t("ui.board.front")));
    expect(html.indexOf(t("ui.board.decided"))).toBeLessThan(html.indexOf(t("ui.board.hp")));
  });
});
