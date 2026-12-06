import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { spouseCap } from "@game/marriage";
import { newGame } from "@game/newGame";
import type { Result } from "@game/result";
import { applyDecision } from "@game/season";
import type { FamilyMember, GameState } from "@game/types";

/** 4단계 T42: 혼인. 기획서 16장. */

const content = loadContent();
const mc = content.campaign.marriage;

let seq = 0;
function member(affinity: number, opts: { grudge?: boolean; age?: number } = {}): FamilyMember {
  seq += 1;
  const v = 60;
  return {
    id: `m-r${seq}`,
    kingdomId: "edel",
    age: opts.age ?? 20,
    profile: {
      name: `혼인${seq}`,
      traits: ["spear"],
      aura: "finance",
      stats: { hp: v, def: v, thr: v, atk: v, crit: v, mind: v, spd: v, sup: v },
      lead: v,
      neg: v,
    },
    affinity,
    joinedBy: opts.grudge === true ? "hostage" : "courtship",
    ...(opts.grudge === true ? { grudge: true } : {}),
    joinedAt: { year: 0, season: 0, week: 0 },
  };
}

function withFamily(...members: FamilyMember[]): GameState {
  const s = newGame(1, content);
  s.family = members;
  s.decisionsLeft = 10;
  return s;
}

function marry(s: GameState, memberId: string): Result<GameState> {
  return applyDecision(s, { kind: "marriage", memberId }, content);
}

function errorOf(r: Result<GameState>): string | undefined {
  return r.ok ? undefined : r.error;
}

describe("혼인 (작업 지시서 T42)", () => {
  it("친밀 39에서 거부, 40에서 허용. 큰 결정 1회와 소식", () => {
    const low = withFamily(member(mc.minAffinity - 1));
    expect(errorOf(marry(low, low.family[0]!.id))).toBe("marriageAffinity");

    const s = withFamily(member(mc.minAffinity));
    const r = marry(s, s.family[0]!.id);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.family[0]!.marriedAt).toEqual(s.clock);
    expect(r.state.decisionsLeft).toBe(s.decisionsLeft - 1);
    expect(r.state.news.at(-1)).toMatchObject({
      textKey: "news.person.marriage",
      when: s.clock,
      params: { kingdom: "edel", name: s.family[0]!.profile.name },
    });
  });

  it("원한이 있어도 친밀 40 이상이면 혼인한다", () => {
    const s = withFamily(member(mc.minAffinity, { grudge: true }));
    expect(marry(s, s.family[0]!.id).ok).toBe(true);
  });

  it("배우자 정원(저택 1단계 2명)을 넘으면 거부", () => {
    expect(spouseCap(withFamily(), content)).toBe(mc.spousesByManor[0]);
    const s = withFamily(member(50), member(50), member(50));
    let cur = s;
    for (const m of s.family.slice(0, mc.spousesByManor[0])) {
      const r = marry(cur, m.id);
      if (!r.ok) throw new Error(r.error);
      cur = r.state;
    }
    expect(errorOf(marry(cur, s.family[2]!.id))).toBe("spouseCap");
  });

  it("이미 혼인한 사람, 성년 전, 가문에 없는 사람은 거부", () => {
    const s = withFamily(member(50), member(50, { age: content.campaign.royals.adultAge - 1 }));
    const r = marry(s, s.family[0]!.id);
    if (!r.ok) throw new Error(r.error);
    expect(errorOf(marry(r.state, s.family[0]!.id))).toBe("alreadyMarried");
    expect(errorOf(marry(s, s.family[1]!.id))).toBe("notAdult");
    expect(errorOf(marry(s, "nobody"))).toBe("unknownFamilyMember");
  });

  it("결정이 남지 않으면 혼인할 수 없다", () => {
    const s = withFamily(member(50));
    s.decisionsLeft = 0;
    expect(errorOf(marry(s, s.family[0]!.id))).toBe("noDecisionsLeft");
  });
});
