import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import type { Content } from "@content/schema";
import { createRng } from "@engine/rng";
import { courtshipTerms } from "@game/courtship";
import { declareExpedition } from "@game/expedition";
import { seasonForecast } from "@game/forecast";
import { projectReport } from "@game/intel";
import { atRank } from "@game/levels";
import { newGame } from "@game/newGame";
import type { Result } from "@game/result";
import { applyDecision, endSeason } from "@game/season";
import { isAdjacent } from "@game/territory";
import type { GameState, Royal } from "@game/types";

/** 4단계 T39: 구애. 기획서 15.3절. */

const content = loadContent();
const c = content.campaign.courtship;

function must(r: Result<GameState>): GameState {
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

/** 그 왕국을 등급 level로 본 것으로 한다. */
function withIntel(s: GameState, id: string, level: 2 | 3 | 4 = 2): GameState {
  const next = structuredClone(s);
  next.intel[id] = {
    kingdomId: id,
    level,
    takenAt: { ...s.clock },
    takenLevel: level,
    detected: false,
    snapshot: projectReport(next.kingdoms[id]!, level, content, createRng(1)),
  };
  return next;
}

/** 성년 공주가 있는 왕국이 있는 판. 인접 여부를 고를 수 있다. */
function setup(adjacent?: boolean): { s: GameState; id: string; princess: Royal } {
  for (let seed = 1; seed < 200; seed += 1) {
    const g = atRank(newGame(seed, content), "fiend", content);
    for (const [id, k] of Object.entries(g.kingdoms)) {
      if (adjacent !== undefined && isAdjacent(g, id, content) !== adjacent) continue;
      const princess = k.royals.find((r) => r.profile !== undefined);
      if (princess === undefined) continue;
      const s = withIntel(g, id);
      s.tribute = 1000;
      return { s, id, princess };
    }
  }
  throw new Error("no princess");
}

function court(s: GameState, id: string, royalId: string): GameState {
  return must(applyDecision(s, { kind: "courtship", kingdomId: id, royalId }, content));
}

function withSize(size: "minor" | "middle" | "major"): Content {
  return { ...content, kingdoms: content.kingdoms.map((k) => ({ ...k, size })) };
}

describe("구애 조건 (작업 지시서 T39)", () => {
  it("규모별 필요 계절과 예물. 속국은 필요 계절 40%(올림), 예물 50%", () => {
    const table = { minor: [4, 20], middle: [5, 35], major: [6, 50] } as const;
    const { s, id } = setup();
    for (const size of ["minor", "middle", "major"] as const) {
      const ct = withSize(size);
      const [need, gift] = table[size];
      expect(courtshipTerms(s, id, ct)).toEqual({ need, gift, vassal: false });
      const v = structuredClone(s);
      v.territories[id] = { kingdomId: id, status: "vassal", since: { ...s.clock }, garrison: [] };
      expect(courtshipTerms(v, id, ct)).toEqual({
        need: Math.ceil(need * 0.4),
        gift: gift * 0.5,
        vassal: true,
      });
    }
  });

  it("착수는 큰 결정 1회이고, 동시에 1건이다", () => {
    const { s, id, princess } = setup();
    const next = court(s, id, princess.id);
    expect(next.decisionsLeft).toBe(s.decisionsLeft - 1);
    expect(next.courtship).toMatchObject({
      kingdomId: id,
      royalId: princess.id,
      progress: 0,
      missed: 0,
    });
    expect(
      applyDecision(next, { kind: "courtship", kingdomId: id, royalId: princess.id }, content),
    ).toEqual({ ok: false, error: "courtshipBusy" });
  });

  it("정보 등급 2 미만, 성년 공주가 아닌 대상, 원정 중인 왕국은 거부한다", () => {
    const { s, id, princess } = setup(true);
    const blind = structuredClone(s);
    delete blind.intel[id];
    expect(
      applyDecision(blind, { kind: "courtship", kingdomId: id, royalId: princess.id }, content),
    ).toEqual({
      ok: false,
      error: "courtshipIntel",
    });
    const minor = s.kingdoms[id]!.royals.find((r) => r.profile === undefined)!;
    expect(
      applyDecision(s, { kind: "courtship", kingdomId: id, royalId: minor.id }, content),
    ).toEqual({
      ok: false,
      error: "notAdultRoyal",
    });
    const cells = Object.values(s.player.formation.cells) as string[];
    const war = must(declareExpedition(s, { kind: "kingdom", id }, cells, [], content));
    war.decisionsLeft = 2;
    expect(
      applyDecision(war, { kind: "courtship", kingdomId: id, royalId: princess.id }, content),
    ).toEqual({
      ok: false,
      error: "courtshipAtWar",
    });
  });
});

describe("구애 진행", () => {
  it("예물을 낼 때마다 진척 +1. 필요 계절에 닿으면 공주가 가문에 들고 명부에서 빠진다", () => {
    const { s, id, princess } = setup();
    const terms = courtshipTerms(s, id, content);
    let cur = court(s, id, princess.id);
    for (let i = 1; i < terms.need; i += 1) {
      cur = endSeason(cur, content);
      cur.tribute = 1000;
      expect(cur.courtship!.progress).toBe(i);
      expect(cur.log.some((e) => e.kind === "courtship.gift" && e.amount === -terms.gift)).toBe(
        true,
      );
    }
    cur = endSeason(cur, content);
    expect(cur.courtship).toBeNull();
    expect(cur.kingdoms[id]!.royals.map((r) => r.id)).not.toContain(princess.id);
    expect(cur.family).toHaveLength(1);
    const m = cur.family[0]!;
    expect(m).toMatchObject({ id: princess.id, kingdomId: id, joinedBy: "courtship" });
    expect(m.profile.name).toBe(princess.profile!.name);
    expect(m.affinity).toBeGreaterThanOrEqual(c.affinity[0]);
    expect(m.affinity).toBeLessThanOrEqual(c.affinity[1]);
    expect(cur.news.some((n) => n.textKey === "news.person.courtshipJoined")).toBe(true);
  });

  it("속국 대상은 독립국의 40% 계절에 끝나고 시작 친밀은 75~90이다", () => {
    for (let k = 0; k < 10; k += 1) {
      const { s, id, princess } = setup();
      s.territories[id] = { kingdomId: id, status: "vassal", since: { ...s.clock }, garrison: [] };
      s.seed = k;
      let cur = court(s, id, princess.id);
      const need = Math.ceil(c.seasons.minor * c.vassalSeasonsMult);
      for (let i = 0; i < need; i += 1) {
        expect(cur.family).toHaveLength(0);
        cur = endSeason(cur, content);
        cur.tribute = 1000;
      }
      expect(cur.family).toHaveLength(1);
      expect(cur.family[0]!.affinity).toBeGreaterThanOrEqual(c.vassalAffinity[0]);
      expect(cur.family[0]!.affinity).toBeLessThanOrEqual(c.vassalAffinity[1]);
    }
  });
});

describe("구애 중단 (작업 지시서 T39 완료 기준)", () => {
  it("예물을 2계절 연속 못 내면 끝난다. 한 번 놓쳐도 다음에 내면 이어진다", () => {
    const { s, id, princess } = setup();
    let cur = court(s, id, princess.id);
    cur.tribute = -10_000;
    cur = endSeason(cur, content);
    expect(cur.courtship).toMatchObject({ missed: 1, progress: 0 });
    cur.tribute = 1000;
    cur = endSeason(cur, content);
    expect(cur.courtship).toMatchObject({ missed: 0, progress: 1 });
    cur.tribute = -10_000;
    cur = endSeason(cur, content);
    expect(cur.courtship).toMatchObject({ missed: 1 });
    cur.tribute = -10_000;
    cur = endSeason(cur, content);
    expect(cur.courtship).toBeNull();
    expect(cur.family).toHaveLength(0);
    expect(cur.kingdoms[id]!.royals.map((r) => r.id)).toContain(princess.id);
    expect(cur.news.some((n) => n.textKey === "news.person.courtshipFailed")).toBe(true);
  });

  it("그 왕국에 원정을 선포하면 끝난다. 다른 왕국 원정은 상관없다", () => {
    const { s, id, princess } = setup(true);
    const cur = court(s, id, princess.id);
    cur.decisionsLeft = 2;
    const cells = Object.values(cur.player.formation.cells) as string[];
    const war = must(declareExpedition(cur, { kind: "kingdom", id }, cells, [], content));
    expect(war.courtship).toBeNull();
    expect(war.news.some((n) => n.textKey === "news.person.courtshipEnded")).toBe(true);
    // 변방 던전은 흉마귀부터 닫힌다.
    const dungeon = content.dungeons.find((d) => d.kind !== "frontier")!;
    const away = must(
      declareExpedition(cur, { kind: "dungeon", id: dungeon.id }, cells, [], content),
    );
    expect(away.courtship).toEqual(cur.courtship);
  });

  // 멸망 중단은 tests/game/conquest.test.ts의 「구애(T39)」.

  it.each([
    [0, true],
    [-1, false],
  ])("예상 잔액이 계절 예물까지 넣어 실제와 같다: 예물에 견줘 %i (T150)", (rest, pays) => {
    const { s, id, princess } = setup();
    const next = court(s, id, princess.id);
    const before = seasonForecast({ ...next, courtship: null }, content).endBalance;
    next.tribute += next.courtship!.gift + rest - before;
    const seen = seasonForecast(next, content);
    expect(seen.lines.some((l) => l.kind === "courtship.gift" && !l.booked)).toBe(pays);
    expect(seen.endBalance).toBeCloseTo(endSeason(next, content).tribute);
    expect(seen.total).toBeCloseTo(seen.endBalance - next.tribute);
  });
});
