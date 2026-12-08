import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import type { CellId } from "@engine/battle/types";
import { createRng } from "@engine/rng";
import {
  BEATS,
  chooseFormation,
  kingdomContext,
  onDeclared,
  onDetected,
  playerHabit,
  seasonTick,
  weeklyShift,
  type BattleRecord,
  type KingdomCtx,
} from "@game/kingdomAi";
import { generateKingdom } from "@game/kingdomGen";
import { createNameBook } from "@game/names";
import { newGame } from "@game/newGame";
import { TACTIC_IDS, zeroTactics } from "@game/formation";
import { endSeason } from "@game/season";
import type { FormationState, KingdomState, TacticId } from "@game/types";

/** 2단계 T16: 왕국 AI. */

const content = loadContent();
const ai = content.campaign.kingdomAi;
const FIELD = content.balance.grid.fieldSize;
const CLOCK = { year: 1, season: 0 as const, week: 0 };

function kingdom(id: string, seed?: number): KingdomState {
  const def = content.kingdoms.find((k) => k.id === id)!;
  return generateKingdom(seed === undefined ? def : { ...def, seed }, content, createNameBook());
}

function ctx(history: TacticId[] = [], routed: Record<string, number> = {}): KingdomCtx {
  return {
    clock: CLOCK,
    history: history.map((tactic) => ({ kingdomId: "bern", tactic, won: true, when: CLOCK })),
    routed,
  };
}

function expectValid(f: FormationState, k: KingdomState) {
  const ids = new Set(k.units.map((u) => u.id));
  const placed = Object.values(f.cells);
  expect(placed).toHaveLength(FIELD);
  expect(new Set(placed).size).toBe(FIELD);
  for (const id of placed) expect(ids.has(id!)).toBe(true);
  for (const c of Object.keys(f.cells)) expect(c).toMatch(/^[FMB][1-7]$/);
  expect(f.reserves.length).toBeLessThanOrEqual(content.balance.substitution.maxReserves);
  for (const id of f.reserves) expect(placed).not.toContain(id);
}

function tacticShares(k: KingdomState, c: KingdomCtx, n: number, seed: number) {
  const rng = createRng(seed);
  const count = zeroTactics();
  for (let i = 0; i < n; i += 1) count[chooseFormation(k, c, content, rng).tactic] += 1;
  return Object.fromEntries(TACTIC_IDS.map((t) => [t, count[t] / n])) as Record<TacticId, number>;
}

describe("편성 규칙 (기획서 10.2절)", () => {
  it("통계: 기사 문화(5·3·2·1·1), 대응 없음, 1,000번 뽑기 → 42/25/17/8/8% ± 4%p", () => {
    const s = tacticShares(kingdom("bern"), ctx(), 1000, 1);
    expect(Math.abs(s.bulwark - 5 / 12)).toBeLessThanOrEqual(0.04);
    expect(Math.abs(s.wedge - 3 / 12)).toBeLessThanOrEqual(0.04);
    expect(Math.abs(s.wings - 2 / 12)).toBeLessThanOrEqual(0.04);
    expect(Math.abs(s.obliqueLeft - 1 / 12)).toBeLessThanOrEqual(0.04);
    expect(Math.abs(s.obliqueRight - 1 / 12)).toBeLessThanOrEqual(0.04);
  });

  it("통계: 플레이어가 최근 3전 모두 날개면 쐐기에 +4 → 쐐기 (3+4)/16 = 44% ± 4%p", () => {
    expect(BEATS.wings).toBe("wedge");
    const s = tacticShares(kingdom("bern"), ctx(["wings", "wings", "wings"]), 1000, 2);
    expect(Math.abs(s.wedge - 7 / 16)).toBeLessThanOrEqual(0.04);
  });

  it("통계: 플레이어가 사선(좌)를 자주 쓰면 사선(우)에 +4 → (1+4)/16 = 31% ± 4%p (Q-037 답 C)", () => {
    const s = tacticShares(
      kingdom("bern"),
      ctx(["obliqueLeft", "bulwark", "obliqueLeft"]),
      1000,
      3,
    );
    expect(Math.abs(s.obliqueRight - 5 / 16)).toBeLessThanOrEqual(0.04);
    expect(Math.abs(s.obliqueLeft - 1 / 16)).toBeLessThanOrEqual(0.04);
  });

  it("상성: 방벽 > 쐐기 > 날개 > 방벽, 사선은 반대쪽 사선이 이긴다", () => {
    expect(BEATS).toEqual({
      wedge: "bulwark",
      wings: "wedge",
      bulwark: "wings",
      obliqueLeft: "obliqueRight",
      obliqueRight: "obliqueLeft",
    });
  });

  it("가장 많이 쓴 전술, 동률이면 가장 최근 것. 최근 3전만 본다", () => {
    const rec = (ts: TacticId[]): BattleRecord[] =>
      ts.map((tactic) => ({ kingdomId: "bern", tactic, won: false, when: CLOCK }));
    expect(playerHabit([])).toBeUndefined();
    expect(playerHabit(rec(["wedge", "wedge", "wings"]))).toBe("wedge");
    expect(playerHabit(rec(["bulwark", "wedge", "wings"]))).toBe("wings");
    expect(playerHabit(rec(["wings", "wings", "bulwark", "wedge", "wedge"]))).toBe("wedge");
  });

  it("편성은 항상 유효하다(시드 500개 × 왕국 3개). 변형은 같은 열 안에서만 옮긴다", () => {
    for (const id of ["edel", "bern", "kron"]) {
      const k = kingdom(id);
      for (let seed = 1; seed <= 500; seed += 1) {
        const { tactic, formation } = chooseFormation(k, ctx(), content, createRng(seed));
        expectValid(formation, k);
        // 열마다 부대 수는 전술의 열별 부대 수와 같다.
        const rowsOf = (cells: string[]) =>
          ["F", "M", "B"].map((r) => cells.filter((c) => c.startsWith(r)).length);
        const tacticCells = content.tactics[tactic].map((s) => s.cell);
        expect(rowsOf(Object.keys(formation.cells))).toEqual(rowsOf(tacticCells));
        // 1~2칸이 전술 칸에서 벗어난다(빈 칸이 없으면 0칸일 수도 있다).
        const moved = Object.keys(formation.cells).filter((c) => !tacticCells.includes(c));
        expect(moved.length).toBeLessThanOrEqual(ai.variantMoves[1]);
      }
    }
  });
});

describe("계절 처리", () => {
  it("성장: 연대가 가장 낮은 부대부터 훈련 시설 수만큼 연대 +6, 주 능력 +1", () => {
    const k = kingdom("bern");
    const next = seasonTick(k, ctx(), content, createRng(1));
    const lowest = [...k.units].sort((a, b) => a.cohesion - b.cohesion)[0]!;
    const grown = next.units.find((u) => u.id === lowest.id)!;
    expect(grown.cohesion).toBe(Math.min(100, lowest.cohesion + ai.growthCoh));
    const mains = content.troops.find((t) => t.id === lowest.troop)!.mainStats;
    for (const s of mains) {
      expect(grown.stats[s]).toBeCloseTo(
        Math.min(lowest.foundStat + 25, lowest.stats[s] + ai.growthStat),
        10,
      );
    }
    const changed = next.units.filter(
      (u, i) => JSON.stringify(u) !== JSON.stringify({ ...k.units[i]!, generalId: u.generalId }),
    );
    expect(changed).toHaveLength(ai.facilities.minor);
  });

  it("보급로가 끊긴 계절에는 성장이 반감한다", () => {
    const k = { ...kingdom("kron"), supplyCutUntil: CLOCK };
    const lowest = [...k.units].sort((a, b) => a.cohesion - b.cohesion)[0]!;
    const next = seasonTick(k, ctx(), content, createRng(1));
    expect(next.units.find((u) => u.id === lowest.id)!.cohesion).toBe(
      lowest.cohesion + ai.growthCoh / 2,
    );
  });

  it("충원: 패주한 부대는 충원 비율만큼 연대가 신병 연대 쪽으로 끌린다", () => {
    const k = kingdom("edel");
    const target = [...k.units].sort((a, b) => b.cohesion - a.cohesion)[0]!;
    const next = seasonTick(k, ctx([], { [target.id]: 0.5 }), content, createRng(1));
    const after = next.units.find((u) => u.id === target.id)!;
    expect(after.cohesion).toBeCloseTo(
      target.cohesion + (ai.recruitCohesion - target.cohesion) * 0.5,
      10,
    );
  });

  it("성장을 오래 해도 연대 100, 능력 상한(창설 + 25)을 넘지 않는다", () => {
    for (const id of ["edel", "bern", "kron"]) {
      let k = kingdom(id);
      const rng = createRng(9);
      for (let i = 0; i < 200; i += 1) k = seasonTick(k, ctx(), content, rng);
      for (const u of k.units) {
        expect(u.cohesion).toBeLessThanOrEqual(100);
        for (const v of Object.values(u.stats)) {
          expect(v).toBeLessThanOrEqual(u.foundStat + content.campaign.growth.capOverFound);
        }
      }
      expectValid(k.formation, k);
    }
  });

  it("입력 왕국을 바꾸지 않는다", () => {
    const k = kingdom("bern");
    const before = JSON.stringify(k);
    seasonTick(k, ctx(["wings"], { [k.units[0]!.id]: 1 }), content, createRng(3));
    onDetected(k, ctx(), content, createRng(3));
    onDeclared(k, ctx(), content, createRng(3));
    weeklyShift(k, content, createRng(3));
    expect(JSON.stringify(k)).toBe(before);
  });
});

describe("수시 재편성", () => {
  it("발각되면 늘 다시 짠다", () => {
    const k = kingdom("bern");
    for (let seed = 1; seed <= 50; seed += 1) {
      const next = onDetected(k, ctx(), content, createRng(seed));
      expectValid(next.formation, next);
    }
  });

  it("원정 선포에는 50%, 원정 중 매주 15%로 칸 하나", () => {
    const k = kingdom("bern");
    const rng = createRng(5);
    const n = 2000;
    let declared = 0;
    let shifted = 0;
    for (let i = 0; i < n; i += 1) {
      if (onDeclared(k, ctx(), content, rng) !== k) declared += 1;
      const s = weeklyShift(k, content, rng);
      if (s !== k) {
        shifted += 1;
        expectValid(s.formation, s);
        const before = Object.keys(k.formation.cells);
        const after = Object.keys(s.formation.cells);
        expect(after.filter((c) => !before.includes(c as CellId)).length).toBeLessThanOrEqual(1);
      }
    }
    expect(Math.abs(declared / n - ai.reformOnDeclare)).toBeLessThanOrEqual(0.04);
    expect(Math.abs(shifted / n - ai.weeklyShift)).toBeLessThanOrEqual(0.03);
  });
});

describe("계절 끝과의 연결", () => {
  it("근처 전투만 대응에 쓴다: 에델은 에델과 본거지, 던전은 길로 이어진 곳만", () => {
    const s = newGame(1, content);
    s.battleHistory = [
      { kingdomId: "ruinedWatch", tactic: "bulwark", won: true, when: CLOCK },
      { kingdomId: "edel", tactic: "wings", won: true, when: CLOCK },
      { kingdomId: "kron", tactic: "wedge", won: true, when: CLOCK },
    ];
    expect(kingdomContext(s, "edel", content).history.map((b) => b.tactic)).toEqual(["wings"]);
    expect(kingdomContext(s, "bern", content).history.map((b) => b.tactic)).toEqual(["wedge"]);
  });

  it("endSeason이 왕국을 처리하고, 같은 입력이면 같은 결과다", () => {
    const s = newGame(4, content);
    const a = endSeason(s, content);
    const b = endSeason(s, content);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    expect(JSON.stringify(a.kingdoms)).not.toBe(JSON.stringify(s.kingdoms));
    expect(a.rngState).not.toEqual(s.rngState);
    for (const k of Object.values(a.kingdoms)) expectValid(k.formation, k);
  });
});
