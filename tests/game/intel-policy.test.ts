import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { autoRun } from "@game/autoplay";
import { advanceWeek, declareExpedition } from "@game/expedition";
import {
  bestAgainstSnapshot,
  counterTactic,
  estimateEnemy,
  mirrorFormation,
} from "@game/intelPolicy";
import { BEATS } from "@game/kingdomAi";
import { atRank, kingdomSizeOpen } from "@game/levels";
import { newGame as freshGame } from "@game/newGame";
import type { Result } from "@game/result";
import { isAdjacent } from "@game/territory";
import type { GameState, ReportL3 } from "@game/types";

/** 2단계 T24: 정보 가치 측정 방침. */

const content = loadContent();

/** 3단계 T28: 잔불은 왕국에 원정할 수 없다. 왕국 원정을 다루는 이 테스트들은 흉마귀에서 시작한다. */
function newGame(seed: number, c: typeof content) {
  return atRank(freshGame(seed, c), "fiend", c);
}
const target = content.kingdoms[0]!.id;

function must(r: Result<GameState>): GameState {
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

/** 도착해 확인 정찰까지 마친 상태. 발각되지 않은 시드를 찾는다. */
function confirmedAt(): { state: GameState; snap: ReportL3 } {
  for (let seed = 1; seed < 50; seed++) {
    let s = newGame(seed, content);
    const units = Object.values(s.player.formation.cells) as string[];
    s = must(declareExpedition(s, { kind: "kingdom", id: target }, units, [], content));
    while (s.expeditions[0]!.phase !== "battle") s = must(advanceWeek(s, "continue", content));
    s = must(advanceWeek(s, "confirmScout", content));
    const r = s.intel[target]!;
    if (!r.detected && r.snapshot.level === 3) return { state: s, snap: r.snapshot };
  }
  throw new Error("no undetected confirm scout");
}

describe("intelPolicy", () => {
  it("좌우 뒤집기는 레인 n을 8 − n으로 옮기고 두 번 하면 제자리다", () => {
    const f = { cells: { F1: "a", M4: "b", B7: "c" }, reserves: ["d"] };
    expect(mirrorFormation(f).cells).toEqual({ F7: "a", M4: "b", B1: "c" });
    expect(mirrorFormation(mirrorFormation(f))).toEqual(f);
  });

  it("자주 쓰는 전술을 이기는 전술은 등급 2 이상 사진에서만 나온다", () => {
    const { state, snap } = confirmedAt();
    expect(counterTactic(state, target)).toBe(BEATS[snap.usualTactic]);
    expect(counterTactic(newGame(1, content), target)).toBeUndefined();
  });

  it("적 어림은 사진의 칸과 병종만 쓰고 왕국의 실제 부대 id를 담지 않는다", () => {
    const { state, snap } = confirmedAt();
    const army = estimateEnemy(snap, 40);
    expect(army.units.map((u) => [u.cell, u.troop]).sort()).toEqual(
      Object.entries(snap.cells)
        .map(([cell, c]) => [cell, c!.troop])
        .sort(),
    );
    const realIds = new Set(state.kingdoms[target]!.units.map((u) => u.id));
    expect(army.units.some((u) => realIds.has(u.id))).toBe(false);
  });

  it("등급 3 배치 고르기는 실제 왕국 편성이 바뀌어도 같고, 게임 상태를 바꾸지 않는다", () => {
    const { state, snap } = confirmedAt();
    const before = JSON.stringify(state);
    const a = bestAgainstSnapshot(state, snap, content, 4);
    expect(JSON.stringify(state)).toBe(before);

    const tampered = structuredClone(state);
    const k = tampered.kingdoms[target]!;
    k.formation = { cells: {}, reserves: [] };
    k.units = [];
    const b = bestAgainstSnapshot(tampered, snap, content, 4);
    expect(b).toEqual(a);
  });
});

describe("T24 방침", () => {
  const SEASONS = 8;
  const runs = {
    blind: autoRun(newGame(5, content), SEASONS, "blind", content),
    grade2: autoRun(newGame(5, content), SEASONS, "grade2", content),
    grade3: autoRun(newGame(5, content), SEASONS, "grade3", content),
  };
  const battles = (p: keyof typeof runs) => runs[p].seasons.flatMap((s) => s.battles);

  it("세 방침 모두 계절마다 같은 순서로 왕국과 싸운다", () => {
    // 본거지와 이어지고(3단계 T32, 기획서 10.3절 인접) 규모가 열린 왕국만 돈다.
    const start = newGame(5, content);
    const ids = content.kingdoms
      .map((k) => k.id)
      .filter(
        (id) =>
          isAdjacent(start, id, content) &&
          kingdomSizeOpen({ ...start, lord: { ...start.lord, rank: "fiend" } }, id, content),
      );
    const order = battles("blind").map((b) => b.targetId);
    expect(order).toHaveLength(SEASONS);
    // 왕국 목록을 차례로 돈다.
    for (let i = 1; i < order.length; i++) {
      expect(ids.indexOf(order[i]!)).toBe((ids.indexOf(order[i - 1]!) + 1) % ids.length);
    }
    expect(battles("grade2").map((b) => b.targetId)).toEqual(order);
    expect(battles("grade3").map((b) => b.targetId)).toEqual(order);
  });

  it("블라인드는 늘 고정 배치, 등급 2는 첫 계절 뒤 자주 쓰는 전술, 등급 3은 대개 사진", () => {
    expect(battles("blind").every((b) => b.basis === "fixed")).toBe(true);
    expect(
      battles("grade2")
        .slice(1)
        .every((b) => b.basis === "usualTactic"),
    ).toBe(true);
    expect(battles("grade3").filter((b) => b.basis === "snapshot").length).toBeGreaterThan(
      SEASONS / 2,
    );
  });

  it("같은 시드면 같은 결과다", () => {
    const again = autoRun(newGame(5, content), SEASONS, "grade3", content);
    expect(JSON.stringify(again)).toBe(JSON.stringify(runs.grade3));
  });

  it("장군을 처음 계절에 배속한다", () => {
    const g = runs.blind.state.player;
    expect(g.generals.every((x) => g.units.some((u) => u.generalId === x.id))).toBe(true);
  });
});
