import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { migrateV9toV10 } from "@game/migrations/v9to10";
import { newGame } from "@game/newGame";
import type { Result } from "@game/result";
import { parseSave, serializeGame } from "@game/save";
import { endSeason } from "@game/season";
import {
  appointStaff,
  delegationMult,
  setDelegate,
  staffEfficiency,
  staffReport,
} from "@game/staff";
import type { FamilyMember, GameState, GeneralState } from "@game/types";
import { unrestFactors } from "@game/vassal";

/** 5단계 T57: 참모와 위임. 기획서 4.2절. 데이터 명세 11.8절. */

const content = loadContent();
const s0 = content.campaign.staff;

function must(r: Result<GameState>): GameState {
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

/** 통솔·교섭을 정한 은퇴 장군 하나를 명부에 더한다. */
function withRetired(s: GameState, lead: number, neg: number, id = "p-gr"): GameState {
  const g: GeneralState = {
    ...structuredClone(s.player.generals[0]!),
    id,
    lead,
    neg,
    retired: true,
  };
  s.player.generals.push(g);
  for (const u of s.player.units) if (u.generalId === id) delete u.generalId;
  return s;
}

describe("참모 자리 (작업 지시서 T57)", () => {
  it("은퇴 장군만 앉힌다. 한 사람은 한 자리, 비울 수 있다", () => {
    const s = withRetired(newGame(3, content), 70, 50);
    const active = s.player.generals.find((g) => !g.retired)!;
    expect(appointStaff(s, "drill", active.id)).toEqual({ ok: false, error: "staffNotRetired" });
    expect(appointStaff(s, "drill", "nobody")).toEqual({ ok: false, error: "unknownGeneral" });
    const a = must(appointStaff(s, "drill", "p-gr"));
    expect(a.staff.seats.drill).toBe("p-gr");
    expect(a.decisionsLeft).toBe(s.decisionsLeft);
    expect(appointStaff(a, "spy", "p-gr")).toEqual({ ok: false, error: "staffSeated" });
    // 같은 자리에 다시 앉히는 것은 된다.
    expect(appointStaff(a, "drill", "p-gr").ok).toBe(true);
    expect(must(appointStaff(a, "drill", null)).staff.seats.drill).toBeUndefined();
  });

  it("효율: 빈 자리 70%, 참모가 있으면 1 + (능력 − 60) × 0.5%. 교관·총독은 통솔, 집사·첩보관은 교섭", () => {
    let s = withRetired(newGame(3, content), 80, 50);
    expect(s0.emptyEfficiency).toBe(0.7);
    for (const role of ["drill", "steward", "spy", "governor"] as const) {
      expect(staffEfficiency(s, role, content)).toBe(0.7);
    }
    s = must(appointStaff(s, "drill", "p-gr"));
    expect(staffEfficiency(s, "drill", content)).toBeCloseTo(1.1);
    s = must(appointStaff(must(appointStaff(s, "drill", null)), "steward", "p-gr"));
    expect(staffEfficiency(s, "steward", content)).toBeCloseTo(0.95);
    // 위임을 끄면 효율은 쓰지 않는다.
    expect(delegationMult(s, "steward", content)).toBe(1);
    expect(delegationMult(must(setDelegate(s, "steward", true)), "steward", content)).toBeCloseTo(
      0.95,
    );
  });
});

describe("위임 (작업 지시서 T57)", () => {
  /** 출전 칸의 한 부대에 직접 열 훈련을 준 새 게임. */
  function drilled(): { s: GameState; id: string } {
    const s = newGame(3, content);
    s.player.facilities.training = 1;
    for (const u of s.player.units) u.drill = null;
    const u = s.player.units[0]!;
    u.drill = "front";
    u.cohesion = 20;
    return { s, id: u.id };
  }
  const coh = (s: GameState, id: string) => s.player.units.find((u) => u.id === id)!.cohesion;

  it("위임을 끄면 직접 고른 방침이 그대로 쓰이고 결과도 같다(참모가 앉아 있어도)", () => {
    const { s, id } = drilled();
    const seated = must(appointStaff(withRetired(structuredClone(s), 90, 90), "drill", "p-gr"));
    const a = endSeason(s, content);
    const b = endSeason(seated, content);
    expect(coh(b, id)).toBe(coh(a, id));
    expect(b.player.units.map((u) => u.drill)).toEqual(a.player.units.map((u) => u.drill));
    expect(b.player.units.find((u) => u.id === id)!.drill).toBe("front");
  });

  it("교관 위임: 빈 자리면 훈련 상승량 70%, 통솔 80이면 110%. 다음 계절 방침은 교관이 고른다", () => {
    const { s, id } = drilled();
    const gain = coh(endSeason(s, content), id) - 20;
    expect(gain).toBeGreaterThan(0);
    const empty = must(setDelegate(s, "drill", true));
    const e = endSeason(empty, content);
    expect(coh(e, id) - 20).toBeCloseTo(gain * 0.7);
    const seated = must(appointStaff(withRetired(structuredClone(empty), 80, 50), "drill", "p-gr"));
    expect(coh(endSeason(seated, content), id) - 20).toBeCloseTo(gain * 1.1);
    // 계절 첫머리에 훈련 한도만큼 방침이 다시 정해진다.
    const limit = e.player.facilities.training * content.campaign.growth.unitsPerFacility;
    expect(e.player.units.filter((u) => u.drill !== null)).toHaveLength(limit);
  });

  it("집사 위임: 선물 친밀 상승량에 효율을 곱하고, 아이 교육과 선물·행사를 정한다", () => {
    const s = newGame(3, content);
    const royal = Object.values(s.kingdoms)
      .flatMap((k) => k.royals)
      .find((r) => r.profile)!;
    const member: FamilyMember = {
      id: royal.id,
      kingdomId: "edel",
      age: 20,
      profile: royal.profile!,
      affinity: 50,
      joinedBy: "courtship",
      policy: { gift: true, event: false },
      joinedAt: { ...s.clock },
    };
    s.family = [member];
    s.tribute = 1000;
    const plain = endSeason(s, content).family[0]!.affinity - 50;
    expect(plain).toBe(content.campaign.family.gift.gain);
    const on = must(setDelegate(s, "steward", true));
    const after = endSeason(on, content);
    expect(after.family[0]!.affinity - 50).toBeCloseTo(plain * 0.7);
    expect(after.family[0]!.policy).toEqual({ gift: true, event: true });
  });

  it("첩보관 위임: 낡은 리포트 하나에 정찰대를 보낸다(큰 결정을 쓰지 않는다)", () => {
    const s = newGame(3, content);
    s.intel.bern = {
      kingdomId: "bern",
      level: 1,
      takenAt: { ...s.clock },
      takenLevel: 3,
      detected: false,
      snapshot: { level: 0, powerGauge: 5 },
    };
    const off = endSeason(s, content);
    expect(off.pendingScouts).toEqual([]);
    const on = endSeason(must(setDelegate(s, "spy", true)), content);
    expect(on.pendingScouts.map((p) => p.kingdomId)).toEqual(["bern"]);
    expect(on.decisionsLeft).toBe(off.decisionsLeft);
    expect(on.tribute).toBe(off.tribute - content.campaign.intel.scout.cost);
  });

  it("총독 위임: 불만을 줄이는 요인에 효율을 곱한다", () => {
    const s = newGame(3, content);
    const id = s.player.units[0]!.id;
    s.territories.bern = {
      kingdomId: "bern",
      status: "vassal",
      since: { ...s.clock },
      garrison: s.player.units.slice(0, 11).map((u) => u.id),
      unrest: 20,
      tax: 0.5,
    };
    expect(id).toBeDefined();
    // 주둔군이 속국 군대보다 강하게(불만 감소 요인 garrisonStronger) 속국 군대를 줄인다.
    const k = s.kingdoms.bern!;
    k.units = k.units.slice(0, 1);
    k.formation = { cells: {}, reserves: [] };
    const off = unrestFactors(s, "bern", content);
    const neg = off.filter((f) => f.amount < 0);
    expect(neg.length).toBeGreaterThan(0);
    const on = unrestFactors(must(setDelegate(s, "governor", true)), "bern", content);
    for (const f of on) {
      const b = off.find((x) => x.kind === f.kind)!;
      expect(f.amount).toBeCloseTo(b.amount < 0 ? b.amount * 0.7 : b.amount);
    }
  });
});

describe("예외 보고 (작업 지시서 T57)", () => {
  it("연대 급락과 불만 70 돌파를 모은다", () => {
    const before = newGame(3, content);
    before.territories.bern = {
      kingdomId: "bern",
      status: "vassal",
      since: { ...before.clock },
      garrison: [],
      unrest: 65,
      tax: 0.5,
    };
    const after = structuredClone(before);
    after.player.units[0]!.cohesion = before.player.units[0]!.cohesion - 12;
    after.player.units[1]!.cohesion = before.player.units[1]!.cohesion - 5;
    after.territories.bern!.unrest = 72;
    const r = staffReport(before, after, content);
    expect(r.filter((x) => x.kind === "cohesionDrop")).toHaveLength(1);
    expect(r).toContainEqual({
      role: "governor",
      kind: "unrest",
      params: { kingdom: "bern", unrest: 72 },
    });
  });

  it("계절 끝 보고는 세이브에 남는다", () => {
    const s = newGame(3, content);
    s.territories.bern = {
      kingdomId: "bern",
      status: "vassal",
      since: { ...s.clock },
      garrison: [],
      unrest: 69,
      tax: 0.5,
    };
    const next = endSeason(s, content);
    expect(next.staff.report.some((x) => x.kind === "unrest")).toBe(true);
    expect(must(parseSave(serializeGame(next), content)).staff).toEqual(next.staff);
  });
});

describe("세이브 9 → 10 (작업 지시서 T57)", () => {
  it("빈 참모 칸을 넣고, 두 번 적용해도 같다", () => {
    const raw = { saveVersion: 9 };
    const once = migrateV9toV10(raw);
    expect(raw).toEqual({ saveVersion: 9 });
    expect(once.staff).toEqual({ seats: {}, delegate: {}, report: [] });
    expect(migrateV9toV10(once)).toEqual(once);
  });
});
