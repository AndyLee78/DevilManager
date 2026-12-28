import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import type { BattleResult, Side } from "@engine/battle/types";
import {
  advanceWeek,
  battleExpedition,
  declareExpedition,
  defaultSortie,
  resolveExpeditionBattle,
  setExpeditionFormation,
  startExpeditionBattle,
  type ExpeditionTarget,
} from "@game/expedition";
import { deployView } from "@game/deployView";
import { atRank, frontLimit } from "@game/levels";
import { newGame } from "@game/newGame";
import type { Result } from "@game/result";
import { parseSave, serializeGame, shouldAutosave } from "@game/save";
import { endSeason } from "@game/season";
import type { Expedition, GameState, RankId } from "@game/types";

/**
 * 5단계 T52: 2개 전선. 기획서 5장 표(상급 악마 동시 전쟁 2), 4.1절(원정 하나가 계절을 넘기면 결정 1회).
 * 원정은 선포 순서의 목록이고, 한 주는 모두에게 함께 흐르며, 전투는 선포 순서대로 치른다.
 */

const content = loadContent();
const m = content.campaign.battleAftermath;
const A = "edel"; // 본거지에서 2주
const B = "bern"; // 본거지에서 1주

function must(r: Result<GameState>): GameState {
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

/** 그 등급의 새 게임에 본거지 로스터를 한 벌 더 붙인다(장군 없이). 공물은 넉넉히. */
function twoArmies(rank: RankId = "archdemon", seed = 3): GameState {
  const s = atRank(newGame(seed, content), rank, content);
  s.tribute = 10_000;
  const extra = s.player.units.map((u) => {
    const c = structuredClone(u);
    c.id = `x-${u.id}`;
    c.name = `별동 ${u.name}`;
    delete c.generalId;
    c.drill = null;
    return c;
  });
  s.player.units.push(...extra);
  return s;
}

function declareWith(
  s: GameState,
  target: ExpeditionTarget,
  sortie = defaultSortie(s, content)!,
): Result<GameState> {
  return declareExpedition(s, target, sortie.units, sortie.reserves, content);
}

const kingdom = (id: string): ExpeditionTarget => ({ kind: "kingdom", id });
const exp = (s: GameState, id: string): Expedition => s.expeditions.find((e) => e.targetId === id)!;

function fake(winner: Side): BattleResult {
  return {
    winner,
    reason: "rout",
    endRound: 4,
    duels: [],
    survivors: { a: 11, b: 11 },
    outUnits: { a: [], b: [] },
    fielded: { a: [], b: [] },
    stood: { a: [], b: [] },
    fallenGenerals: [],
    events: [],
  };
}

/** A(본거지 편성)를 선포하고 한 주 뒤 B(남은 부대)를 선포한다. 둘은 같은 주에 닿는다. */
function bothMarching(): GameState {
  let s = must(declareWith(twoArmies(), kingdom(A)));
  s = must(advanceWeek(s, "continue", content));
  return must(declareWith(s, kingdom(B)));
}

/** 원정 셋이 예비대까지 데려가도 남을 만큼 부대를 가진 마왕(T105). */
function threeArmies(): GameState {
  const s = twoArmies("overlord");
  const base = s.player.units.filter((u) => !u.id.startsWith("x-"));
  for (const tag of ["y", "z"]) {
    for (const u of base) {
      const c = structuredClone(u);
      c.id = `${tag}-${u.id}`;
      c.name = `후군 ${tag} ${u.name}`;
      delete c.generalId;
      c.drill = null;
      s.player.units.push(c);
    }
  }
  return s;
}

describe("마왕의 3개 전선 (T105)", () => {
  it("원정 셋이 부대를 나눠 나가고, 넷째는 막히고, 한 주에 함께 나아간다", () => {
    let s = threeArmies();
    for (const id of [A, B, "sael"]) s = must(declareWith(s, kingdom(id)));
    expect(s.expeditions.map((e) => e.targetId)).toEqual([A, B, "sael"]);
    const out = s.expeditions.flatMap((e) => [...e.units, ...e.reserves]);
    expect(new Set(out).size).toBe(out.length);
    expect(
      declareWith(s, { kind: "dungeon", id: "saelSeaRoad" }, { units: [], reserves: [] }),
    ).toEqual({ ok: false, error: "expeditionBusy" });
    const next = must(advanceWeek(s, "continue", content));
    for (const e of next.expeditions) {
      const before = exp(s, e.targetId);
      expect([e.phase, e.weeksLeftInPhase]).not.toEqual([before.phase, before.weeksLeftInPhase]);
    }
  });
});

describe("2개 전선: 선포 (작업 지시서 T52)", () => {
  it("동시 원정은 등급의 동시 전쟁 수까지다. 악마 1, 상급 악마 2, 잔불도 던전 하나", () => {
    expect(frontLimit(newGame(1, content), content)).toBe(1);
    expect(frontLimit(atRank(newGame(1, content), "demon", content), content)).toBe(1);
    expect(frontLimit(atRank(newGame(1, content), "archdemon", content), content)).toBe(2);

    const demon = must(declareWith(twoArmies("demon"), kingdom(A)));
    expect(declareWith(demon, kingdom(B))).toEqual({ ok: false, error: "expeditionBusy" });

    const two = must(declareWith(must(declareWith(twoArmies(), kingdom(A))), kingdom(B)));
    expect(two.expeditions.map((e) => e.targetId)).toEqual([A, B]);
    expect(two.decisionsLeft).toBe(content.campaign.season.decisions - 2);
    // 셋째 전선은 없다(던전도 전선 하나를 쓴다).
    expect(
      declareWith(two, { kind: "dungeon", id: "saelSeaRoad" }, { units: [], reserves: [] }),
    ).toEqual({ ok: false, error: "expeditionBusy" });
  });

  it("같은 대상에 두 원정은 거부하고(던전도), 끝난 원정은 새 선포가 지운다", () => {
    const one = must(declareWith(twoArmies(), kingdom(A)));
    expect(declareWith(one, kingdom(A))).toEqual({ ok: false, error: "sameKingdomTwice" });
    const sea = must(declareWith(twoArmies(), { kind: "dungeon", id: "saelSeaRoad" }));
    expect(declareWith(sea, { kind: "dungeon", id: "saelSeaRoad" })).toEqual({
      ok: false,
      error: "sameKingdomTwice",
    });
    // 집결 중 회군하면 그 자리에서 끝나고, 다음 선포가 끝난 원정을 지운다.
    const back = must(advanceWeek(one, "retreat", content));
    expect(back.expeditions[0]!.phase).toBe("done");
    const again = must(declareWith(back, kingdom(B)));
    expect(again.expeditions.map((e) => e.targetId)).toEqual([B]);
  });

  it("한 부대는 한 원정에만: 나가 있는 부대를 다시 고르면 거부한다", () => {
    const s = twoArmies();
    const f = s.player.formation;
    const home = { units: Object.values(f.cells) as string[], reserves: f.reserves };
    const one = must(declareWith(s, kingdom(A), home));
    expect(declareWith(one, kingdom(B), home)).toEqual({ ok: false, error: "unitAway" });
    // 하나만 겹쳐도 거부.
    const sortie = defaultSortie(one, content)!;
    const mixed = { units: [home.units[0]!, ...sortie.units.slice(1)], reserves: [] };
    expect(declareWith(one, kingdom(B), mixed)).toEqual({ ok: false, error: "unitAway" });
  });

  it("첫 원정은 본거지 편성 그대로, 둘째는 남은 부대 중 능력 순 11개로 새 편성을 짠다", () => {
    const s = bothMarching();
    const a = exp(s, A);
    const b = exp(s, B);
    expect(a.home).toBe(true);
    expect(a.formation.cells).toEqual(s.player.formation.cells);
    expect(b.home).toBe(false);
    expect(Object.values(b.formation.cells).sort()).toEqual([...b.units].sort());
    expect(b.units.every((id) => id.startsWith("x-"))).toBe(true);
    // 둘째 원정에 나간 뒤 본거지에 남은 부대가 11개가 안 되면 더 낼 수 없다.
    expect(defaultSortie(s, content)).toBeUndefined();
  });
});

describe("2개 전선: 주 진행과 전투 (작업 지시서 T52)", () => {
  it("한 주는 두 원정에 함께 흐른다: 유지비 둘, 원정 주수 둘, 단계도 함께", () => {
    const s = bothMarching();
    const next = must(advanceWeek(s, "continue", content, B));
    expect(exp(next, A).weeksOut).toBe(exp(s, A).weeksOut + 1);
    expect(exp(next, B).weeksOut).toBe(exp(s, B).weeksOut + 1);
    const upkeep = next.log.filter(
      (e) => e.kind === "expedition.upkeep" && e.when.week === s.clock.week,
    );
    expect(upkeep).toHaveLength(2);
    for (const id of [...exp(s, A).units, ...exp(s, B).units]) {
      expect(next.awayWeeks[id]).toBe((s.awayWeeks[id] ?? 0) + 1);
    }
  });

  it("같은 주에 둘이 닿으면 선포 순서대로 치르고, 각자 뒤처리를 받는다", () => {
    let s = bothMarching();
    while (exp(s, A).phase !== "battle") s = must(advanceWeek(s, "continue", content));
    expect(exp(s, B).phase).toBe("battle");
    // 전투가 남아 있으면 어느 원정을 골라도 주가 넘어가지 않는다.
    expect(advanceWeek(s, "continue", content, B)).toEqual({ ok: false, error: "battlePending" });
    expect(battleExpedition(s)?.targetId).toBe(A);
    expect(deployView(s, content)?.targetId).toBe(A);
    const sessionA = startExpeditionBattle(s, content, { recordEvents: false });
    const sideA = sessionA.units.filter((u) => u.side === "a").map((u) => u.id);
    expect(sideA.sort()).toEqual([...exp(s, A).units].sort());

    const before = new Map(s.player.units.map((u) => [u.id, u.cohesion]));
    const coh = (st: GameState, id: string) => st.player.units.find((u) => u.id === id)!.cohesion;
    // A는 패주로 진다.
    s = must(resolveExpeditionBattle(s, fake("b"), content));
    for (const id of exp(s, A).units) {
      expect(coh(s, id)).toBe(Math.max(0, before.get(id)! + m.routCoh));
    }
    for (const id of exp(s, B).units) expect(coh(s, id)).toBe(before.get(id));
    expect(exp(s, A).phase).toBe("return");

    // 다음은 B. 이번에는 B의 부대로 전투가 열린다.
    expect(battleExpedition(s)?.targetId).toBe(B);
    expect(deployView(s, content)?.targetId).toBe(B);
    const sessionB = startExpeditionBattle(s, content, { recordEvents: false });
    const sideB = sessionB.units.filter((u) => u.side === "a").map((u) => u.id);
    expect(sideB.sort()).toEqual([...exp(s, B).units].sort());
    const mid = new Map(s.player.units.map((u) => [u.id, u.cohesion]));
    s = must(resolveExpeditionBattle(s, fake("a"), content));
    for (const id of exp(s, B).units) {
      expect(coh(s, id)).toBe(Math.min(100, mid.get(id)! + m.winCoh));
    }
    for (const id of exp(s, A).units) expect(coh(s, id)).toBe(mid.get(id));
    // 상급 악마의 야전 승리는 공성 준비다.
    expect(exp(s, B).phase).toBe("siege");
    expect(s.battleHistory.slice(-2).map((h) => [h.kingdomId, h.won])).toEqual([
      [A, false],
      [B, true],
    ]);
  });

  it("두 전투는 rng 이름이 달라 같은 주에도 따로 굴린다", () => {
    let s = bothMarching();
    while (exp(s, A).phase !== "battle") s = must(advanceWeek(s, "continue", content));
    // B만 남긴 상태와 A·B가 함께 있는 상태에서 B 전투가 다르게 굴러야 한다(첫째만 꼬리가 없다).
    const onlyB = structuredClone(s);
    onlyB.expeditions = onlyB.expeditions.filter((e) => e.targetId === B);
    const s2 = must(resolveExpeditionBattle(s, fake("b"), content));
    const run = (st: GameState) =>
      startExpeditionBattle(st, content, { recordEvents: false }).rngState;
    expect(battleExpedition(s2)?.targetId).toBe(B);
    expect(run(s2)).not.toBe(run(onlyB));
  });

  it("한 원정의 확인 정찰 주에도 다른 원정은 나아간다", () => {
    // B(1주)가 먼저 닿고 A(2주)는 아직 이동 중이다.
    let s = must(declareWith(twoArmies(), kingdom(A)));
    s = must(declareWith(s, kingdom(B)));
    while (exp(s, B).phase !== "battle") s = must(advanceWeek(s, "continue", content, A));
    expect(exp(s, A).phase).toBe("march");
    const next = must(advanceWeek(s, "confirmScout", content, B));
    expect(exp(next, B).phase).toBe("battle");
    expect(exp(next, A).phase).toBe("battle");
    expect(next.intel[B]?.takenAt).toEqual(next.clock);
  });

  it("다른 원정이 전투를 기다리면 주가 넘어가지 않는다(회군도 한 주를 쓴다)", () => {
    let s = must(declareWith(twoArmies(), kingdom(A)));
    s = must(declareWith(s, kingdom(B)));
    while (exp(s, B).phase !== "battle") s = must(advanceWeek(s, "continue", content, A));
    expect(advanceWeek(s, "continue", content, A)).toEqual({ ok: false, error: "battlePending" });
    expect(advanceWeek(s, "retreat", content, A)).toEqual({ ok: false, error: "battlePending" });
    // 전투를 기다리는 원정 자신은 회군할 수 있다(1주 길이라 그 주에 돌아온다). A도 함께 한 주 간다.
    const back = must(advanceWeek(s, "retreat", content, B));
    expect(exp(back, B).phase).toBe("done");
    expect(exp(back, A).weeksOut).toBe(exp(s, A).weeksOut + 1);
  });

  it("본거지 편성으로 나간 원정이 돌아오면 그 편성이 본거지 편성이 되고, 둘째 원정은 본거지 편성을 건드리지 않는다", () => {
    let s = bothMarching();
    while (exp(s, A).phase !== "battle") s = must(advanceWeek(s, "continue", content));
    const homeBefore = structuredClone(s.player.formation);
    // A의 배치 화면에서 두 칸을 맞바꾼다. 본거지 편성은 아직 그대로다.
    const cells = { ...exp(s, A).formation.cells };
    const [c1, c2] = Object.keys(cells) as (keyof typeof cells)[];
    [cells[c1!], cells[c2!]] = [cells[c2!], cells[c1!]];
    s = must(setExpeditionFormation(s, cells, exp(s, A).reserves, content));
    expect(s.player.formation).toEqual(homeBefore);
    s = must(resolveExpeditionBattle(s, fake("b"), content)); // A 패배 → 회군
    s = must(resolveExpeditionBattle(s, fake("b"), content)); // B 패배 → 회군
    // B(1주 길)가 먼저 돌아온다. home이 아니므로 본거지 편성은 그대로다.
    while (exp(s, B).phase !== "done") s = must(advanceWeek(s, "continue", content));
    expect(exp(s, A).phase).toBe("return");
    expect(s.player.formation).toEqual(homeBefore);
    // A가 돌아오면 A의 편성(배치 화면에서 바꾼 것)이 본거지 편성이 된다.
    while (exp(s, A).phase !== "done") s = must(advanceWeek(s, "continue", content));
    expect(s.player.formation.cells).toEqual(cells);
    expect(s.player.formation.cells).not.toEqual(homeBefore.cells);
    expect(Object.values(s.player.formation.cells).some((id) => id!.startsWith("x-"))).toBe(false);
  });

  it("계절을 넘긴 원정 둘은 다음 계절 결정을 하나씩 쓴다(기획서 4.1절)", () => {
    const s = bothMarching();
    const next = endSeason(s, content);
    expect(next.decisionsLeft).toBe(content.campaign.season.decisions - 2);
    expect(next.expeditions.every((e) => e.crossedSeason)).toBe(true);
  });

  it("원정 둘은 저장하고 불러와도 같고, 둘째 원정이 닿은 때도 자동 저장한다", () => {
    let s = must(declareWith(twoArmies(), kingdom(A)));
    s = must(declareWith(s, kingdom(B)));
    expect(must(parseSave(serializeGame(s), content))).toEqual(s);
    let prev = s;
    while (exp(s, B).phase !== "battle") {
      prev = s;
      s = must(advanceWeek(s, "continue", content, A));
    }
    expect(shouldAutosave(prev, s)).toBe(true);
  });
});
