import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import type { BattleResult, Side } from "@engine/battle/types";
import { autoSeason } from "@game/autoplay";
import { conquestChoices } from "@game/conquest";
import { deployView } from "@game/deployView";
import { advanceWeek, declareExpedition, resolveExpeditionBattle } from "@game/expedition";
import { mapView } from "@game/forecast";
import { atRank } from "@game/levels";
import { newGame } from "@game/newGame";
import type { Result } from "@game/result";
import { parseSave, serializeGame } from "@game/save";
import { applyDecision, endSeason, setDrill } from "@game/season";
import { remnantId, territoryIncome } from "@game/territory";
import type { GameState, TerritoryState } from "@game/types";
import {
  garrisonChoices,
  garrisonGauge,
  garrisonPreview,
  kingdomGauge,
  rebelChance,
  rebelFormation,
  rebelShare,
  resolveRebellion,
  rollRemnants,
  setGarrison,
  setRebellionFormation,
  settleUnrest,
  spawnRemnant,
  unrestFactors,
  unrestOutlook,
} from "@game/vassal";

/** 3단계 T33: 속국의 주둔, 불만, 반란, 잔당. 기획서 18.1절 「주둔」, 19장, 19.1절. */

const content = loadContent();
const u = content.campaign.unrest;
const m = content.campaign.battleAftermath;
const V = "bern";

function must(r: Result<GameState>): GameState {
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

function vassal(id: string, s: GameState, extra: Partial<TerritoryState> = {}): TerritoryState {
  return {
    kingdomId: id,
    status: "vassal",
    since: { ...s.clock },
    garrison: [],
    unrest: content.campaign.conquest.vassalStartUnrest,
    tax: content.campaign.conquest.vassalTax,
    ...extra,
  };
}

/** bern을 속국으로 둔 악마 등급의 새 게임. */
function withVassal(seed = 3): GameState {
  const s = atRank(newGame(seed, content), "demon", content);
  s.territories[V] = vassal(V, s);
  return s;
}

function fake(winner: Side): BattleResult {
  return {
    winner,
    reason: "rout",
    endRound: 4,
    duels: [],
    survivors: { a: 3, b: 11 },
    outUnits: { a: [], b: [] },
    fielded: { a: [], b: [] },
    stood: { a: [], b: [] },
    fallenGenerals: [],
    events: [],
  };
}

const sum = (s: GameState, id: string) =>
  unrestFactors(s, id, content).reduce((a, f) => a + f.amount, 0);

describe("주둔 (작업 지시서 T33)", () => {
  it("속국마다 0~5개, 큰 결정을 쓰지 않고, 편성에서 빠진 칸은 남은 부대로 채운다", () => {
    const s0 = withVassal();
    const fielded = Object.values(s0.player.formation.cells) as string[];
    const pick = fielded.slice(0, 3);
    const s = must(setGarrison(s0, V, pick, content));
    expect(s.territories[V]!.garrison).toEqual(pick);
    expect(s.decisionsLeft).toBe(s0.decisionsLeft);
    const now = Object.values(s.player.formation.cells) as string[];
    for (const id of pick) expect(now).not.toContain(id);
    // 빈 칸은 남은 부대(잿불 시작은 예비대 1개)로 채운다. 모자라면 빈 칸으로 둔다.
    const spare = s0.player.formation.reserves.length;
    expect(now).toHaveLength(fielded.length - pick.length + Math.min(spare, pick.length));
    for (const id of s0.player.formation.reserves.slice(0, pick.length)) expect(now).toContain(id);

    const six = s0.player.units.slice(0, 6).map((x) => x.id);
    expect(setGarrison(s0, V, six, content)).toEqual({ ok: false, error: "garrisonFull" });
    expect(setGarrison(s0, "edel", pick, content)).toEqual({ ok: false, error: "notVassal" });
    // 해제도 된다.
    expect(must(setGarrison(s, V, [], content)).territories[V]!.garrison).toEqual([]);
  });

  it("주둔을 줄이면 원래 비어 있던 칸도 남는 부대로 다시 채운다", () => {
    // 부대 12개(출전 11 + 예비 1). 주둔 2 → 예비대가 한 칸을 메우고 한 칸은 빈다.
    const s0 = withVassal();
    const fielded = Object.values(s0.player.formation.cells) as string[];
    const layout = Object.keys(s0.player.formation.cells).sort();
    expect(fielded).toHaveLength(11);
    const [a, b] = fielded as [string, string];
    const s1 = must(setGarrison(s0, V, [a, b], content));
    expect(Object.keys(s1.player.formation.cells)).toHaveLength(10);

    // 주둔을 1로 줄이면 b가 남는다. 이번 변경으로 빠진 칸은 없지만 빈 칸을 b로 채운다.
    const s2 = must(setGarrison(s1, V, [a], content));
    const now = Object.values(s2.player.formation.cells) as string[];
    expect(now).toHaveLength(11);
    expect(now).toContain(b);
    expect(now).not.toContain(a);
    // 칸 배치는 원래 전술의 11칸 그대로다.
    expect(Object.keys(s2.player.formation.cells).sort()).toEqual(layout);

    // 주둔을 모두 풀어도 11칸은 그대로 차 있다.
    const s3 = must(setGarrison(s2, V, [], content));
    expect(Object.keys(s3.player.formation.cells).sort()).toEqual(layout);
  });

  it("주둔 부대는 원정·훈련에서 빠지고, 다른 속국에 겹쳐 둘 수 없다", () => {
    let s = withVassal();
    const id = s.player.units[0]!.id;
    s = must(setDrill(s, id, "front", content));
    s = must(setGarrison(s, V, [id], content));
    expect(s.player.units[0]!.drill).toBeNull();
    expect(setDrill(s, id, "front", content)).toEqual({ ok: false, error: "garrisoned" });
    const before = structuredClone(s.player.units[0]!);
    s.player.units[0]!.drill = "front"; // 억지로 방침을 붙여도 훈련하지 않는다.
    const after = endSeason(s, content).player.units.find((x) => x.id === id)!;
    expect(after.stats).toEqual(before.stats);
    expect(after.cohesion).toBe(before.cohesion);

    const cells = s.player.units.map((x) => x.id).slice(0, 11);
    expect(declareExpedition(s, { kind: "kingdom", id: "edel" }, cells, [], content)).toEqual({
      ok: false,
      error: "garrisoned",
    });
    s.territories.kron = vassal("kron", s);
    expect(setGarrison(s, "kron", [id], content)).toEqual({ ok: false, error: "garrisoned" });
  });
});

describe("불만 (작업 지시서 T33)", () => {
  it("요인 조합: 기본 +4, 주둔 없음 +10, 주둔이 더 강함 −8, 고연대 왕국군 +2", () => {
    const s = withVassal();
    const k = s.kingdoms[V]!;
    for (const x of k.units) x.cohesion = 50;
    expect(unrestFactors(s, V, content)).toEqual([
      { kind: "base", amount: u.base },
      { kind: "noGarrison", amount: u.noGarrison },
    ]);

    k.units[0]!.cohesion = u.veteranArmyThreshold;
    expect(sum(s, V)).toBe(u.base + u.noGarrison + u.veteranArmy);

    // 주둔이 왕조 군대보다 강하다.
    const strong = structuredClone(s);
    for (const x of strong.kingdoms[V]!.units) x.cohesion = 0;
    const ids = strong.player.units.slice(0, 5).map((x) => x.id);
    for (const x of strong.player.units.slice(0, 5)) {
      x.cohesion = 100;
      for (const st of Object.keys(x.stats) as (keyof typeof x.stats)[]) x.stats[st] = 99;
    }
    strong.territories[V]!.garrison = ids;
    expect(garrisonGauge(strong, V, content)).toBeGreaterThan(kingdomGauge(strong, V, content));
    expect(unrestFactors(strong, V, content).map((f) => f.kind)).toEqual([
      "base",
      "garrisonStronger",
    ]);
    expect(sum(strong, V)).toBe(u.base + u.garrisonStronger);

    // 주둔이 있지만 약하다: 기본만.
    const weak = structuredClone(s);
    for (const x of weak.kingdoms[V]!.units) x.cohesion = 60;
    const one = weak.player.units[0]!;
    one.cohesion = 0;
    weak.territories[V]!.garrison = [one.id];
    expect(garrisonGauge(weak, V, content)).toBeLessThanOrEqual(kingdomGauge(weak, V, content));
    expect(sum(weak, V)).toBe(u.base);
  });

  it("주둔을 고르는 동안의 미리 보기가 정한 뒤의 전망과 같다(Q-052)", () => {
    const s = withVassal();
    s.territories[V]!.unrest = 40;
    for (const x of s.kingdoms[V]!.units) x.cohesion = 50;
    const [weak, ace] = [s.player.units[0]!, s.player.units.at(-1)!];
    weak.cohesion = 0;
    ace.cohesion = 100;
    for (const st of Object.keys(ace.stats) as (keyof typeof ace.stats)[]) ace.stats[st] = 99;
    const before = structuredClone(s);

    expect(garrisonPreview(s, V, [], content).verdict).toBe("none");
    expect(garrisonPreview(s, V, [weak.id], content).verdict).toBe("weaker");
    const strong = garrisonPreview(s, V, [ace.id], content);
    expect(strong).toMatchObject({ verdict: "stronger", now: 40 });
    expect(strong.next).toBe(40 + u.base + u.garrisonStronger);
    for (const ids of [[], [weak.id], [ace.id]]) {
      const set = must(setGarrison(s, V, ids, content));
      expect(garrisonPreview(s, V, ids, content).next).toBe(unrestOutlook(set, V, content).next);
    }
    expect(s).toEqual(before);

    // 센 부대가 먼저 나오고, 다른 속국에 둔 부대는 고를 수 없다.
    const list = garrisonChoices(s, V, content);
    expect(list).toHaveLength(s.player.units.length);
    expect(list[0]).toMatchObject({ unit: { id: ace.id }, blocked: false });
    const other = structuredClone(s);
    other.territories.kron = { ...vassal("kron", other), garrison: [ace.id] };
    expect(garrisonChoices(other, V, content)[0]!.blocked).toBe(true);

    // 왕조군이 눈금의 끝이면 가장 센 부대로도 넘지 못한다.
    for (const x of s.kingdoms[V]!.units) {
      x.cohesion = 100;
      for (const st of Object.keys(x.stats) as (keyof typeof x.stats)[]) x.stats[st] = 99;
    }
    expect(garrisonPreview(s, V, [ace.id], content).verdict).toBe("capped");
  });

  it("계절 끝에 더해지고 0~100으로 잘린다", () => {
    const s = withVassal();
    for (const x of s.kingdoms[V]!.units) x.cohesion = 50;
    s.territories[V]!.unrest = 10;
    const a = structuredClone(s);
    settleUnrest(a, content);
    expect(a.territories[V]!.unrest).toBe(10 + u.base + u.noGarrison);

    const lo = structuredClone(s);
    lo.territories[V]!.unrest = 2;
    lo.territories[V]!.garrison = [lo.player.units[0]!.id];
    lo.kingdoms[V]!.units = lo.kingdoms[V]!.units.map((x) => ({ ...x, cohesion: 0 }));
    for (const x of lo.player.units) x.cohesion = 100;
    if (sum(lo, V) < 0) {
      settleUnrest(lo, content);
      expect(lo.territories[V]!.unrest).toBe(0);
    }

    const hi = structuredClone(s);
    hi.territories[V]!.unrest = 98;
    // 반란이 나도 불만은 100을 넘지 않는다.
    settleUnrest(hi, content);
    expect(hi.territories[V]?.unrest ?? 100).toBeLessThanOrEqual(100);
  });

  it("영지 화면 전망(T34): 판정 때 불만과 반란 확률이 계절 끝 판정과 같다", () => {
    const s = withVassal();
    s.territories[V]!.unrest = 80;
    const o = unrestOutlook(s, V, content);
    expect(o.now).toBe(80);
    expect(o.factors).toEqual(unrestFactors(s, V, content));
    // 판정 직전 불만: 지금 불만 + 요인 합(100에서 자름). settleUnrest의 1번과 같다.
    expect(o.next).toBe(Math.min(100, 80 + sum(s, V)));
    expect(o.chance).toBeCloseTo(rebelChance(o.next, content));
    s.territories[V]!.unrest = 99;
    expect(unrestOutlook(s, V, content).next).toBe(100);
  });

  it("반란 확률: 70 미만 0, 70 이상 (불만 − 60)%", () => {
    expect(rebelChance(69, content)).toBe(0);
    expect(rebelChance(70, content)).toBeCloseTo(0.1);
    expect(rebelChance(90, content)).toBeCloseTo(0.3);
    expect(rebelChance(100, content)).toBeCloseTo(0.4);
  });
});

/** 반란이 날 때까지 계절(시계)을 바꿔 가며 판정한다. */
function untilRebel(s0: GameState, id: string): GameState {
  for (let i = 0; i < 400; i += 1) {
    const s = structuredClone(s0);
    s.clock = { year: 1 + Math.floor(i / 4), season: (i % 4) as 0 | 1 | 2 | 3, week: 0 };
    if (settleUnrest(s, content).includes(id)) return s;
  }
  throw new Error("no rebellion");
}

describe("반란 (작업 지시서 T33)", () => {
  it("주둔 없는 속국은 전투 없이 독립한다 → 다시 점령하면 멸망만", () => {
    const s0 = withVassal();
    s0.territories[V]!.unrest = 100;
    s0.intel[V] = {
      kingdomId: V,
      level: 4,
      takenLevel: 4,
      takenAt: s0.clock,
      detected: false,
      snapshot: { level: 0, powerGauge: 5 },
    };
    const s = untilRebel(s0, V);
    expect(s.rebellions).toEqual([]);
    expect(s.territories[V]).toBeUndefined();
    expect(s.kingdoms[V]!.betrayed).toBe(true);
    expect(s.intel[V]!.level).toBe(2);
    expect(conquestChoices(s, V)).toEqual(["ruin"]);
  });

  it("주둔 없이 독립하면 다음 계절 소식으로 알린다", () => {
    let s = withVassal();
    for (let i = 0; i < 40 && s.territories[V] !== undefined; i += 1) {
      s.territories[V]!.unrest = 100;
      s = endSeason(s, content);
    }
    expect(s.territories[V]).toBeUndefined();
    const item = s.news.find((n) => n.textKey === "news.war.independence");
    expect(item).toMatchObject({ kind: "war", params: { kingdom: V }, confirmed: true });
    expect(item!.when).toEqual(s.clock);
  });

  it("주둔이 있으면 주둔 전투를 기다리고, 그동안 큰 결정·원정은 막힌다", () => {
    let s0 = withVassal();
    const ids = s0.player.units.slice(0, 3).map((x) => x.id);
    s0 = must(setGarrison(s0, V, ids, content));
    s0.territories[V]!.unrest = 100;
    const s = untilRebel(s0, V);
    expect(s.rebellions).toEqual([{ kingdomId: V, formation: null }]);
    expect(s.territories[V]).toBeDefined();
    expect(applyDecision(s, { kind: "pass" }, content)).toEqual({
      ok: false,
      error: "rebellionPending",
    });
    const cells = Object.values(s.player.formation.cells) as string[];
    expect(declareExpedition(s, { kind: "kingdom", id: "edel" }, cells, [], content).ok).toBe(
      false,
    );

    // 배치 화면: 주둔 부대만, 예비대 없음.
    const view = deployView(s, content)!;
    expect(view.targetKind).toBe("rebellion");
    expect(view.pool.map((x) => x.id).sort()).toEqual([...ids].sort());
    expect(view.fieldSize).toBe(3);
    expect(view.maxReserves).toBe(0);
    expect(Object.values(view.formation.cells)).toHaveLength(3);
    // 주둔 부대가 다 서야 한다.
    const two = Object.fromEntries(Object.entries(view.formation.cells).slice(0, 2));
    expect(setRebellionFormation(s, two)).toEqual({ ok: false, error: "sortieCount" });
  });

  it("주둔 승리: 7장 뒤처리 다음 불만 −30, 반란군 연대 −10, 위협도 그대로 (T51)", () => {
    let s0 = withVassal();
    const id = s0.player.units[0]!.id;
    s0 = must(setGarrison(s0, V, [id], content));
    s0.territories[V]!.unrest = 100;
    let s = untilRebel(s0, V);
    s = must(setRebellionFormation(s, deployView(s, content)!.formation.cells));
    const before = s.territories[V]!.unrest!;
    const mine = s.player.units.find((x) => x.id === id)!.cohesion;
    const rebels = rebelFormation(s, V, content);
    const fielded = new Set(Object.values(rebels.cells));
    const coh = s.kingdoms[V]!.units.map((x) => [x.id, x.cohesion] as const);
    // 반란군이 패주로 졌다(fake): 출전 반란군은 패주 −5, 예비대와 나머지는 그대로, 그다음 진압 −10.
    const won = must(resolveRebellion(s, fake("a"), content));
    expect(won.rebellions).toEqual([]);
    expect(won.territories[V]!.unrest).toBe(Math.max(0, before + u.suppressedUnrest));
    expect(won.kingdoms[V]!.units.map((x) => x.cohesion)).toEqual(
      coh.map(([uid, c]) => {
        const routed = fielded.has(uid) ? Math.max(0, c + m.routCoh) : c;
        return Math.max(0, routed + u.suppressedRebelCoh);
      }),
    );
    // 주둔 부대는 이긴 출전 부대의 연대를 받는다.
    expect(won.player.units.find((x) => x.id === id)!.cohesion).toBe(
      Math.min(100, mine + m.winCoh),
    );
    expect(won.lord.threat).toBe(s.lord.threat);
  });

  it("주둔 패배 → 독립(주둔 연대 −5, 본거지로) → 재점령 시 멸망만", () => {
    let s0 = withVassal();
    const id = s0.player.units[0]!.id;
    s0 = must(setGarrison(s0, V, [id], content));
    s0.territories[V]!.unrest = 100;
    let s = untilRebel(s0, V);
    s = must(setRebellionFormation(s, deployView(s, content)!.formation.cells));
    const coh = s.player.units.find((x) => x.id === id)!.cohesion;
    const lost = must(resolveRebellion(s, fake("b"), content));
    expect(lost.territories[V]).toBeUndefined();
    // 패주로 졌다: 7장 패주 −5(T51) 다음 독립의 주둔 연대 −5.
    expect(lost.player.units.find((x) => x.id === id)!.cohesion).toBe(
      Math.max(0, Math.max(0, coh + m.routCoh) + u.lostGarrisonCoh),
    );
    expect(conquestChoices(lost, V)).toEqual(["ruin"]);
    // 이제 독립국이라 다시 원정할 수 있다.
    expect(mapView(lost, content).nodes.find((n) => n.id === V)!.territory).toBeUndefined();
  });

  it("반란군은 불만에 비례한다: 70에서 편성의 30%, 100에서 60% (Q-023 (5), T51, Q-036)", () => {
    const s0 = withVassal();
    const k = s0.kingdoms[V]!;
    const fielded = Object.values(k.formation.cells).filter((x) => x !== undefined).length;
    const reserves = k.formation.reserves.length;
    const at = (unrest: number) => {
      const s = structuredClone(s0);
      s.territories[V]!.unrest = unrest;
      const f = rebelFormation(s, V, content);
      return [Object.keys(f.cells).length, f.reserves.length];
    };
    const [lo, hi] = u.rebelArmy.share;
    expect(rebelShare(60, content)).toBe(lo);
    expect(rebelShare(70, content)).toBe(lo);
    expect(rebelShare(85, content)).toBeCloseTo((lo + hi) / 2, 10);
    expect(rebelShare(100, content)).toBe(hi);
    expect(at(100)).toEqual([Math.ceil(fielded * hi), Math.ceil(reserves * hi)]);
    expect(at(70)).toEqual([Math.ceil(fielded * lo), Math.ceil(reserves * lo)]);
    // 남는 쪽은 연대가 높은 부대이고, 칸은 원래 자리다.
    const s = structuredClone(s0);
    s.territories[V]!.unrest = 70;
    const f = rebelFormation(s, V, content);
    const coh = new Map(k.units.map((x) => [x.id, x.cohesion]));
    const kept = Object.values(f.cells).map((x) => coh.get(x!)!);
    const dropped = Object.entries(k.formation.cells)
      .filter(([cell]) => !(cell in f.cells))
      .map(([, x]) => coh.get(x!)!);
    expect(Math.min(...kept)).toBeGreaterThanOrEqual(Math.max(...dropped));
    for (const [cell, x] of Object.entries(f.cells)) {
      expect((k.formation.cells as Record<string, string>)[cell]).toBe(x);
    }
    // 배치 화면에 반란군 규모가 보인다.
    let r = must(setGarrison(s, V, [s.player.units[0]!.id], content));
    r = untilRebel(
      { ...r, territories: { ...r.territories, [V]: { ...r.territories[V]!, unrest: 100 } } },
      V,
    );
    expect(deployView(r, content)!.rebels).toEqual({
      units:
        Object.keys(rebelFormation(r, V, content).cells).length +
        rebelFormation(r, V, content).reserves.length,
      unrest: r.territories[V]!.unrest,
    });
  });

  it("주둔 전투의 장군 사망도 7장대로: 그 부대 연대 −30, 장군이 명부에서 빠진다 (T51)", () => {
    let s0 = withVassal();
    const unit = s0.player.units[0]!;
    s0 = must(setGarrison(s0, V, [unit.id], content));
    const g = s0.player.generals[0]!;
    s0.player.units.find((x) => x.id === unit.id)!.generalId = g.id;
    s0.territories[V]!.unrest = 100;
    let s = untilRebel(s0, V);
    s = must(setRebellionFormation(s, deployView(s, content)!.formation.cells));
    const coh = s.player.units.find((x) => x.id === unit.id)!.cohesion;
    const result: BattleResult = {
      ...fake("a"),
      fallenGenerals: [{ side: "a", generalId: g.id, diedRoll: true }],
    };
    const won = must(resolveRebellion(s, result, content));
    expect(won.player.generals.some((x) => x.id === g.id)).toBe(false);
    const after = won.player.units.find((x) => x.id === unit.id)!;
    expect(after.generalId).toBeUndefined();
    expect(after.cohesion).toBe(
      Math.max(0, Math.min(100, coh + m.winCoh) + content.campaign.roster.generalDeathCoh),
    );
  });

  it("반란 전파: 인접 속국 불만 +5", () => {
    const s0 = withVassal();
    s0.territories.kron = vassal("kron", s0, { unrest: 100 });
    s0.territories[V]!.unrest = 0;
    for (const x of s0.kingdoms[V]!.units) x.cohesion = 50;
    const s = untilRebel(s0, "kron");
    expect(s.territories[V]!.unrest).toBe(u.base + u.noGarrison + u.spreadToNeighbors);
  });

  it("세월 넘기기는 주둔 전투를 자동 배치·자동 진행한다", () => {
    let s0 = withVassal();
    s0 = must(setGarrison(s0, V, [s0.player.units[0]!.id], content));
    s0.territories[V]!.unrest = 100;
    const s = untilRebel(s0, V);
    const next = autoSeason(s, "idle", content).state;
    expect(next.rebellions).toEqual([]);
  });

  it("세이브를 거쳐도 기다리는 반란이 남고, 그 전 세이브는 빈 목록이다", () => {
    let s0 = withVassal();
    s0 = must(setGarrison(s0, V, [s0.player.units[0]!.id], content));
    s0.territories[V]!.unrest = 100;
    const s = untilRebel(s0, V);
    expect(must(parseSave(serializeGame(s), content)).rebellions).toEqual(s.rebellions);
    const old = JSON.parse(serializeGame(newGame(1, content))) as Record<string, unknown>;
    delete old.rebellions;
    expect(must(parseSave(JSON.stringify(old), content)).rebellions).toEqual([]);
  });
});

describe("잔당 (작업 지시서 T33)", () => {
  function ruined(): GameState {
    const s = atRank(newGame(3, content), "demon", content);
    s.territories.edel = {
      kingdomId: "edel",
      status: "ruined",
      since: { ...s.clock },
      garrison: [],
    };
    return s;
  }

  it("잔당이 일어나면 지도에 던전이 생기고 영지 수입이 반이 된다", () => {
    const s = ruined();
    const full = territoryIncome(s, content)[0]![1];
    spawnRemnant(s, "edel");
    const id = remnantId("edel");
    expect(s.territories.edel!.remnantDungeonId).toBe(id);
    expect(territoryIncome(s, content)[0]![1]).toBe(full * u.remnantIncomeMult);
    const node = mapView(s, content).nodes.find((n) => n.id === id)!;
    expect(node.kind).toBe("dungeon");
    expect(node.remnantOf).toBe("edel");
  });

  it("잔당 던전을 진압하면 던전이 사라지고 수입이 돌아온다", () => {
    let s = ruined();
    const full = territoryIncome(s, content)[0]![1];
    spawnRemnant(s, "edel");
    const id = remnantId("edel");
    const cells = Object.values(s.player.formation.cells) as string[];
    s = must(declareExpedition(s, { kind: "dungeon", id }, cells, [], content));
    expect(s.expeditions[0]!.path.at(-1)).toBe("edel");
    while (s.expeditions[0]!.phase !== "battle") s = must(advanceWeek(s, "continue", content));
    const xp = s.lord.xp;
    s = must(resolveExpeditionBattle(s, fake("a"), content));
    expect(s.territories.edel!.remnantDungeonId).toBeUndefined();
    expect(s.dungeons[id]).toBeUndefined();
    expect(territoryIncome(s, content)[0]![1]).toBe(full);
    expect(s.lord.xp).toBe(xp + content.campaign.xp.remnantDungeon);
    expect(s.log.some((l) => l.kind === "reward.dungeon")).toBe(true);
  });

  it("해마다 봄 판정은 잔당이 없는 멸망 영지만, 같은 해면 같은 결과다", () => {
    const s = ruined();
    let born = 0;
    for (let y = 1; y <= 2000; y += 1) {
      // rollRemnants는 영지와 던전만 바꾼다. 12국 상태를 통째로 2000번 복사하면 느려서 그 둘만 복사한다.
      const c: GameState = {
        ...s,
        territories: structuredClone(s.territories),
        dungeons: { ...s.dungeons },
        clock: { year: y, season: 0, week: 0 },
      };
      if (rollRemnants(c, content).length > 0) born += 1;
    }
    // 0.5% × 2000 = 10 언저리. 넓게 본다(정확한 비율은 통계 테스트의 몫이 아니다).
    expect(born).toBeGreaterThan(0);
    expect(born).toBeLessThan(40);
    const once = structuredClone(s);
    spawnRemnant(once, "edel");
    expect(rollRemnants(once, content)).toEqual([]);
  });
});
