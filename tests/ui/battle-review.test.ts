import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { t } from "@content/text";
import { createRng } from "@engine/rng";
import { finishBattle, isFinished, startBattle, stepRound } from "@engine/battle/simulate";
import type {
  ArmyInput,
  BattleEvent,
  BattleInput,
  BattleSession,
  CellId,
  Side,
  TroopId,
} from "@engine/battle/types";
import { battleReview, wingOf } from "@ui/battle/battleReview";
import { BattleReviewPanel } from "@ui/battle/BattleReviewPanel";
import { useBattleStore, type WatchMode } from "@ui/battle/battleStore";

/** T61(개선 기획서 I-01): 요약이 원본 기록과 일치하고, 일어나지 않은 일은 나오지 않는다. */

const content = loadContent();
type Tactic = keyof typeof content.tactics;

function army(side: Side, tactic: Tactic, ability: number, reserves: TroopId[] = []): ArmyInput {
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
    reserves: reserves.map((troop, i) => unit(`${side}-res-${i}`, troop, "F1")),
  };
}

function play(input: BattleInput, seed = 1): BattleSession {
  const s = startBattle(input, content, createRng(seed));
  while (!isFinished(s)) stepRound(s);
  finishBattle(s);
  return s;
}

type Of<T extends BattleEvent["t"]> = Extract<BattleEvent, { t: T }>;
function events<T extends BattleEvent["t"]>(s: BattleSession, kind: T): Of<T>[] {
  return s.events.filter((e): e is Of<T> => e.t === kind);
}

/** 원본 이벤트에서 따로 세어 요약과 맞춘다. */
function expectMatchesLog(s: BattleSession, side: Side) {
  const r = battleReview(s, side);
  const unit = (id: string) => s.units.find((u) => u.id === id)!;
  const duels = events(s, "duel");
  const win = side === "a" ? "aWin" : "bWin";
  const sum = (k: "won" | "lost" | "draw") => r.wings.reduce((n, w) => n + w[k], 0);
  expect(sum("won")).toBe(duels.filter((d) => d.result === win).length);
  expect(sum("draw")).toBe(duels.filter((d) => d.result === "draw").length);
  expect(sum("won") + sum("lost") + sum("draw")).toBe(duels.length);
  expect(r.wings.flatMap((w) => w.duels.map((d) => d.cell)).sort()).toEqual(
    duels.map((d) => d.cell).sort(),
  );

  const outs = events(s, "out");
  expect(r.rounds.flatMap((x) => x.outs)).toHaveLength(outs.length);
  const own = outs.filter((e) => unit(e.unit).side === side);
  if (own.length === 0) {
    expect(r.firstOut).toBeUndefined();
  } else {
    const first = Math.min(...own.map((e) => e.round));
    expect(r.firstOut!.round).toBe(first);
    expect(r.firstOut!.units.map((o) => o.unitId)).toEqual(
      own.filter((e) => e.round === first).map((e) => e.unit),
    );
    for (const o of r.firstOut!.units) expect(o.cell).toBe(unit(o.unitId!).cell);
  }
  expect(r.rounds.flatMap((x) => x.subs)).toHaveLength(events(s, "sub").length);
  expect(r.rounds.reduce((n, x) => n + x.bypassed, 0)).toBe(
    events(s, "hit").filter((h) => h.bypass && unit(h.dst).side === side).length,
  );
  return r;
}

describe("전투 복기", () => {
  it("구역은 좌익 1~2, 중앙 3~5, 우익 6~7이다", () => {
    const g = content.balance.grid;
    expect([1, 2, 3, 4, 5, 6, 7].map((l) => wingOf(l, g.hybridLanes, g.lanes))).toEqual([
      "left",
      "left",
      "center",
      "center",
      "center",
      "right",
      "right",
    ]);
  });

  it("이긴 전투와 진 전투 모두, 어느 쪽에서 보아도 원본 기록과 맞는다", () => {
    const tactics: Tactic[] = ["bulwark", "wedge", "wings"];
    const winners = new Set<Side>();
    for (const a of tactics) {
      for (const b of tactics) {
        for (const seed of [1, 2, 3]) {
          const s = play({ a: army("a", a, 60), b: army("b", b, 60) }, seed);
          winners.add(s.result!.winner);
          expectMatchesLog(s, "a");
          expectMatchesLog(s, "b");
        }
      }
    }
    expect([...winners].sort()).toEqual(["a", "b"]);
  });

  it("양쪽에서 본 결투 승패는 서로 뒤집힌다(공성에서는 플레이어가 b다)", () => {
    const s = play({ a: army("a", "wedge", 60), b: army("b", "bulwark", 60) });
    const a = battleReview(s, "a");
    const b = battleReview(s, "b");
    expect(a.wings.length).toBeGreaterThan(0);
    expect(b.wings.map((w) => [w.wing, w.lost, w.won, w.draw])).toEqual(
      a.wings.map((w) => [w.wing, w.won, w.lost, w.draw]),
    );
  });

  it("겹친 칸이 없으면 결투 구역도 결투 안내도 없다", () => {
    const only = (side: Side, row: "F" | "B"): ArmyInput => {
      const full = army(side, "bulwark", 60);
      return { units: full.units.filter((u) => u.cell.startsWith(row)) };
    };
    const s = play({ a: only("a", "F"), b: only("b", "B") });
    expect(events(s, "duel")).toHaveLength(0);
    const r = expectMatchesLog(s, "a");
    expect(r.wings).toEqual([]);
    expect(r.notes.some((n) => n.kind === "duelWing")).toBe(false);
    const html = renderToStaticMarkup(createElement(BattleReviewPanel, { review: r }));
    expect(html).toContain(t("ui.review.noDuels"));
  });

  it("이탈한 아군이 없으면 첫 이탈을 만들지 않는다", () => {
    const s = play({ a: army("a", "bulwark", 95), b: army("b", "bulwark", 5) });
    expect(s.result!.outUnits.a).toEqual([]);
    const r = expectMatchesLog(s, "a");
    expect(r.firstOut).toBeUndefined();
    expect(r.notes.some((n) => n.kind === "firstOut")).toBe(false);
    expect(renderToStaticMarkup(createElement(BattleReviewPanel, { review: r }))).toContain(
      t("ui.review.noOut"),
    );
  });

  it("교체로 나간 부대는 이탈로 세지 않고, 들어온 부대의 칸을 적는다", () => {
    const s = startBattle(
      { a: army("a", "bulwark", 60, ["shield"]), b: army("b", "wedge", 60) },
      content,
      createRng(1),
    );
    const out = s.units.find((u) => u.side === "a" && u.alive)!;
    stepRound(s, {
      substitutions: [{ side: "a", outUnitId: out.id, inReserveId: "a-res-0" }],
    });
    while (!isFinished(s)) stepRound(s);
    finishBattle(s);
    const r = expectMatchesLog(s, "a");
    expect(r.rounds[0]!.round).toBe(1);
    expect(r.rounds[0]!.subs).toEqual([
      { ours: true, cell: out.cell, inTroop: "shield", inUnit: "a-res-0", outUnit: out.id },
    ]);
    expect(r.rounds.flatMap((x) => x.outs).some((o) => o.unitId === out.id)).toBe(false);
  });

  it("적의 부대 id와 능력치는 요약에 담지 않는다", () => {
    const s = play({ a: army("a", "wedge", 60), b: army("b", "wings", 60) });
    const text = JSON.stringify(battleReview(s, "a"));
    for (const u of s.units.filter((x) => x.side === "b")) expect(text).not.toContain(`"${u.id}"`);
    expect(text).not.toMatch(/cohesion|morale":|ability|maxHp/);
  });
});

describe("재생 속도와 시청 모드", () => {
  beforeEach(() => {
    useBattleStore.getState().reset();
  });

  it("세 모드와 두 속도의 요약이 같다", () => {
    const run = (mode: WatchMode, speed: 1 | 4) => {
      const store = useBattleStore.getState();
      store.reset();
      store.setWatchMode(mode);
      store.setSpeed(speed);
      store.beginFromSession(
        startBattle(
          { a: army("a", "wedge", 60), b: army("b", "bulwark", 60) },
          content,
          createRng(7),
        ),
        "a",
      );
      for (let i = 0; i < 200_000 && useBattleStore.getState().phase !== "finished"; i += 1) {
        const s = useBattleStore.getState();
        if (s.tick(16)) s.onSceneEnded();
      }
      expect(useBattleStore.getState().phase).toBe("finished");
      return battleReview(useBattleStore.getState().session!, "a");
    };
    const base = run("full", 1);
    for (const mode of ["full", "highlight", "result"] as const) {
      expect(run(mode, 4)).toEqual(base);
    }
  });
});
