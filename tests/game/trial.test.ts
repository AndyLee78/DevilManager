import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import type { BattleResult } from "@engine/battle/types";
import { createRng } from "@engine/rng";
import { newAwakenings } from "@game/bloodline";
import { declareExpedition, defaultSortie, resolveExpeditionBattle } from "@game/expedition";
import { mapView } from "@game/forecast";
import { newGame } from "@game/newGame";
import { parseSave, serializeGame } from "@game/save";
import { trialLock, trialOutlook } from "@game/trial";
import type { GameState, RankId } from "@game/types";

/** T147: 시련 던전 「혈족의 묘」(기획서 14장). 저장은 잿불(창성) 군주이고 자식 하나가 창성을 지녔다. */

const content = loadContent();
const TOMB = "clanTomb";
const text = readFileSync("tests/fixtures/saves/v26-grown.json", "utf8");

/** 본거지에서 쉬는 판. 가문의 장군이 출전할 첫 부대를 이끈다. */
function load(rank: RankId = "greatDemon") {
  const r = parseSave(text, content);
  if (!r.ok) throw new Error(r.error);
  const s = r.state;
  s.lord.rank = rank;
  s.expeditions = [];
  s.rebellions = [];
  delete s.coalition;
  delete s.heroRaid;
  s.decisionsLeft = 2;
  const g = s.player.generals.find((x) => x.origin === "family")!;
  g.traits = ["spear"];
  const sortie = defaultSortie(s, content)!;
  for (const u of s.player.units) if (u.generalId === g.id) delete u.generalId;
  s.player.units.find((u) => u.id === sortie.units[0])!.generalId = g.id;
  return { s, g, sortie };
}

function declare(s: GameState, sortie: { units: string[]; reserves: string[] }) {
  return declareExpedition(
    s,
    { kind: "dungeon", id: TOMB },
    sortie.units,
    sortie.reserves,
    content,
  );
}

function atBattle(rank?: RankId) {
  const { s, g, sortie } = load(rank);
  const r = declare(s, sortie);
  if (!r.ok) throw new Error(r.error);
  r.state.expeditions[0]!.phase = "battle";
  r.state.expeditions[0]!.weeksLeftInPhase = 0;
  return { s: r.state, g };
}

const outcome = (won: boolean, reason: BattleResult["reason"] = "rout"): BattleResult => ({
  winner: won ? "a" : "b",
  endRound: 5,
  duels: [],
  reason,
  survivors: { a: 0, b: 0 },
  outUnits: { a: [], b: [] },
  fielded: { a: [], b: [] },
  stood: { a: [], b: [] },
  fallenGenerals: [],
  events: [],
});

function settle(s: GameState, result: BattleResult): GameState {
  const r = resolveExpeditionBattle(s, result, content);
  if (!r.ok) throw new Error(r.error);
  return r.state;
}
const node = (s: GameState) => mapView(s, content).nodes.find((n) => n.id === TOMB)!;

describe("시련 던전에 들어가기", () => {
  it("악마부터 열린다. 지도와 선포가 같은 까닭을 댄다", () => {
    for (const rank of ["ember", "fiend"] as const) {
      const { s, sortie } = load(rank);
      expect(node(s).locked).toBe("trialRankTooLow");
      expect(declare(s, sortie)).toEqual({ ok: false, error: "trialRankTooLow" });
    }
    const { s, sortie } = load("demon");
    expect(node(s).locked).toBeUndefined();
    expect(declare(s, sortie).ok).toBe(true);
  });

  it("이겼든 졌든 한 번 싸우면 해가 바뀔 때까지 닫힌다", () => {
    for (const won of [true, false]) {
      const s = settle(atBattle().s, outcome(won));
      expect(s.dungeons[TOMB]!.enteredAt).toEqual(s.clock);
      s.expeditions = [];
      const sortie = defaultSortie(s, content)!;
      s.decisionsLeft = 2;
      expect(node(s).locked).toBe("trialEntered");
      expect(declare(s, sortie)).toEqual({ ok: false, error: "trialEntered" });
      s.clock = { ...s.clock, season: 3 };
      expect(trialLock(s, TOMB, content)).toBe("trialEntered");
      s.clock = { year: s.clock.year + 1, season: 0, week: 0 };
      expect(node(s).locked).toBeUndefined();
      expect(declare(s, sortie).ok).toBe(true);
    }
  });

  it("다른 던전은 막지 않고, 들어간 때는 시련에만 남는다", () => {
    const { s } = load();
    expect(trialLock(s, "kronCanal", content)).toBeUndefined();
    const { sortie } = load();
    const r = declareExpedition(
      s,
      { kind: "dungeon", id: "kronCanal" },
      sortie.units,
      sortie.reserves,
      content,
    );
    if (!r.ok) throw new Error(r.error);
    r.state.expeditions[0]!.phase = "battle";
    expect(settle(r.state, outcome(true)).dungeons.kronCanal!.enteredAt).toBeUndefined();
  });

  it("들어간 때는 저장에 남고, 던전이 없던 저장에는 채운다", () => {
    const s = settle(atBattle().s, outcome(true));
    const back = parseSave(serializeGame(s), content);
    if (!back.ok) throw new Error(back.error);
    expect(back.state.dungeons[TOMB]).toEqual(s.dungeons[TOMB]);
    expect((JSON.parse(text) as GameState).dungeons[TOMB]).toBeUndefined();
    expect(load().s.dungeons[TOMB]).toEqual({ id: TOMB, lastRewardAt: null });
    expect(newGame(1, content).dungeons[TOMB]).toEqual({ id: TOMB, lastRewardAt: null });
  });

  it("새 던전이 다른 곳으로 가는 길을 바꾸지 않는다", () => {
    const paths = mapView(newGame(1, content), content).nodes.map((n) => [n.id, n.weeks]);
    expect(Object.fromEntries(paths)).toMatchObject({
      [TOMB]: 2,
      edel: 2,
      kron: 3,
      ruinedWatch: 1,
    });
  });
});

describe("시련을 치른 뒤", () => {
  /** 게임 rng를 바꿔 가며 n번 치른 뒤 세는 값의 평균. */
  function mean(
    n: number,
    start: GameState,
    result: BattleResult,
    count: (s: GameState) => number,
  ) {
    let sum = 0;
    for (let i = 0; i < n; i += 1) {
      start.rngState = createRng(i).getState();
      sum += count(settle(start, result));
    }
    return sum / n;
  }
  const awake = (id: string) => (s: GameState) =>
    s.player.generals.find((g) => g.id === id)?.bloodTrait === undefined ? 0 : 1;

  it("이기면 화면이 알린 확률로 후보의 피가 깨어나고 소식이 온다", () => {
    const { s, g } = atBattle();
    const o = trialOutlook(s, s.expeditions[0]!.units, content);
    expect(o).toMatchObject({ bloodOpen: true, trait: "spear", chance: 0.25, others: [] });
    expect(o.ready.map((x) => x.id)).toEqual([g.id]);
    // 표준 오차 sqrt(0.25×0.75/400) ≈ 2.2%p
    const p = mean(400, s, outcome(true), (after) => {
      const hit = awake(g.id)(after);
      const news = after.news.filter((n) => n.textKey === "news.person.bloodAwakened");
      expect(news).toHaveLength(hit);
      expect(newAwakenings(s, after)).toHaveLength(hit);
      return hit;
    });
    expect(Math.abs(p - o.chance)).toBeLessThan(0.08);
  });

  it("지거나 등급이 모자라거나 이끌지 않으면 깨어나지 않는다", () => {
    const lost = atBattle();
    expect(mean(60, lost.s, outcome(false), awake(lost.g.id))).toBe(0);
    const low = atBattle("archdemon");
    expect(trialOutlook(low.s, low.s.expeditions[0]!.units, content)).toMatchObject({
      bloodOpen: false,
      ready: [],
    });
    expect(mean(60, low.s, outcome(true), awake(low.g.id))).toBe(0);
    const idle = atBattle();
    for (const u of idle.s.player.units) if (u.generalId === idle.g.id) delete u.generalId;
    const o = trialOutlook(idle.s, idle.s.expeditions[0]!.units, content);
    expect([o.ready.length, o.others.map((x) => x.id)]).toEqual([0, [idle.g.id]]);
    expect(mean(60, idle.s, outcome(true), awake(idle.g.id))).toBe(0);
  });

  it("병사의 각성은 화면이 알린 배수만큼 잦다", () => {
    const { s } = atBattle("demon");
    for (const u of s.player.units) u.cohesion = 90;
    // 표본을 늘리려고 확률만 키운 콘텐츠로 센다. 배수는 그대로다.
    const more = structuredClone(content);
    more.campaign.awakening.chance = 0.05;
    const plain = structuredClone(more);
    plain.campaign.trial.awakeningMult = 1;
    const born = (c: typeof content) => {
      let n = 0;
      for (let i = 0; i < 150; i += 1) {
        s.rngState = createRng(i).getState();
        const r = resolveExpeditionBattle(s, outcome(true), c);
        if (!r.ok) throw new Error(r.error);
        n += r.state.player.generals.length - s.player.generals.length;
      }
      return n;
    };
    const { soldierMult } = trialOutlook(s, [], content);
    expect(soldierMult).toBe(content.campaign.trial.awakeningMult);
    expect(born(more) / born(plain)).toBeGreaterThan(soldierMult * 0.8);
    expect(born(more) / born(plain)).toBeLessThan(soldierMult * 1.25);
  });

  it("깨어난 채 태어난 아이는 장면을 한 번만 받는다", () => {
    const { s } = load();
    const next = structuredClone(s);
    const c = { ...next.children![0]!, id: "new-c1", bloodTrait: "spear" as const };
    next.children!.push(c);
    expect(newAwakenings(s, next)).toEqual([
      { id: "new-c1", name: c.name, trait: "spear", child: true },
    ]);
    const grown = structuredClone(next);
    grown.children = grown.children!.filter((x) => x.id !== c.id);
    grown.player.generals.push({
      ...grown.player.generals[0]!,
      id: c.id,
      origin: "family",
      bloodTrait: "spear",
    });
    expect(newAwakenings(next, grown)).toEqual([]);
  });
});
