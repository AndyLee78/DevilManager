import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import type { BattleResult, Side } from "@engine/battle/types";
import { createRng } from "@engine/rng";
import { advanceWeek, declareExpedition, resolveExpeditionBattle } from "@game/expedition";
import { hostageMode, takeHostage } from "@game/hostage";
import { projectReport } from "@game/intel";
import { atRank, kingdomSizeOpen } from "@game/levels";
import { newGame } from "@game/newGame";
import type { Result } from "@game/result";
import { applyDecision, endSeason } from "@game/season";
import { isAdjacent } from "@game/territory";
import type { GameState } from "@game/types";
import { rebelChance, unrestOutlook } from "@game/vassal";

/** 4단계 T40: 볼모. 기획서 15.3절. */

const content = loadContent();
const h = content.campaign.hostage;

function must(r: Result<GameState>): GameState {
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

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

/** 성년 공주가 있고 지금 선포할 수 있는 왕국. */
function setup(rank: "fiend" | "demon" = "fiend"): { s: GameState; id: string; royalId: string } {
  for (let seed = 1; seed < 300; seed += 1) {
    const g = atRank(newGame(seed, content), rank, content);
    for (const [id, k] of Object.entries(g.kingdoms)) {
      if (!isAdjacent(g, id, content) || !kingdomSizeOpen(g, id, content)) continue;
      const p = k.royals.filter((r) => r.profile !== undefined);
      if (p.length < 2) continue;
      return { s: g, id, royalId: p[0]!.id };
    }
  }
  throw new Error("no kingdom");
}

function vassalOf(s: GameState, id: string): GameState {
  const next = structuredClone(s);
  next.territories[id] = {
    kingdomId: id,
    status: "vassal",
    since: { ...s.clock },
    garrison: [],
    unrest: 40,
    tax: 0.5,
  };
  return next;
}

/** 원정해 야전을 치른다. */
function fieldBattle(s: GameState, id: string, winner: Side): GameState {
  const cells = Object.values(s.player.formation.cells) as string[];
  let cur = must(declareExpedition(s, { kind: "kingdom", id }, cells, [], content));
  while (cur.expeditions[0]!.phase !== "battle") cur = must(advanceWeek(cur, "continue", content));
  return must(resolveExpeditionBattle(cur, fake(winner), content));
}

describe("볼모 요구 (작업 지시서 T40)", () => {
  it("속국: 큰 결정 없이 요구한다. 친밀 5~20, 원한, 불만 +15, 위협도 +5, 명부에서 빠진다", () => {
    const { s, id, royalId } = setup();
    const v = vassalOf(s, id);
    expect(hostageMode(v, id, content)).toBe("vassal");
    const next = must(takeHostage(v, id, royalId, content));
    expect(next.decisionsLeft).toBe(v.decisionsLeft);
    const m = next.family[0]!;
    expect(m).toMatchObject({ id: royalId, kingdomId: id, joinedBy: "hostage", grudge: true });
    expect(m.affinity).toBeGreaterThanOrEqual(h.affinity[0]);
    expect(m.affinity).toBeLessThanOrEqual(h.affinity[1]);
    expect(next.territories[id]!.unrest).toBe(40 + h.unrest);
    expect(next.lord.threat).toBe(v.lord.threat + h.threat);
    expect(next.kingdoms[id]!.royals.map((r) => r.id)).not.toContain(royalId);
    expect(next.news.some((n) => n.textKey === "news.person.hostage")).toBe(true);
  });

  it("흉마귀 야전 승리 뒤: 받은 배상을 되돌리고 볼모를 데려온다. 한 번뿐이다", () => {
    const { s, id, royalId } = setup("fiend");
    const won = fieldBattle(s, id, "a");
    const production = content.kingdoms.find((k) => k.id === id)!.production;
    expect(won.expeditions[0]!.reparation).toBe(production);
    expect(hostageMode(won, id, content)).toBe("field");
    const next = must(takeHostage(won, id, royalId, content));
    expect(next.tribute).toBe(won.tribute - production);
    expect(next.expeditions[0]!.reparation).toBeUndefined();
    expect(next.family).toHaveLength(1);
    expect(next.lord.threat).toBe(won.lord.threat + h.threat);
    // 같은 원정에서 두 번째는 안 된다.
    const other = next.kingdoms[id]!.royals.find((r) => r.profile !== undefined)!;
    expect(takeHostage(next, id, other.id, content)).toEqual({
      ok: false,
      error: "hostageNotAllowed",
    });
    // 원정이 끝나 계절이 넘어가면 기회도 사라진다.
    let after = won;
    while (after.expeditions[0]!.phase !== "done")
      after = must(advanceWeek(after, "continue", content));
    after = endSeason(after, content);
    expect(hostageMode(after, id, content)).toBeUndefined();
  });

  it("악마: 공성 대신 배상받고 회군하면 볼모를 고를 수 있다", () => {
    const { s, id, royalId } = setup("demon");
    let cur = fieldBattle(s, id, "a");
    expect(cur.expeditions[0]!.phase).toBe("siege");
    expect(hostageMode(cur, id, content)).toBeUndefined();
    cur = must(advanceWeek(cur, "retreat", content));
    expect(hostageMode(cur, id, content)).toBe("field");
    expect(must(takeHostage(cur, id, royalId, content)).family).toHaveLength(1);
  });

  it("야전에서 지거나, 전쟁하지 않은 독립국, 성년이 아닌 왕족은 거부한다", () => {
    const { s, id, royalId } = setup("fiend");
    expect(takeHostage(s, id, royalId, content)).toEqual({ ok: false, error: "hostageNotAllowed" });
    const lost = fieldBattle(s, id, "b");
    expect(takeHostage(lost, id, royalId, content)).toEqual({
      ok: false,
      error: "hostageNotAllowed",
    });
    const v = vassalOf(s, id);
    const minor = v.kingdoms[id]!.royals.find((r) => r.profile === undefined)!;
    expect(takeHostage(v, id, minor.id, content)).toEqual({
      ok: false,
      error: "notAdultRoyal",
    });
  });

  it("구애하던 그 공주를 볼모로 잡으면 구애가 끝난다", () => {
    const { s, id, royalId } = setup();
    const v = vassalOf(s, id);
    v.intel[id] = {
      kingdomId: id,
      level: 2,
      takenAt: { ...v.clock },
      takenLevel: 2,
      detected: false,
      snapshot: projectReport(v.kingdoms[id]!, 2, content, createRng(1)),
    };
    const courting = must(applyDecision(v, { kind: "courtship", kingdomId: id, royalId }, content));
    const next = must(takeHostage(courting, id, royalId, content));
    expect(next.courtship).toBeNull();
  });
});

describe("볼모의 효과", () => {
  it("반란 확률 반감: 그 속국 출신 볼모가 있으면 전망과 판정 확률이 절반이다", () => {
    const { s, id, royalId } = setup();
    const v = vassalOf(s, id);
    v.territories[id]!.unrest = 95;
    const held = must(takeHostage(v, id, royalId, content));
    const without = unrestOutlook(held, id, content);
    expect(without.chance).toBeCloseTo(rebelChance(without.next, content) * h.rebelMult);
    const other = structuredClone(held);
    other.family = [];
    expect(unrestOutlook(other, id, content).chance).toBeCloseTo(
      rebelChance(unrestOutlook(other, id, content).next, content),
    );
    // 판정 통계는 tests/game/vassal.stats.test.ts.
  });

  it("독립국 출신 볼모: 그 왕국 정보 등급이 계절 낡음으로 2 아래로 내려가지 않는다", () => {
    const { s, id, royalId } = setup("fiend");
    let cur = must(takeHostage(fieldBattle(s, id, "a"), id, royalId, content));
    cur.intel[id] = {
      kingdomId: id,
      level: 4,
      takenAt: { ...cur.clock },
      takenLevel: 4,
      detected: false,
      snapshot: projectReport(cur.kingdoms[id]!, 4, content, createRng(1)),
    };
    const plain = structuredClone(cur);
    plain.family = [];
    for (let i = 0; i < 6; i += 1) {
      cur = endSeason(cur, content);
      cur.tribute = 1000;
    }
    let p = plain;
    for (let i = 0; i < 6; i += 1) p = endSeason(p, content);
    expect(cur.intel[id]!.level).toBe(h.intelFloor);
    expect(p.intel[id]!.level).toBe(0);
  });

  it("속국 출신 볼모에는 정보 등급 하한이 없다(속국 리포트는 그대로 낡는다)", () => {
    const { s, id, royalId } = setup();
    let cur = must(takeHostage(vassalOf(s, id), id, royalId, content));
    cur.intel[id] = {
      kingdomId: id,
      level: 3,
      takenAt: { ...cur.clock },
      takenLevel: 3,
      detected: false,
      snapshot: projectReport(cur.kingdoms[id]!, 3, content, createRng(1)),
    };
    for (let i = 0; i < 4; i += 1) {
      cur = endSeason(cur, content);
      cur.tribute = 1000;
      cur.rebellions = [];
    }
    expect(cur.intel[id]!.level).toBeLessThan(h.intelFloor);
  });
});
