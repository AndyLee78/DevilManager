import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { t } from "@content/text";
import type { BattleResult } from "@engine/battle/types";
import { generalsToLose, settleBattle } from "@game/battleOutcome";
import { advanceWeek, declareExpedition } from "@game/expedition";
import { newGame } from "@game/newGame";
import type { Result } from "@game/result";
import { assignGeneral } from "@game/barracks";
import type { GameState } from "@game/types";
import { LostGenerals } from "@ui/battle/LostGenerals";

/** T183: 결과 창이 전사한 우리 장군을 승패 바로 아래에서 말한다. */

const content = loadContent();

function must(r: Result<GameState>): GameState {
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

function result(died: boolean): BattleResult {
  return {
    winner: "b",
    reason: "rout",
    endRound: 4,
    duels: [],
    survivors: { a: 3, b: 3 },
    outUnits: { a: [], b: [] },
    fielded: { a: [], b: [] },
    stood: { a: [], b: [] },
    fallenGenerals: [
      { generalId: "p-g1", side: "a", ...(died ? { diedRoll: true } : {}) },
      { generalId: "enemy", side: "b", diedRoll: true },
    ],
    events: [],
  };
}

const start = must(assignGeneral(newGame(4, content), "p-u1", "p-g1", content));

function atBattle(): GameState {
  const f = start.player.formation;
  const units = Object.values(f.cells) as string[];
  const target = { kind: "dungeon", id: "ruinedWatch" } as const;
  const done = structuredClone(start);
  delete done.prologue;
  let s = must(declareExpedition(done, target, units, f.reserves, content));
  while (s.expeditions[0]!.phase !== "battle") s = must(advanceWeek(s, "continue", content));
  return s;
}

describe("전사한 우리 장군", () => {
  it("반영하면 사라질 우리 장군과 그 부대만 고른다", () => {
    const s = atBattle();
    const lost = generalsToLose(s, result(true), content);
    expect(lost.map((x) => [x.general.id, x.unit.id])).toEqual([["p-g1", "p-u1"]]);
    const after = must(settleBattle(s, result(true), content));
    expect(after.player.generals.some((g) => g.id === "p-g1")).toBe(false);
    expect(after.news.some((n) => n.textKey === "news.person.generalDied")).toBe(true);
    // 쓰러지기만 했으면 잃지 않는다.
    expect(generalsToLose(s, result(false), content)).toEqual([]);
  });

  it("장군이 죽지 않는 탈환전에서는 말하지 않는다", () => {
    expect(start.prologue).toBeDefined();
    const after = must(settleBattle(start, result(true), content));
    expect(after.player.generals.some((g) => g.id === "p-g1")).toBe(true);
    expect(generalsToLose(start, result(true), content)).toEqual([]);
  });

  it("한 명에 한 줄, 없으면 아무것도 그리지 않는다", () => {
    const html = (lost: { id: string; name: string; unit: string }[]) =>
      renderToStaticMarkup(createElement(LostGenerals, { lost }));
    expect(html([])).toBe("");
    expect(html([{ id: "x", name: "가", unit: "나" }])).toContain(
      t("ui.result.lost", { name: "가", unit: "나" }),
    );
  });
});
