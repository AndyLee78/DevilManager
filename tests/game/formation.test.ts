import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import type { CellId } from "@engine/battle/types";
import { assignFormation, fillOrder, TACTIC_IDS } from "@game/formation";
import type { UnitState } from "@game/types";
import { newGame } from "@game/newGame";

/** T79(Q-039): 좋은 부대가 한쪽 레인에 몰리지 않게 칸을 채운다. */

const content = loadContent();
const cellsOf = (t: (typeof TACTIC_IDS)[number]) => content.tactics[t].map((s) => s.cell as CellId);

describe("칸을 채우는 차례 (기획서 10.2절)", () => {
  it("전열부터, 열마다 가운데에서 바깥으로 가고, 좌우 짝은 번갈아 먼저 채운다", () => {
    expect(fillOrder(cellsOf("bulwark"))).toEqual("F3 F5 F6 F2 M4 M3 M5 M6 M2 B3 B5".split(" "));
    expect(fillOrder(cellsOf("wings"))).toEqual("F4 F2 F6 F7 F1 M4 M3 M5 B4 B6 B2".split(" "));
  });

  it("칸 목록의 순서와 관계없고, 입력을 바꾸지 않는다", () => {
    for (const t of TACTIC_IDS) {
      const cells = cellsOf(t);
      const before = [...cells];
      const want = fillOrder(cells);
      expect([...want].sort()).toEqual([...cells].sort());
      expect(fillOrder([...cells].reverse())).toEqual(want);
      expect(cells).toEqual(before);
    }
  });
});

describe("부대 배정", () => {
  it("연대가 높은 부대가 왼쪽 레인에 몰리지 않는다", () => {
    const base = newGame(1, content).player.units[0]!;
    const troops = content.tactics.bulwark.map((s) => s.troop);
    const units: UnitState[] = troops.map((troop, i) => ({
      ...structuredClone(base),
      id: `u${i}`,
      troop,
      aptitudeBonus: {},
      cohesion: 90 - i,
    }));
    for (const u of units) delete u.generalId;
    const f = assignFormation(units, "bulwark", content);
    const cohesion = (c: CellId) => units.find((u) => u.id === f.cells[c])!.cohesion;
    // 방패 넷의 연대는 90, 89, 88, 87이다. 왼쪽부터 채우면 왼쪽이 4 높다.
    expect(cohesion("F2") + cohesion("F3")).toBe(cohesion("F5") + cohesion("F6"));
    expect(cohesion("F3")).toBeGreaterThan(cohesion("F2"));
  });

  it("부대가 모자라면 전술 순서의 뒤쪽 칸을 비운다", () => {
    const units = newGame(1, content).player.units.slice(0, 7);
    const f = assignFormation(units, "bulwark", content, { allowShort: true });
    expect(Object.keys(f.cells).sort()).toEqual(cellsOf("bulwark").slice(0, 7).sort());
  });
});
