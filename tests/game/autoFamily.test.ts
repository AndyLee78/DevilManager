import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { familyChange, familyDecide, focusRow, NO_FAMILY } from "@game/autoFamily";
import { autoRun } from "@game/autoplay";
import { atRank } from "@game/levels";
import { newGame } from "@game/newGame";
import type { Child, FamilyMember, GameState } from "@game/types";

/** 4단계 T47: 세대 넘기기(가문 자동 방침, 가문 연대기). */

const content = loadContent();
const YEARS_20 = 80;

function member(id: string, affinity: number, extra: Partial<FamilyMember> = {}): FamilyMember {
  const g = newGame(1, content);
  const royal = Object.values(g.kingdoms)
    .flatMap((k) => k.royals)
    .find((r) => r.profile !== undefined)!;
  return {
    id,
    kingdomId: "edel",
    age: 20,
    profile: structuredClone(royal.profile!),
    affinity,
    joinedBy: "courtship",
    joinedAt: { ...g.clock },
    ...extra,
  };
}

function child(id: string, age: number, extra: Partial<Child> = {}): Child {
  const stats = { hp: 50, def: 50, thr: 50, atk: 50, crit: 50, mind: 50, spd: 50, sup: 50 };
  return {
    id,
    motherId: "m1",
    name: id,
    sex: "f",
    age,
    bornAt: { year: 1, season: 0, week: 0 },
    traits: [],
    seed: { stats, lead: 50, neg: 50 },
    shownRange: 10,
    ...extra,
  };
}

function withFamily(members: FamilyMember[], children: Child[] = []): GameState {
  const g = newGame(1, content);
  g.family = members;
  g.children = children;
  return g;
}

describe("familyDecide", () => {
  it("방치는 아무것도 바꾸지 않는다", () => {
    const g = withFamily([member("m1", 90)], [child("c1", 8)]);
    expect(familyDecide(g, NO_FAMILY, content)).toEqual(g);
  });

  it("구애 위주는 친밀 85부터 혼인하고 모두에게 선물과 공동 행사를 건다", () => {
    const g = withFamily([member("m1", 84), member("m2", 85)]);
    const n = familyDecide(g, { family: "courtship85", education: "neglect" }, content);
    expect(n.family.find((m) => m.id === "m1")!.marriedAt).toBeUndefined();
    expect(n.family.find((m) => m.id === "m2")!.marriedAt).toEqual(g.clock);
    expect(n.family.every((m) => m.policy?.gift === true && m.policy.event)).toBe(true);
  });

  it("볼모 위주는 혼인 하한을 넘자마자 혼인한다", () => {
    const min = content.campaign.marriage.minAffinity;
    const g = withFamily([member("m1", min - 1), member("m2", min)]);
    const n = familyDecide(g, { family: "hostage40", education: "neglect" }, content);
    expect(n.family.find((m) => m.id === "m1")!.marriedAt).toBeUndefined();
    expect(n.family.find((m) => m.id === "m2")!.marriedAt).toEqual(g.clock);
  });

  it("볼모·85 대기는 친밀 85까지 혼인하지 않는다", () => {
    const g = withFamily([member("m1", 84, { joinedBy: "hostage" }), member("m2", 85)]);
    const n = familyDecide(g, { family: "hostage85", education: "neglect" }, content);
    expect(n.family.find((m) => m.id === "m1")!.marriedAt).toBeUndefined();
    expect(n.family.find((m) => m.id === "m2")!.marriedAt).toEqual(g.clock);
  });

  it("구애 위주는 정보가 모자라면 위력 정찰을 보내고, 등급이 되면 구애를 시작한다", () => {
    const g = newGame(7, content);
    const scouted = familyDecide(g, { family: "courtship85", education: "neglect" }, content);
    expect(scouted.pendingScouts.map((p) => p.kind)).toEqual(["force"]);
    expect(scouted.courtship).toBeNull();
    const kingdomId = scouted.pendingScouts[0]!.kingdomId;
    const known = structuredClone(g);
    known.intel[kingdomId] = {
      kingdomId,
      level: content.campaign.courtship.minIntel as 2,
      takenAt: { ...g.clock },
      takenLevel: 3,
      detected: false,
      snapshot: { level: 0 } as never,
    };
    const court = familyDecide(known, { family: "courtship85", education: "neglect" }, content);
    expect(court.courtship?.kingdomId).toBe(kingdomId);
    expect(court.decisionsLeft).toBe(g.decisionsLeft - 1);
  });

  it("배우자 정원이 차면 새 사람을 들이지 않는다", () => {
    const cap = content.campaign.marriage.spousesByManor[0]!;
    const members = Array.from({ length: cap }, (_, i) => member(`m${i}`, 10));
    const g = withFamily(members);
    const n = familyDecide(g, { family: "courtship85", education: "neglect" }, content);
    expect(n.courtship).toBeNull();
    expect(n.pendingScouts).toEqual([]);
  });

  it("교육 집중은 나이 많은 아이부터 슬롯만큼, 자연 열의 방침을 준다", () => {
    const slots = content.campaign.education.slots;
    const kids = [child("c1", 7), child("c2", 15), child("c3", 10), child("c4", 4)];
    const g = withFamily([], kids);
    const n = familyDecide(g, { family: "neglect", education: "focus" }, content);
    const taught = n.children!.filter((c) => c.eduPolicy !== undefined).map((c) => c.id);
    expect(taught).toHaveLength(Math.min(slots, 3));
    expect(taught).toEqual(["c2", "c3"].slice(0, slots));
    for (const c of n.children!.filter((x) => x.eduPolicy !== undefined)) {
      const row = focusRow(c, content);
      expect(c.eduPolicy).toBe({ F: "front", M: "middle", B: "back" }[row]);
    }
  });
});

describe("교육 집중의 가정교사 시설(Q-038 E안)", () => {
  const focus = { family: "neglect", education: "focus" } as const;
  const rich = (g: GameState) => {
    g.tribute = 1000;
    return g;
  };

  it("교육기를 마치지 않은 아이가 갓난아이까지 슬롯보다 많으면 가정교사 시설을 미리 짓는다", () => {
    const slots = content.campaign.education.slots;
    const kids = Array.from({ length: slots + 1 }, (_, i) => child(`c${i}`, 0));
    const g = rich(withFamily([], kids));
    const n = familyDecide(g, focus, content);
    expect(n.construction?.kind).toBe("tutor");
    expect(n.tribute).toBe(g.tribute - content.campaign.manor.tutorCost);
    expect(n.decisionsLeft).toBe(g.decisionsLeft - 1);
  });

  it("아이가 슬롯 이하이거나, 공물이 모자라거나, 교육 방치면 짓지 않는다", () => {
    const slots = content.campaign.education.slots;
    const lo = content.campaign.education.ages[0];
    const hi = content.campaign.education.ages[1];
    const few = Array.from({ length: slots }, (_, i) => child(`c${i}`, lo));
    const grown = [...few, child("old", hi + 1)];
    expect(familyDecide(rich(withFamily([], grown)), focus, content).construction).toBeNull();

    const many = [...few, child("cx", lo), child("young", lo - 2)];
    const poor = withFamily([], many);
    poor.tribute = content.campaign.manor.tutorCost - 1;
    expect(familyDecide(poor, focus, content).construction).toBeNull();

    const g = rich(withFamily([], many));
    expect(
      familyDecide(g, { family: "neglect", education: "neglect" }, content).construction,
    ).toBeNull();
    expect(familyDecide(g, focus, content).construction?.kind).toBe("tutor");
  });

  it("최대 수까지 지었으면 더 짓지 않는다", () => {
    const lo = content.campaign.education.ages[0];
    const kids = Array.from({ length: 20 }, (_, i) => child(`c${i}`, lo));
    const g = rich(withFamily([], kids));
    g.player.facilities.tutors = content.campaign.manor.tutorMax;
    expect(familyDecide(g, focus, content).construction).toBeNull();
  });
});

describe("focusRow", () => {
  it("혈통 특성이 없으면 방침 능력의 시드 합이 가장 큰 열", () => {
    const c = child("c1", 8);
    c.seed.stats.atk = 90;
    c.seed.stats.crit = 90;
    expect(focusRow(c, content)).toBe("B");
  });

  it("혈통 열이 측면이 아니면 혈통 열", () => {
    const l = content.campaign.lineages.find((x) => {
      const natural = content.troops.find((t) => t.id === x.profileTroop)?.natural;
      return natural !== undefined && natural !== "flank";
    })!;
    const natural = content.troops.find((t) => t.id === l.profileTroop)!.natural;
    expect(focusRow(child("c1", 8, { traits: [l.trait] }), content)).toBe(natural);
  });
});

describe("familyChange", () => {
  it("혼인, 출생, 성년을 센다", () => {
    const before = withFamily([member("m1", 90)], [child("m1-c1", 17)]);
    const after = structuredClone(before);
    after.family[0]!.marriedAt = { ...after.clock };
    after.children = [child("m1-c2", 0)];
    after.player.generals.push({
      id: "m1-c1",
      name: "m1-c1",
      age: 18,
      stats: { hp: 40, def: 40, thr: 40, atk: 40, crit: 40, mind: 40, spd: 40, sup: 40 },
      lead: 30,
      neg: 30,
      naturalRow: "M",
      origin: "family",
      adaptWeeksLeft: 0,
      retired: false,
    });
    const f = familyChange(before, after);
    const name = before.family[0]!.profile.name;
    expect(f.married).toEqual([name]);
    expect(f.born).toEqual([{ name: "m1-c2", mother: name }]);
    expect(f.grown).toEqual([{ name: "m1-c1", mother: name, row: "M", avg: 40, lead: 30 }]);
    expect(f).toMatchObject({ members: 1, spouses: 1, children: 1, seen: after.clock });
  });
});

describe("세대 넘기기", () => {
  it("가문 방침이 없으면 3단계 세월 넘기기와 같다", () => {
    const a = autoRun(newGame(11, content), 4, "scoutWeakest", content);
    const b = autoRun(newGame(11, content), 4, "scoutWeakest", content, NO_FAMILY);
    expect(JSON.stringify(b)).toBe(JSON.stringify(a));
  });

  it("같은 시드와 방침이면 같은 결과다", () => {
    const fam = { family: "courtship85", education: "focus" } as const;
    const a = autoRun(newGame(7, content), 12, "idle", content, fam);
    const b = autoRun(newGame(7, content), 12, "idle", content, fam);
    expect(JSON.stringify(b)).toBe(JSON.stringify(a));
  });

  it("진행률을 계절마다 알린다", () => {
    const seen: number[] = [];
    autoRun(newGame(3, content), 5, "idle", content, NO_FAMILY, (done, total) => {
      expect(total).toBe(5);
      seen.push(done);
    });
    expect(seen).toEqual([1, 2, 3, 4, 5]);
  });

  it("구애 위주로 20년이면 구애로 배우자를 얻고 아이가 태어나며, 60초 안에 끝난다", () => {
    const t0 = performance.now();
    const r = autoRun(newGame(7, content), YEARS_20, "idle", content, {
      family: "courtship85",
      education: "focus",
    });
    expect(performance.now() - t0).toBeLessThan(60_000);
    const f = r.seasons.map((s) => s.family);
    expect(f.flatMap((x) => x.joined).every((j) => j.by === "courtship")).toBe(true);
    expect(f.flatMap((x) => x.married).length).toBeGreaterThan(0);
    expect(f.flatMap((x) => x.born).length).toBeGreaterThan(0);
    // 혼인한 사람은 모두 구애로 들어왔다.
    for (const m of r.state.family)
      if (m.marriedAt !== undefined) expect(m.joinedBy).toBe("courtship");
  }, 60_000);

  it("볼모 위주는 볼모만 들이고, 점령 방침에서 20년이 60초 안에 끝난다", () => {
    const t0 = performance.now();
    const r = autoRun(
      atRank(newGame(7, content), "fiend", content),
      YEARS_20,
      "conquestVassal",
      content,
      {
        family: "hostage40",
        education: "focus",
      },
    );
    expect(performance.now() - t0).toBeLessThan(60_000);
    const joined = r.seasons.flatMap((s) => s.family.joined);
    expect(joined.length).toBeGreaterThan(0);
    expect(joined.every((j) => j.by === "hostage")).toBe(true);
  }, 60_000);

  it("방치는 가문에 사람을 들이지 않는다", () => {
    const r = autoRun(newGame(7, content), 12, "idle", content, {
      family: "neglect",
      education: "neglect",
    });
    expect(r.seasons.every((s) => s.family.joined.length === 0)).toBe(true);
  });
});
