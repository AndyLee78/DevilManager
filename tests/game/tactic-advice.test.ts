import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { simulateBattle } from "@engine/battle/simulate";
import type { ArmyInput, CellId } from "@engine/battle/types";
import { createRng } from "@engine/rng";
import { deployView, type DeployView } from "@game/deployView";
import { advanceWeek, declareExpedition } from "@game/expedition";
import { projectReport } from "@game/intel";
import { atRank } from "@game/levels";
import { newGame } from "@game/newGame";
import type { Result } from "@game/result";
import { countersAt, tacticAdvice } from "@game/tacticAdvice";
import type { GameState, IntelLevel, TacticId } from "@game/types";

/** T92: 전술 조언은 연대 구간마다 잰 상성과 맞고, 모르는 적의 연대를 드러내지 않는다. */

const content = loadContent();
const BASIC = ["bulwark", "wedge", "wings"] as const;
const ID = "bern";

function army(tactic: TacticId, cohesion: number, side: string): ArmyInput {
  return {
    units: content.tactics[tactic].map((s, i) => ({
      id: `${side}${i}`,
      troop: s.troop,
      cell: s.cell as CellId,
      ability: 70,
      cohesion,
    })),
  };
}

/** 같은 힘의 예시 배치끼리, 진영을 번갈아 싸운 승률. */
function rate(ours: TacticId, theirs: TacticId, cohesion: number, n = 120): number {
  let wins = 0;
  for (let i = 0; i < n; i++) {
    const first = i % 2 === 0;
    const r = simulateBattle(
      {
        a: army(first ? ours : theirs, cohesion, "a"),
        b: army(first ? theirs : ours, cohesion, "b"),
        recordEvents: false,
      },
      content,
      createRng(i * 7 + 1),
    );
    if (r.winner === (first ? "a" : "b")) wins++;
  }
  return wins / n;
}

describe("연대 구간의 상성 표", () => {
  for (const cohesion of [10, 25, 40, 60, 80]) {
    it(`연대 ${cohesion}: 권하는 전술은 절반 넘게 이기고 기본 셋 중 가장 낫다. 없다고 한 것은 정말 없다`, () => {
      const counters = countersAt(cohesion, content);
      for (const enemy of BASIC) {
        const rates = BASIC.map((ours) => ({ ours, r: rate(ours, enemy, cohesion) }));
        const good = counters[enemy];
        if (good === undefined) {
          for (const x of rates) expect(x.r, `${x.ours} > ${enemy}`).toBeLessThan(0.62);
          continue;
        }
        const top = Math.max(...rates.map((x) => x.r));
        const mine = rates.find((x) => x.ours === good)!.r;
        expect(mine, `${good} > ${enemy}`).toBeGreaterThan(0.55);
        expect(top - mine).toBeLessThan(0.05);
      }
    });
  }

  it("사선은 어느 연대에서나 기본 셋을 이기고, 반대쪽 사선으로 맞선다", () => {
    for (const cohesion of [10, 60]) {
      for (const enemy of BASIC) {
        expect(rate("obliqueLeft", enemy, cohesion, 40)).toBeGreaterThan(0.9);
      }
    }
    for (const row of content.campaign.tacticMatchups) {
      expect(row.counters.obliqueLeft).toBe("obliqueRight");
      expect(row.counters.obliqueRight).toBe("obliqueLeft");
    }
  });

  it("구간의 경계는 minCohesion부터다", () => {
    expect(countersAt(0, content).wings).toBe("bulwark");
    expect(countersAt(19.9, content).wings).toBe("bulwark");
    expect(countersAt(20, content).wings).toBeUndefined();
    expect(countersAt(30, content).wings).toBe("wedge");
    expect(countersAt(50, content).wedge).toBe("bulwark");
  });
});

function must(r: Result<GameState>): GameState {
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

function arrived(level: IntelLevel, taken: IntelLevel = level): GameState {
  let s = atRank(newGame(1, content), "fiend", content);
  const units = Object.values(s.player.formation.cells) as string[];
  s = must(declareExpedition(s, { kind: "kingdom", id: ID }, units, [], content));
  while (s.expeditions[0]!.phase !== "battle") s = must(advanceWeek(s, "continue", content));
  s.intel[ID] = {
    kingdomId: ID,
    level,
    takenAt: { ...s.clock },
    takenLevel: taken,
    detected: false,
    snapshot: projectReport(s.kingdoms[ID]!, taken, content, createRng(1)),
  };
  return s;
}

const adviceOf = (s: GameState) => tacticAdvice(deployView(s, content)!, content);

describe("조언이 쓰는 정보", () => {
  it("등급 2 미만으로 아는 적은 전술도 연대도 없다. 낡아서 내려간 리포트도 같다", () => {
    for (const [level, taken] of [
      [0, 0],
      [1, 1],
      [1, 4],
      [0, 3],
    ] as const) {
      const a = adviceOf(arrived(level, taken));
      expect(a.theirs).toBeUndefined();
      expect(a.enemy).toBeUndefined();
      expect(a.good).toBeUndefined();
    }
  });

  it("모르는 적의 연대가 바뀌어도 조언은 같다", () => {
    const s = arrived(1);
    const before = adviceOf(s);
    for (const u of s.kingdoms[ID]!.units) u.cohesion = 95;
    expect(adviceOf(s)).toEqual(before);
  });

  it("등급 2는 자주 쓰는 전술과 연대 구간의 가운데, 등급 3은 보이는 칸을 쓴다", () => {
    const two = adviceOf(arrived(2));
    expect(two.enemy?.seen).toBe(false);
    const s = arrived(3);
    const snap = s.intel[ID]!.snapshot;
    if (snap.level !== 3) throw new Error("level");
    const three = adviceOf(s);
    expect(three.enemy?.seen).toBe(true);
    const mid = snap.units.map((u) => (u.cohesionBand[0] + u.cohesionBand[1]) / 2);
    expect(three.theirs).toBeCloseTo(mid.reduce((x, y) => x + y, 0) / mid.length);
    // 실제 연대가 바뀌어도 사진대로다.
    for (const u of s.kingdoms[ID]!.units) u.cohesion = 1;
    expect(adviceOf(s)).toEqual(three);
  });

  it("두 군대 중 높은 쪽의 연대로 상성을 고른다", () => {
    const view = deployView(arrived(2), content)!;
    const low: DeployView = { ...view, pool: view.pool.map((u) => ({ ...u, cohesion: 10 })) };
    // 상성만 본다. 우리 병종에 맞는지는 T174가 따로 본다.
    const at = (cohesion: number) =>
      tacticAdvice(
        { ...low, enemy: { kind: "fog", level: 2, usualTactic: "wings", cohesion } },
        content,
      );
    expect(at(10).counters.wings).toBe("bulwark");
    expect(at(60).counters.wings).toBe("wedge");
  });
});
