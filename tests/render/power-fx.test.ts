import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { startBattle, stepRound } from "@engine/battle/simulate";
import type { ArmyInput, CellId, PowerId, PowerOrder, Side, TroopId } from "@engine/battle/types";
import { needsLane } from "@engine/battle/powers";
import { createRng } from "@engine/rng";
import { cellAnchor, laneFootY, LANE_H, TALL, WIDE, type BoardLayout } from "@render/layout";
import { powerRects, type PowerCue } from "@render/battle/powerFx";
import { buildRoundTimeline, snapshotUnits, unitsAt } from "@render/battle/timeline";

/** T122: 권능의 장면. 막대는 엔진의 값과 같고, 권능마다 모양이 다르다. */

const content = loadContent();
const POWERS: PowerId[] = [
  "dreadCry",
  "bloodPact",
  "shadowVeil",
  "dominion",
  "fireRain",
  "ironWall",
  "gale",
];

function army(side: Side): ArmyInput {
  return {
    units: content.tactics.wedge.map((s) => ({
      id: `${side}-${s.cell}`,
      troop: s.troop as TroopId,
      cell: s.cell as CellId,
      ability: 65,
      cohesion: 50,
    })),
    reserves: [],
    ...(side === "a" ? { powers: { loaded: POWERS, uses: POWERS.length } } : {}),
  };
}

const cue = (power: PowerId): PowerCue => ({
  kind: "power",
  at: 0,
  side: "a",
  power,
  lanes: power === "shadowVeil" ? [2, 3, 4] : needsLane(power) ? [3] : [],
  units: power === "dreadCry" ? ["b-F3"] : needsLane(power) ? [] : ["a-F3"],
  dur: 1300,
});
const whereIn = (layout: BoardLayout) => (id: string) => {
  const side = id[0] as Side;
  return { ...cellAnchor(side, id.slice(2) as CellId, layout), side };
};
const where = whereIn(WIDE);

describe("권능의 장면", () => {
  it("권능이 든 라운드의 끝에서 체력과 사기 막대가 세션과 같다", () => {
    const session = startBattle(
      { a: army("a"), b: army("b"), recordEvents: true },
      content,
      createRng(3),
    );
    stepRound(session, {});
    const before = snapshotUnits(session.units);
    const hurt = before.find((u) => u.side === "a" && u.alive && u.hp < u.maxHp)!;
    const lane = Number(before.find((u) => u.side === "b" && u.alive)!.cell.slice(1));
    const orders: PowerOrder[] = [
      { side: "a", power: "dreadCry", lane },
      { side: "a", power: "bloodPact", unitId: hurt.id },
      { side: "a", power: "dominion" },
    ];
    stepRound(session, { powers: orders });
    expect(session.lastPowerFailures).toEqual([]);
    const events = session.events.filter((e) => e.round === session.round);
    const tl = buildRoundTimeline(session.round, events, before);
    const end = unitsAt(before, tl, tl.durationMs + 1);
    for (const u of session.units.filter((x) => x.alive)) {
      const shown = end.find((x) => x.id === u.id)!;
      expect(shown.hp).toBeCloseTo(u.hp, 6);
      expect(shown.morale).toBeCloseTo(u.morale, 6);
    }
    // 첫 타격은 권능 셋이 모두 듣고 난 뒤다.
    const impact = Math.max(...tl.cues.filter((c) => c.kind === "power").map((c) => c.at)) + 450;
    const strikes = tl.cues.filter((c) => c.kind === "damageNum" || c.kind === "projectile");
    expect(Math.min(...strikes.map((c) => c.at))).toBeGreaterThan(impact);
    expect(tl.highlightSpans.some((s) => s.reason === "power")).toBe(true);
  });

  it.each([WIDE, TALL])("$id: 권능마다 색과 모양이 다르고 전장 안에 그린다", (layout) => {
    const shapes = POWERS.map((p) => {
      const rects = powerRects(cue(p), 600, whereIn(layout), false, layout);
      expect(rects.length).toBeGreaterThan(0);
      for (const r of rects) {
        expect(r.x).toBeGreaterThanOrEqual(0);
        expect(r.x + r.w).toBeLessThanOrEqual(layout.w);
        expect(r.y).toBeGreaterThanOrEqual(0);
        expect(r.y + r.h).toBeLessThanOrEqual(layout.h);
        expect(r.alpha).toBeLessThanOrEqual(1);
      }
      return JSON.stringify(rects.map(({ w, h }) => [w, h]));
    });
    expect(new Set(shapes).size).toBe(POWERS.length);
  });

  it("세로 전장에서 레인을 겨눈 권능은 그 레인에 선다(T166)", () => {
    const foot = laneFootY(3, TALL);
    for (const power of ["dreadCry", "fireRain", "ironWall", "gale"] as const) {
      for (const r of powerRects({ ...cue(power), units: [] }, 600, whereIn(TALL), false, TALL)) {
        expect(r.y + r.h).toBeGreaterThan(foot - TALL.laneH);
        expect(r.y).toBeLessThanOrEqual(foot + 6);
      }
    }
  });

  it("외침의 꺾쇠는 고른 레인 안에 있다", () => {
    const foot = laneFootY(3);
    for (const r of powerRects({ ...cue("dreadCry"), units: [] }, 600, where, false)) {
      expect(r.y).toBeGreaterThan(foot - LANE_H);
      expect(r.y).toBeLessThanOrEqual(foot);
    }
  });

  it("동작 줄이기에서는 움직이지 않고, 켜고 끌 때 천천히 바뀐다", () => {
    for (const p of POWERS) {
      const place = (ms: number) =>
        powerRects(cue(p), ms, where, true).map(({ x, y, w, h }) => [x, y, w, h]);
      expect(place(300)).toEqual(place(900));
      const alpha = (ms: number) => powerRects(cue(p), ms, where, true)[0]!.alpha;
      expect(alpha(20)).toBeLessThan(alpha(110));
      expect(alpha(110)).toBeLessThan(alpha(400));
    }
  });
});
