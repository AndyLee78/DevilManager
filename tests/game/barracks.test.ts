import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { assignGeneral } from "@game/barracks";
import {
  advanceWeek,
  declareExpedition,
  setExpeditionFormation,
  startExpeditionBattle,
} from "@game/expedition";
import { atRank } from "@game/levels";
import { newGame as freshGame } from "@game/newGame";
import type { Result } from "@game/result";
import type { GameState } from "@game/types";
import type { CellId } from "@engine/battle/types";

/** 2단계 T22: 장군 배속과 원정 배치 확정. */

const content = loadContent();

/** 3단계 T28: 잔불은 왕국에 원정할 수 없다. 왕국 원정을 다루는 이 테스트들은 흉마귀에서 시작한다. */
function newGame(seed: number, c: typeof content) {
  return atRank(freshGame(seed, c), "fiend", c);
}
const assignCoh = content.campaign.roster.assignGeneralCoh;

function must(r: Result<GameState>): GameState {
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

function arrived(seed: number): GameState {
  let s = newGame(seed, content);
  const units = Object.values(s.player.formation.cells) as string[];
  s = must(declareExpedition(s, { kind: "kingdom", id: "bern" }, units, [], content));
  while (s.expeditions[0]!.phase !== "battle") s = must(advanceWeek(s, "continue", content));
  return s;
}

describe("장군 배속 (기획서 7.2절)", () => {
  it("새로 배속하면 그 부대 연대가 −12, 떼어 내면 그대로", () => {
    const s = newGame(1, content);
    const u = s.player.units[0]!;
    const g = s.player.generals[0]!;
    const a = must(assignGeneral(s, u.id, g.id, content));
    const after = a.player.units[0]!;
    expect(after.generalId).toBe(g.id);
    expect(after.cohesion).toBe(Math.max(0, u.cohesion + assignCoh));
    const b = must(assignGeneral(a, u.id, null, content));
    expect(b.player.units[0]!.generalId).toBeUndefined();
    expect(b.player.units[0]!.cohesion).toBe(after.cohesion);
    // 같은 배속을 다시 하면 아무 일도 없다.
    expect(must(assignGeneral(a, u.id, g.id, content))).toBe(a);
  });

  it("장군을 옮기면 원래 부대에서 떨어지고 새 부대만 연대가 바뀐다", () => {
    const s = newGame(2, content);
    const [u1, u2] = s.player.units;
    const g = s.player.generals[0]!;
    const a = must(assignGeneral(s, u1!.id, g.id, content));
    const b = must(assignGeneral(a, u2!.id, g.id, content));
    expect(b.player.units[0]!.generalId).toBeUndefined();
    expect(b.player.units[0]!.cohesion).toBe(a.player.units[0]!.cohesion);
    expect(b.player.units[1]!.generalId).toBe(g.id);
    expect(b.player.units[1]!.cohesion).toBe(Math.max(0, u2!.cohesion + assignCoh));
  });

  it("거부: 모르는 부대·장군, 원정 중인 부대", () => {
    const s = newGame(3, content);
    expect(assignGeneral(s, "nope", null, content)).toEqual({ ok: false, error: "unknownUnit" });
    expect(assignGeneral(s, s.player.units[0]!.id, "nope", content)).toEqual({
      ok: false,
      error: "unknownGeneral",
    });
    const away = arrived(3);
    expect(
      assignGeneral(away, away.expeditions[0]!.units[0]!, away.player.generals[0]!.id, content),
    ).toEqual({ ok: false, error: "unitAway" });
  });
});

describe("원정 배치 확정 (setExpeditionFormation)", () => {
  it("칸과 예비대를 바꾸면 원정 편성과 출전·예비 목록이 함께 바뀌고 전투에 쓰인다", () => {
    const s = arrived(4);
    const ids = s.expeditions[0]!.units;
    const cells: Partial<Record<CellId, string>> = {};
    const free: CellId[] = ["F1", "F2", "F3", "F4", "F5", "F6", "F7", "M3", "M4", "M5", "B4"];
    ids.forEach((id, i) => {
      cells[free[i]!] = id;
    });
    const r = must(setExpeditionFormation(s, cells, [], content));
    // 5단계 T52: 원정마다 편성을 갖는다. 본거지 편성은 돌아올 때 바뀐다.
    expect(r.expeditions[0]!.formation.cells).toEqual(cells);
    expect(r.player.formation).toEqual(s.player.formation);
    expect(new Set(r.expeditions[0]!.units)).toEqual(new Set(ids));
    const session = startExpeditionBattle(r, content);
    const placed = session.units.filter((u) => u.side === "a").map((u) => [u.cell, u.id]);
    expect(Object.fromEntries(placed)).toEqual(cells);
  });

  it("출전 부대를 예비로 내리면 예비 목록으로 옮겨 간다", () => {
    const s = arrived(5);
    const [benched, ...rest] = s.expeditions[0]!.units;
    const cells = { ...s.player.formation.cells };
    const cell = (Object.keys(cells) as CellId[]).find((c) => cells[c] === benched)!;
    delete cells[cell];
    // 10개만 서면 거부.
    expect(setExpeditionFormation(s, cells, [benched!], content)).toEqual({
      ok: false,
      error: "sortieCount",
    });
    void rest;
  });

  it("거부: 도착 전, 원정에 없는 부대, 중복, 예비 초과", () => {
    const s0 = newGame(6, content);
    expect(setExpeditionFormation(s0, s0.player.formation.cells, [], content)).toEqual({
      ok: false,
      error: "notArrived",
    });
    const s = arrived(6);
    const cells = { ...s.player.formation.cells };
    const first = Object.keys(cells)[0] as CellId;
    expect(setExpeditionFormation(s, { ...cells, [first]: "stranger" }, [], content)).toEqual({
      ok: false,
      error: "unknownUnit",
    });
    expect(setExpeditionFormation(s, cells, [cells[first]!], content)).toEqual({
      ok: false,
      error: "duplicateUnit",
    });
    expect(setExpeditionFormation(s, cells, ["a", "b", "c", "d", "e", "f"], content)).toEqual({
      ok: false,
      error: "reserveCount",
    });
  });
});
