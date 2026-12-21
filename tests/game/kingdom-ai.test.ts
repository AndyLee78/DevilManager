import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import type { CellId } from "@engine/battle/types";
import { createRng } from "@engine/rng";
import {
  BEATS,
  betterCandidate,
  chooseFormation,
  kingdomContext,
  onDeclared,
  onDetected,
  evaluateCandidates,
  kingdomCandidates,
  seasonTick,
  weeklyShift,
  type KingdomCtx,
  type Shape,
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

/** 경기병 없는 사선(진단에서 본 실제 군대의 몰아 서기). */
const OBLIQUE: Shape = {
  F1: "shield",
  F2: "shield",
  F3: "shield",
  F4: "shield",
  M2: "priest",
  M3: "priest",
  M4: "priest",
  B1: "archer",
  B2: "archer",
  B3: "archer",
  B4: "archer",
};

function shaped(): KingdomCtx {
  return { ...ctx(["bulwark"]), shape: OBLIQUE };
}

function withEval(evalChance: number) {
  return {
    ...content,
    campaign: { ...content.campaign, kingdomAi: { ...ai, evalChance } },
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

  it("통계: 배치 모양을 모르면 최근 3전이 날개여도 문화 성향 그대로다", () => {
    const s = tacticShares(kingdom("bern"), ctx(["wings", "wings", "wings"]), 1000, 2);
    expect(Math.abs(s.bulwark - 5 / 12)).toBeLessThanOrEqual(0.04);
    expect(Math.abs(s.wedge - 3 / 12)).toBeLessThanOrEqual(0.04);
  });

  it("통계: 모양을 알아도 평가 확률이 0이면 문화 성향 그대로다", () => {
    const c = withEval(0);
    const rng = createRng(4);
    const count = zeroTactics();
    for (let i = 0; i < 1000; i += 1) {
      count[chooseFormation(kingdom("bern"), shaped(), c, rng).tactic] += 1;
    }
    expect(Math.abs(count.bulwark / 1000 - 5 / 12)).toBeLessThanOrEqual(0.04);
  });

  it("모양을 알고 평가하면 후보 8개 중 모의 전투로 가장 많이 이기는 것을 고른다(Q-037)", () => {
    const k = kingdom("bern");
    expect(kingdomCandidates(k, content)).toHaveLength(8);
    const c = withEval(1);
    for (let seed = 1; seed <= 5; seed += 1) {
      const r = createRng(seed);
      r.next();
      const scored = evaluateCandidates(k, OBLIQUE, c, r.fork(`eval:${k.id}`));
      const best = scored.reduce((p, q) => (betterCandidate(q, p) ? q : p)).candidate;
      const top = Math.max(...scored.map((x) => x.wins));
      const tied = scored.filter((x) => x.wins === top);
      expect(Math.max(...tied.map((x) => x.margin))).toBe(
        scored.find((x) => x.candidate === best)!.margin,
      );
      const chosen = chooseFormation(k, shaped(), c, createRng(seed));
      expect(chosen.tactic).toBe(best.tactic);
      expect(scored).toHaveLength(8);
    }
  });

  it("평가로 고른 편성은 부대를 옮기지 않고 그대로 선다. 문화 성향으로 뽑은 편성은 옮긴다(Q-045 답 A)", () => {
    const k = kingdom("bern");
    const plain = new Set(kingdomCandidates(k, content).map((c) => JSON.stringify(c.formation)));
    for (let seed = 1; seed <= 10; seed += 1) {
      const countered = chooseFormation(k, shaped(), withEval(1), createRng(seed)).formation;
      expect(plain.has(JSON.stringify(countered))).toBe(true);
      const byCulture = chooseFormation(k, shaped(), withEval(0), createRng(seed)).formation;
      expect(plain.has(JSON.stringify(byCulture))).toBe(false);
    }
  });

  it("승수가 같으면 여유(남은 부대 수 차)가 큰 후보를, 그것도 같으면 앞 후보를 둔다(Q-037 동점 처리 A)", () => {
    expect(betterCandidate({ wins: 3, margin: -20 }, { wins: 2, margin: 30 })).toBe(true);
    expect(betterCandidate({ wins: 0, margin: -10 }, { wins: 0, margin: -40 })).toBe(true);
    expect(betterCandidate({ wins: 0, margin: -40 }, { wins: 0, margin: -40 })).toBe(false);
    expect(betterCandidate({ wins: 0, margin: -50 }, { wins: 0, margin: -40 })).toBe(false);
  });

  it("후보마다 여유가 달라 승수 동점을 가릴 수 있다", () => {
    const k = kingdom("bern");
    const scored = evaluateCandidates(k, OBLIQUE, content, createRng(11));
    for (const x of scored) {
      expect(x.margin).toBeGreaterThanOrEqual(-FIELD * ai.evalSims);
      expect(x.margin).toBeLessThanOrEqual(FIELD * ai.evalSims);
    }
    expect(new Set(scored.map((x) => x.margin)).size).toBeGreaterThan(1);
  });

  it("평가로 고른 배치는 그 모양을 문화 성향으로 뽑은 것보다 잘 이긴다", () => {
    const k = kingdom("bern");
    const scored = evaluateCandidates(k, OBLIQUE, content, createRng(9));
    const best = Math.max(...scored.map((x) => x.wins));
    const mean = scored.reduce((a, x) => a + x.wins, 0) / scored.length;
    expect(best).toBeGreaterThan(mean);
  });

  it("왕국은 근처 전투 중 가장 최근의 배치 모양을 안다", () => {
    const s = newGame(1, content);
    const old: Shape = { F1: "shield" };
    const recent: Shape = { F2: "archer" };
    s.battleHistory = [
      { kingdomId: "bern", tactic: "bulwark", won: true, when: CLOCK, shape: old },
      { kingdomId: "bern", tactic: "wedge", won: false, when: CLOCK, shape: recent },
      { kingdomId: "bern", tactic: "wings", won: false, when: CLOCK },
    ];
    expect(kingdomContext(s, "bern", content).shape).toEqual(recent);
    s.battleHistory = [];
    expect(kingdomContext(s, "bern", content).shape).toBeUndefined();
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
