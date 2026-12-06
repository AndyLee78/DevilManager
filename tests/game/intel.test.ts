import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { createRng } from "@engine/rng";
import {
  confirmScout,
  detectChance,
  expeditionDecay,
  powerGauge,
  projectReport,
} from "@game/intel";
import { weeklyShift } from "@game/kingdomAi";
import { generateKingdom } from "@game/kingdomGen";
import { createNameBook } from "@game/names";
import { newGame } from "@game/newGame";
import { applyDecision, endSeason } from "@game/season";
import type { GameState, IntelLevel, KingdomState, ReportL3 } from "@game/types";

/** 2단계 T17: 정찰과 리포트. */

const content = loadContent();
const intel = content.campaign.intel;
const LEVELS: IntelLevel[] = [0, 1, 2, 3, 4];

function randomKingdom(i: number): KingdomState {
  const def = content.kingdoms[i % content.kingdoms.length]!;
  return generateKingdom({ ...def, seed: 10_000 + i }, content, createNameBook());
}

function must(r: { ok: true; state: GameState } | { ok: false; error: string }): GameState {
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

/** JSON 안의 모든 키 이름. */
function keysDeep(v: unknown, out = new Set<string>()): Set<string> {
  if (Array.isArray(v)) v.forEach((x) => keysDeep(x, out));
  else if (v !== null && typeof v === "object") {
    for (const [k, x] of Object.entries(v)) {
      out.add(k);
      keysDeep(x, out);
    }
  }
  return out;
}

describe("리포트 투영 (데이터 명세 8.5)", () => {
  it("누출 없음: 무작위 왕국 200개 × 등급 0~4", () => {
    const forbidden: Record<IntelLevel, string[]> = {
      0: ["troopCounts", "treasury", "units", "generals", "usualTactic", "cells", "exact"],
      1: ["units", "generals", "usualTactic", "cells", "reserveCount", "exact"],
      2: ["cells", "reserveCount", "exact"],
      3: ["exact"],
      4: [],
    };
    for (let i = 0; i < 200; i += 1) {
      const k = randomKingdom(i);
      for (const level of LEVELS) {
        const view = projectReport(k, level, content, createRng(i));
        expect(view.level).toBe(level);
        const keys = keysDeep(JSON.parse(JSON.stringify(view)));
        for (const key of forbidden[level]) expect(keys.has(key), `${level}:${key}`).toBe(false);
        if (level < 4) {
          // 정확한 연대·능력, 부대 id, 8능력은 등급 4에서만.
          for (const key of ["cohesion", "ability", "stats", "foundStat", "id"]) {
            expect(keys.has(key), `${level}:${key}`).toBe(false);
          }
        }
        if (view.level === 2) {
          for (const u of view.units) expect(u.cohesionBand[1] - u.cohesionBand[0]).toBe(20);
          for (const g of view.generals) expect(g.abilityBand[1] - g.abilityBand[0]).toBe(20);
        }
        if (view.level === 3) {
          for (const u of view.units) expect(u.cohesionBand[1] - u.cohesionBand[0]).toBe(10);
          expect(Object.keys(view.cells)).toHaveLength(content.balance.grid.fieldSize);
        }
        if (view.level === 4) {
          expect(view.exact.units).toEqual(k.units);
        }
      }
    }
  });

  it("부대 목록은 병종·이름 순이고, 칸과 부대 순서를 섞어도 같은 목록이 나온다 (T21)", () => {
    const rank = new Map(content.troops.map((t, i) => [t.id, i]));
    for (let i = 0; i < 20; i += 1) {
      const k = randomKingdom(i);
      const shuffled: KingdomState = structuredClone(k);
      shuffled.units.reverse();
      const ids = Object.values(shuffled.formation.cells) as string[];
      const cells = Object.keys(shuffled.formation.cells);
      shuffled.formation.cells = Object.fromEntries(
        cells.map((c, j) => [c, ids[(j + 3) % ids.length]!]),
      );
      for (const level of [2, 3] as const) {
        const a = projectReport(k, level, content, createRng(1)) as ReportL3;
        const b = projectReport(shuffled, level, content, createRng(1)) as ReportL3;
        expect(b.units).toEqual(a.units);
        for (let j = 1; j < a.units.length; j += 1) {
          const p = a.units[j - 1]!;
          const q = a.units[j]!;
          const order = rank.get(p.troop)! - rank.get(q.troop)! || (p.name <= q.name ? -1 : 1);
          expect(order).toBeLessThan(0);
        }
      }
    }
  });

  it("구간은 실제 값을 담는다", () => {
    const k = randomKingdom(3);
    const view = projectReport(k, 3, content, createRng(1)) as ReportL3;
    const byName = new Map(k.units.map((u) => [u.name, u.cohesion]));
    view.units.forEach((u) => {
      const c = byName.get(u.name)!;
      expect(c).toBeGreaterThanOrEqual(u.cohesionBand[0]);
      expect(c).toBeLessThan(u.cohesionBand[1]);
    });
  });

  it("전력 눈금: 등급 0은 실제와 ±1 이내, 등급 1 이상은 정확하다", () => {
    let off = 0;
    for (let i = 0; i < 200; i += 1) {
      const k = randomKingdom(i);
      const real = powerGauge(k, content);
      expect(real).toBeGreaterThanOrEqual(1);
      expect(real).toBeLessThanOrEqual(10);
      const v0 = projectReport(k, 0, content, createRng(i));
      expect(Math.abs(v0.powerGauge - real)).toBeLessThanOrEqual(1);
      if (v0.powerGauge !== real) off += 1;
      for (const level of [1, 2, 3, 4] as IntelLevel[]) {
        expect(projectReport(k, level, content, createRng(i)).powerGauge).toBe(real);
      }
    }
    expect(off).toBeGreaterThan(0);
  });

  it("전력 눈금 예: 능력 70 연대 50이면 70 × 0.95 = 66.5 → 7", () => {
    const k = randomKingdom(0);
    for (const u of k.units) {
      u.cohesion = 50;
      for (const s of Object.keys(u.stats) as (keyof typeof u.stats)[]) u.stats[s] = 70;
    }
    expect(powerGauge(k, content)).toBe(7);
  });
});

describe("정찰 (기획서 11.1절)", () => {
  it("정찰대: 비용 10, 결정 1회, 도착 2~4주, 등급 0 → 2", () => {
    const s = newGame(1, content);
    const next = must(
      applyDecision(s, { kind: "scout", kingdomId: "edel", mode: "scout" }, content),
    );
    expect(next.tribute).toBe(s.tribute - intel.scout.cost);
    expect(next.decisionsLeft).toBe(s.decisionsLeft - 1);
    expect(next.pendingScouts).toHaveLength(1);
    const p = next.pendingScouts[0]!;
    expect(p.arriveWeek).toBeGreaterThanOrEqual(2);
    expect(p.arriveWeek).toBeLessThanOrEqual(4);
    expect(next.log.at(-1)).toMatchObject({ kind: "intel.scout", amount: -intel.scout.cost });
    // 계절 끝에 도착하고, 그 뒤 계절 낡음으로 2 → 1.
    const after = endSeason(next, content);
    const r = after.intel.edel!;
    expect(r.takenLevel).toBe(2);
    expect(r.snapshot.level).toBe(2);
    expect(r.level).toBe(1);
    expect(after.pendingScouts).toHaveLength(0);
  });

  it("정찰대는 최대 2, 강행은 3", () => {
    const s = newGame(2, content);
    s.intel.bern = {
      kingdomId: "bern",
      level: 1,
      takenAt: s.clock,
      takenLevel: 1,
      detected: false,
      snapshot: { level: 0, powerGauge: 5 },
    };
    const a = endSeason(
      must(applyDecision(s, { kind: "scout", kingdomId: "bern", mode: "scout" }, content)),
      content,
    );
    expect(a.intel.bern!.takenLevel).toBe(2);
    const b = endSeason(
      must(applyDecision(s, { kind: "scout", kingdomId: "bern", mode: "force" }, content)),
      content,
    );
    expect(b.intel.bern!.takenLevel).toBe(3);
  });

  it("동시 정찰은 1개. 공물이 모자라거나 없는 왕국이면 거부", () => {
    const s = must(
      applyDecision(
        newGame(1, content),
        { kind: "scout", kingdomId: "edel", mode: "scout" },
        content,
      ),
    );
    expect(applyDecision(s, { kind: "scout", kingdomId: "bern", mode: "scout" }, content)).toEqual({
      ok: false,
      error: "scoutBusy",
    });
    const poor = newGame(1, content);
    poor.tribute = 5;
    expect(
      applyDecision(poor, { kind: "scout", kingdomId: "edel", mode: "scout" }, content),
    ).toEqual({ ok: false, error: "notEnoughTribute" });
    expect(
      applyDecision(
        newGame(1, content),
        { kind: "scout", kingdomId: "nowhere", mode: "scout" },
        content,
      ),
    ).toEqual({ ok: false, error: "unknownKingdom" });
  });

  it("발각 확률 통계: 10,000회에서 정찰대 10%, 강행 25% ± 1%p", () => {
    const base = newGame(1, content);
    for (const [mode, p] of [
      ["scout", intel.scout.detect],
      ["force", intel.force.detect],
    ] as const) {
      let detected = 0;
      const n = 10_000;
      for (let i = 0; i < n; i += 1) {
        const s = { ...base, rngState: createRng(i + 1).getState(), pendingScouts: [] };
        const next = must(applyDecision(s, { kind: "scout", kingdomId: "edel", mode }, content));
        if (next.pendingScouts[0]!.detected) detected += 1;
      }
      expect(Math.abs(detected / n - p)).toBeLessThanOrEqual(0.01);
    }
  }, 60_000);

  it("발각 확률은 성벽 보정 뒤 3~60%로 자른다", () => {
    expect(detectChance({ family: [] }, 0.1, "edel", content)).toBeCloseTo(0.1, 10);
    expect(detectChance({ family: [] }, 0, "edel", content)).toBe(intel.detectMin);
    expect(detectChance({ family: [] }, 0.9, "edel", content)).toBe(intel.detectMax);
  });

  it("발각되면 표시 등급 2, detected, 그리고 왕국의 실제 편성이 스냅샷과 달라질 수 있다", () => {
    // 시드 7: 강행 정찰이 발각되고, 다시 짠 편성이 스냅샷과 다르다(아래에서 확인해 고정).
    const SEED = 7;
    const s = newGame(1, content);
    s.rngState = createRng(SEED).getState();
    const sent = must(
      applyDecision(s, { kind: "scout", kingdomId: "edel", mode: "force" }, content),
    );
    expect(sent.pendingScouts[0]!.detected).toBe(true);
    // 계절을 넘기지 않고 도착만 본다.
    const after = endSeason(sent, content);
    const r = after.intel.edel!;
    expect(r.detected).toBe(true);
    expect(r.takenLevel).toBe(3);
    expect((r.snapshot as ReportL3).cells).toBeDefined();
    // 표시 등급은 발각으로 2, 그 뒤 계절 낡음으로 1.
    expect(r.level).toBe(1);
  });

  it("발각 직후 왕국의 실제 편성이 스냅샷과 다르다 (시드 10으로 고정)", () => {
    // 시드 10: 베른 확인 정찰이 발각되고, 다시 짠 편성에서 11칸 중 10칸이 스냅샷과 다르다.
    const s = newGame(1, content);
    s.rngState = createRng(10).getState();
    const r = must(confirmScout(s, "bern", content));
    expect(r.intel.bern!.detected).toBe(true);
    expect(r.intel.bern!.level).toBe(2);
    const snap = r.intel.bern!.snapshot as ReportL3;
    const k = r.kingdoms.bern!;
    const names = new Map(k.units.map((u) => [u.id, u.name]));
    const differ = Object.entries(snap.cells).filter(
      ([c, v]) =>
        names.get(k.formation.cells[c as keyof typeof k.formation.cells]!) !== v!.unitName,
    ).length;
    expect(differ).toBe(10);
  });
});

describe("낡음 (기획서 11.3절)", () => {
  function withReport(level: IntelLevel): GameState {
    const s = newGame(1, content);
    s.intel.edel = {
      kingdomId: "edel",
      level,
      takenAt: { ...s.clock },
      takenLevel: level,
      detected: false,
      snapshot: projectReport(s.kingdoms.edel!, level, content, createRng(1)),
    };
    return s;
  }

  it("계절이 바뀌면 표시 등급 −1(최소 0). 스냅샷은 그대로", () => {
    let s = withReport(3);
    const snap = JSON.stringify(s.intel.edel!.snapshot);
    const seen: number[] = [];
    for (let i = 0; i < 4; i += 1) {
      s = endSeason(s, content);
      seen.push(s.intel.edel!.level);
    }
    expect(seen).toEqual([2, 1, 0, 0]);
    expect(JSON.stringify(s.intel.edel!.snapshot)).toBe(snap);
    expect(s.intel.edel!.takenLevel).toBe(3);
  });

  it("원정 중에는 3주마다 −1", () => {
    const s = withReport(3);
    const levels: number[] = [];
    for (let w = 1; w <= 6; w += 1) {
      expeditionDecay(s, "edel", w, content);
      levels.push(s.intel.edel!.level);
    }
    expect(levels).toEqual([3, 3, 2, 2, 2, 1]);
  });

  it("12주를 넘겨 도착하는 정찰은 다음 계절 0주에 오고 즉시 한 번 낡는다", () => {
    const s = newGame(1, content);
    s.clock.week = 10;
    const sent = must(
      applyDecision(s, { kind: "scout", kingdomId: "bern", mode: "force" }, content),
    );
    sent.pendingScouts[0]!.arriveWeek = 13;
    sent.pendingScouts[0]!.detected = false;
    const after = endSeason(sent, content);
    const r = after.intel.bern!;
    expect(r.takenAt).toEqual({ year: 1, season: 1, week: 0 });
    expect(r.takenLevel).toBe(3);
    expect(r.level).toBe(2);
    expect(after.pendingScouts).toHaveLength(0);
  });
});

describe("확인 정찰과 원정 중 변화", () => {
  it("확인 정찰: 비용 5, 등급 3 새 스냅샷, 결정을 쓰지 않는다", () => {
    const s = newGame(1, content);
    s.rngState = createRng(2).getState();
    const next = must(confirmScout(s, "bern", content));
    expect(next.tribute).toBe(s.tribute - intel.confirm.cost);
    expect(next.decisionsLeft).toBe(s.decisionsLeft);
    expect(next.intel.bern!.takenLevel).toBe(3);
    expect(next.intel.bern!.snapshot.level).toBe(3);
  });

  it("시뮬레이션: 등급 3 사진 뒤 원정 6주(주당 15% 이동) → 칸 일치율 평균 80~95%", () => {
    let total = 0;
    const runs = 500;
    for (let i = 0; i < runs; i += 1) {
      let k = randomKingdom(i);
      const snap = projectReport(k, 3, content, createRng(i)) as ReportL3;
      const rng = createRng(50_000 + i);
      for (let w = 0; w < 6; w += 1) k = weeklyShift(k, content, rng);
      const names = new Map(k.units.map((u) => [u.id, u.name]));
      const cells = Object.entries(snap.cells);
      const same = cells.filter(
        ([c, v]) =>
          names.get(k.formation.cells[c as keyof typeof k.formation.cells]!) === v!.unitName,
      ).length;
      total += same / cells.length;
    }
    const mean = total / runs;
    expect(mean).toBeGreaterThanOrEqual(0.8);
    expect(mean).toBeLessThanOrEqual(0.95);
  });
});
