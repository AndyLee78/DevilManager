import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { birthSkip } from "@game/birth";
import { setEducation } from "@game/education";
import { buildCost } from "@game/facilities";
import { familyUpkeep } from "@game/family";
import { seasonForecast } from "@game/forecast";
import { spouseCap } from "@game/marriage";
import { newGame } from "@game/newGame";
import type { Result } from "@game/result";
import { applyDecision, endSeason } from "@game/season";
import type { Child, ConstructionKind, FamilyMember, GameState } from "@game/types";

/** 4단계 T45: 저택과 가정교사, 가문 지출. 기획서 20.1절. */

const content = loadContent();
const m = content.campaign.manor;

function must(r: Result<GameState>): GameState {
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

function rich(s: GameState): GameState {
  const next = structuredClone(s);
  next.tribute = 10_000;
  next.decisionsLeft = 3;
  return next;
}

/** 짓고 계절을 넘겨 완공한다. */
function build(s: GameState, facility: ConstructionKind): GameState {
  return endSeason(must(applyDecision(rich(s), { kind: "build", facility }, content)), content);
}

let seq = 0;
function member(married: boolean): FamilyMember {
  seq += 1;
  const v = 50;
  return {
    id: `mn-r${seq}`,
    kingdomId: "edel",
    age: 22,
    profile: {
      name: `저택${seq}`,
      traits: ["fortress"],
      aura: "finance",
      stats: { hp: v, def: v, thr: v, atk: v, crit: v, mind: v, spd: v, sup: v },
      lead: v,
      neg: v,
    },
    affinity: 60,
    joinedBy: "courtship",
    joinedAt: { year: 0, season: 0, week: 0 },
    ...(married ? { marriedAt: { year: 0, season: 0, week: 0 } } : {}),
  };
}

function child(age: number, motherId = "other"): Child {
  seq += 1;
  const v = 50;
  return {
    id: `${motherId}-c${seq}`,
    motherId,
    name: `아이${seq}`,
    sex: "f",
    age,
    bornAt: { year: 0, season: 0, week: 0 },
    traits: [],
    seed: {
      stats: { hp: v, def: v, thr: v, atk: v, crit: v, mind: v, spd: v, sup: v },
      lead: v,
      neg: v,
    },
    shownRange: 20,
  };
}

const base = newGame(1, content);

describe("가문 지출 (작업 지시서 T45)", () => {
  it("배우자·후보 3, 아이 2, 가정교사 운영 6이 공물 정산 「가문」 한 줄로 나가고 예상과 같다", () => {
    const s = rich(base);
    s.family = [member(true), member(false)];
    s.children = [child(3), child(8), child(10)];
    s.player.facilities.tutors = 1;
    const expected = 2 * m.upkeep.member + 3 * m.upkeep.child + 1 * m.upkeep.tutor;
    expect(familyUpkeep(s, content)).toBe(expected);
    const line = seasonForecast(s, content).lines.find((l) => l.kind === "upkeep.family");
    expect(line?.amount).toBe(-expected);
    const next = endSeason(s, content);
    const booked = next.log.filter((e) => e.kind === "upkeep.family");
    expect(booked).toHaveLength(1);
    expect(booked[0]!.amount).toBe(-expected);
  });

  it("가문이 비어 있으면 「가문」 줄이 없다", () => {
    const next = endSeason(rich(base), content);
    expect(next.log.some((e) => e.kind === "upkeep.family")).toBe(false);
  });
});

describe("저택과 가정교사 (작업 지시서 T45)", () => {
  it("저택 확장: 비용 150 × 다음 단계, 큰 결정 1회, 한 계절 공사, 3단계가 끝", () => {
    expect(buildCost(base, "manor", content)).toBe(2 * m.expandCostPerLevel);
    const started = must(applyDecision(rich(base), { kind: "build", facility: "manor" }, content));
    expect(started.decisionsLeft).toBe(2);
    expect(started.tribute).toBe(10_000 - 2 * m.expandCostPerLevel);
    expect(started.player.facilities.manor).toBeUndefined();
    let s = endSeason(started, content);
    expect(s.player.facilities.manor).toBe(2);
    expect(buildCost(s, "manor", content)).toBe(3 * m.expandCostPerLevel);
    s = build(s, "manor");
    expect(s.player.facilities.manor).toBe(3);
    const r = applyDecision(rich(s), { kind: "build", facility: "manor" }, content);
    expect(r).toEqual({ ok: false, error: "facilityMax" });
  });

  it("가정교사 시설: 비용 80, 최대 3, 하나마다 교육 슬롯 +2", () => {
    let s = base;
    for (let i = 1; i <= m.tutorMax; i += 1) {
      expect(buildCost(s, "tutor", content)).toBe(m.tutorCost);
      s = build(s, "tutor");
      expect(s.player.facilities.tutors).toBe(i);
    }
    expect(applyDecision(rich(s), { kind: "build", facility: "tutor" }, content)).toEqual({
      ok: false,
      error: "facilityMax",
    });
    // 슬롯 2 + 2 × 3 = 8. 9번째 아이는 거부.
    const kids = Array.from({ length: 9 }, () => child(8));
    let cur = rich(s);
    cur.children = kids;
    for (const k of kids.slice(0, 8)) cur = must(setEducation(cur, k.id, "front", content));
    expect(setEducation(cur, kids[8]!.id, "front", content)).toEqual({
      ok: false,
      error: "eduSlots",
    });
  });

  it("정원 초과 거부: 배우자 정원은 저택 등급을 따른다", () => {
    const two = rich(base);
    two.family = [member(true), member(true), member(false)];
    expect(spouseCap(two, content)).toBe(2);
    expect(applyDecision(two, { kind: "marriage", memberId: two.family[2]!.id }, content)).toEqual({
      ok: false,
      error: "spouseCap",
    });
    const bigger = structuredClone(two);
    bigger.player.facilities.manor = 2;
    expect(spouseCap(bigger, content)).toBe(3);
    expect(
      applyDecision(bigger, { kind: "marriage", memberId: two.family[2]!.id }, content).ok,
    ).toBe(true);
  });

  it("정원 초과 거부: 아이 정원이 차면 출생 판정을 하지 않는다", () => {
    const s = rich(base);
    s.family = [member(true)];
    s.children = Array.from({ length: content.campaign.birth.childrenByManor[0]! }, () => child(3));
    expect(birthSkip(s, s.family[0]!, content)).toBe("capacity");
  });
});
