import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { declareExpedition } from "@game/expedition";
import { keepAlerts, type KeepAlertReason } from "@game/keepAlerts";
import { newGame } from "@game/newGame";
import { autoPrologue } from "@game/prologue";
import type { Child, GameState } from "@game/types";

/** 6단계 K3: 거점 장소의 할 일. 줄마다 생기는 경우와 없는 경우를 하나씩 본다. */

const content = loadContent();

function base(): GameState {
  const s = autoPrologue(newGame(3, content), content, 20);
  return s;
}

function count(s: GameState, place: string, reason: KeepAlertReason): number {
  return keepAlerts(s, content).find((a) => a.place === place && a.reason === reason)?.count ?? 0;
}

function must(r: { ok: true; state: GameState } | { ok: false; error: string }): GameState {
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

describe("keepAlerts", () => {
  it("장소는 keep.json에 있는 것만 쓴다", () => {
    const places = new Set(content.keep.places.map((p) => p.id));
    for (const a of keepAlerts(base(), content)) expect(places.has(a.place), a.place).toBe(true);
  });

  it("왕좌의 방: 남은 결정, 반란이 있으면 결정 대신 반란", () => {
    const s = base();
    expect(count(s, "throne", "decisions")).toBe(s.decisionsLeft);
    s.decisionsLeft = 0;
    expect(count(s, "throne", "decisions")).toBe(0);
    s.decisionsLeft = 2;
    s.rebellions = [{ kingdomId: "edel", formation: null }];
    expect(count(s, "throne", "rebellion")).toBe(1);
    expect(count(s, "throne", "decisions")).toBe(0);
  });

  it("왕좌의 방: 이번 계절의 소식만 센다", () => {
    const s = base();
    s.news = [];
    expect(count(s, "throne", "news")).toBe(0);
    const item = {
      id: "n1",
      when: { ...s.clock },
      kind: "trend" as const,
      textKey: "x",
      params: {},
      confirmed: true,
      wrong: false,
    };
    s.news = [item, { ...item, id: "n2", when: { ...s.clock, year: s.clock.year - 1 } }];
    expect(count(s, "throne", "news")).toBe(1);
  });

  it("병영: 장군 없는 출전 부대는 맡길 장군이 있을 때만", () => {
    const s = base();
    const sortie = new Set(Object.values(s.player.formation.cells));
    for (const x of s.player.units) delete x.generalId;
    const u = s.player.units.find((x) => sortie.has(x.id))!;
    const g = s.player.generals.find((x) => !x.retired)!;
    expect(count(s, "barracks", "noGeneral")).toBeGreaterThan(0);
    // 장군을 모두 출전 부대에 맡겨 남는 장군이 없으면 표시하지 않는다.
    for (const x of s.player.generals) if (x !== g) x.retired = true;
    u.generalId = g.id;
    expect(count(s, "barracks", "noGeneral")).toBe(0);
    delete u.generalId;
    // 빈 출전 부대가 여럿이어도 남는 장군 수만큼만 센다(남는 장군 하나).
    expect(count(s, "barracks", "noGeneral")).toBe(1);
    for (const g of s.player.generals) g.retired = true;
    expect(count(s, "barracks", "noGeneral")).toBe(0);
  });

  it("병영: 남은 훈련 자리", () => {
    const s = base();
    for (const u of s.player.units) u.drill = null;
    expect(count(s, "barracks", "idleDrill")).toBeGreaterThan(0);
    for (const u of s.player.units) u.drill = "front";
    expect(count(s, "barracks", "idleDrill")).toBe(0);
  });

  it("내궁: 혼인할 수 있는 사람", () => {
    const s = base();
    const m = s.family[0]!;
    m.affinity = 0;
    expect(count(s, "inner", "canMarry")).toBe(0);
    m.affinity = content.campaign.family.affinityMax;
    expect(count(s, "inner", "canMarry")).toBe(1);
  });

  it("내궁: 부부의 시간을 보낼 수 있는 배우자(결정이 남았을 때만, 2026-12-07 개정)", () => {
    const s = base();
    const m = s.family[0]!;
    m.affinity = content.campaign.family.affinityMax;
    expect(count(s, "inner", "coupleTime")).toBe(0); // 혼인 전
    m.marriedAt = { ...s.clock };
    expect(count(s, "inner", "coupleTime")).toBe(1);
    s.decisionsLeft = 0;
    expect(count(s, "inner", "coupleTime")).toBe(0);
    s.decisionsLeft = 2;
    s.coupleTime = [{ memberId: m.id }];
    expect(count(s, "inner", "coupleTime")).toBe(0); // 이번 계절에 이미 보냈다
  });

  it("내궁: 방침이 없는 교육기의 아이(자리가 있을 때만)", () => {
    const s = base();
    const age = content.campaign.education.ages[0];
    const child = {
      id: "c1",
      motherId: s.family[0]!.id,
      name: "아이",
      sex: "f",
      age,
      bornAt: { ...s.clock },
      traits: [],
      seed: {
        stats: { hp: 50, def: 50, thr: 50, atk: 50, crit: 50, mind: 50, spd: 50, sup: 50 },
        lead: 50,
        neg: 50,
      },
      shownRange: 10,
    } as Child;
    s.children = [child];
    expect(count(s, "inner", "noEducation")).toBe(1);
    child.eduPolicy = "front";
    expect(count(s, "inner", "noEducation")).toBe(0);
  });

  it("마계 제단: 봄에 고를 연간 과제가 남았을 때만", () => {
    const s = base();
    s.clock = { ...s.clock, season: 0 };
    s.council.offer = ["treasury", "marriage"];
    s.council.annual = [];
    expect(count(s, "altar", "annualPick")).toBeGreaterThan(0);
    s.clock = { ...s.clock, season: 1 };
    expect(count(s, "altar", "annualPick")).toBe(0);
  });

  it("성문: 끝나지 않은 원정", () => {
    let s = newGame(13, content);
    expect(count(s, "gate", "expedition")).toBe(0);
    const units = Object.values(s.player.formation.cells) as string[];
    s = must(
      declareExpedition(s, { kind: "dungeon", id: content.dungeons[0]!.id }, units, [], content),
    );
    expect(count(s, "gate", "expedition")).toBe(1);
  });

  it("망루: 믿을 등급이 내려간 리포트", () => {
    const s = base();
    s.intel = {
      edel: {
        kingdomId: "edel",
        level: 1,
        takenAt: { ...s.clock },
        takenLevel: 2,
        detected: false,
        snapshot: { level: 0, powerGauge: 5 },
      },
    } as GameState["intel"];
    expect(count(s, "watchtower", "staleReport")).toBe(1);
    s.intel.edel!.level = 2;
    expect(count(s, "watchtower", "staleReport")).toBe(0);
  });
});
