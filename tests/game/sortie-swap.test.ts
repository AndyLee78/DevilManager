import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { swapSortie } from "@game/barracks";
import { declareExpedition } from "@game/expedition";
import { atRank } from "@game/levels";
import { buyUnit } from "@game/market";
import { newGame } from "@game/newGame";
import type { Result } from "@game/result";
import type { CellId } from "@engine/battle/types";
import type { GameState } from "@game/types";

/** 5단계 T59: 본거지 출전 칸 맞바꾸기(시장에서 산 부대를 출전에 넣는 길). */

const content = loadContent();

function must(r: Result<GameState>): GameState {
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

function cellOf(s: GameState, id: string): CellId | undefined {
  const cells = s.player.formation.cells;
  return (Object.keys(cells) as CellId[]).find((c) => cells[c] === id);
}

describe("출전 칸 맞바꾸기 (작업 지시서 T59)", () => {
  it("산 부대를 편성 밖에서 출전 칸에 넣으면 뺀 부대는 편성 밖으로, 원정은 그 편성으로 나간다", () => {
    let s = atRank(newGame(3, content), "demon", content);
    s.tribute = 100000;
    const l = s.market.listings.find((x) => x.contract === undefined)!;
    s = must(buyUnit(s, l.id, content));
    const bought = s.player.units.at(-1)!.id;
    expect(cellOf(s, bought)).toBeUndefined();
    // 산 부대는 예비대에 선다(T176). 여기서는 예비대가 차서 밖에 남은 때를 본다.
    s.player.formation.reserves = s.player.formation.reserves.filter((id) => id !== bought);
    const out = Object.values(s.player.formation.cells)[0]!;
    const cell = cellOf(s, out)!;
    const next = must(swapSortie(s, bought, out));
    expect(next.player.formation.cells[cell]).toBe(bought);
    expect(cellOf(next, out)).toBeUndefined();
    expect(next.player.formation.reserves).toEqual(s.player.formation.reserves);
    expect(next.decisionsLeft).toBe(s.decisionsLeft);
    const units = Object.values(next.player.formation.cells) as string[];
    const sent = must(
      declareExpedition(
        next,
        { kind: "kingdom", id: "edel" },
        units,
        next.player.formation.reserves,
        content,
      ),
    );
    expect(sent.expeditions[0]!.units).toContain(bought);
  });

  it("예비대 부대와 바꾸면 뺀 부대가 예비대 자리에 들어간다", () => {
    const s = newGame(3, content);
    const reserve = s.player.formation.reserves[0]!;
    expect(reserve).toBeDefined();
    const out = Object.values(s.player.formation.cells)[2]!;
    const next = must(swapSortie(s, reserve, out));
    expect(next.player.formation.reserves).toContain(out);
    expect(next.player.formation.reserves).not.toContain(reserve);
    expect(cellOf(next, reserve)).toBe(cellOf(s, out));
  });

  it("거부: 출전 칸이 아닌 부대를 빼기, 이미 선 부대를 넣기, 원정 중, 주둔 중", () => {
    const s = newGame(3, content);
    const [a, b] = Object.values(s.player.formation.cells) as string[];
    const reserve = s.player.formation.reserves[0]!;
    expect(swapSortie(s, a!, reserve)).toEqual({ ok: false, error: "notFielded" });
    expect(swapSortie(s, a!, b!)).toEqual({ ok: false, error: "alreadyFielded" });
    expect(swapSortie(s, "nope", a!)).toEqual({ ok: false, error: "unknownUnit" });
    const g = structuredClone(s);
    g.territories.bern = {
      kingdomId: "bern",
      status: "vassal",
      since: { ...g.clock },
      garrison: [reserve],
      unrest: 0,
      tax: 0.5,
    };
    expect(swapSortie(g, reserve, a!)).toEqual({ ok: false, error: "garrisoned" });
    let w = atRank(newGame(3, content), "demon", content);
    const cells = Object.values(w.player.formation.cells) as string[];
    w = must(declareExpedition(w, { kind: "kingdom", id: "edel" }, cells, [], content));
    expect(swapSortie(w, w.player.formation.reserves[0]!, cells[0]!)).toEqual({
      ok: false,
      error: "unitAway",
    });
  });
});
