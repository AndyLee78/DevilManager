import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { coupleTimeDecide } from "@game/autoFamily";
import { compatibility, birthChance } from "@game/compat";
import { coupleTimeBlock, coupleTimeReady, takeCoupleTime } from "@game/coupleTime";
import { migrate } from "@game/migrations";
import { newGame } from "@game/newGame";
import { KEEP_ID } from "@game/prologue";
import type { Result } from "@game/result";
import { parseSave, serializeGame } from "@game/save";
import { applyDecision, endSeason } from "@game/season";
import type { Child, Expedition, FamilyMember, GameState, TraitId } from "@game/types";

/** 2026-12-07 개정(작업 지시서 M2): 부부의 시간과 부부 상성. 기획서 16장·16.2절. 새 게임 군주는 잿불(창성). */

const content = loadContent();
const b = content.campaign.birth;

function must(r: Result<GameState>): GameState {
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

function spouse(
  id: string,
  opts: {
    affinity?: number;
    traits?: TraitId[];
    grudge?: boolean;
    married?: boolean;
    kingdomId?: string;
    age?: number;
  } = {},
): FamilyMember {
  const v = 50;
  return {
    id,
    kingdomId: opts.kingdomId ?? "edel",
    age: opts.age ?? 22,
    profile: {
      name: `배우자${id}`,
      traits: opts.traits ?? ["fortress"],
      aura: "finance",
      stats: { hp: v, def: v, thr: v, atk: v, crit: v, mind: v, spd: v, sup: v },
      lead: v,
      neg: v,
    },
    affinity: opts.affinity ?? 60,
    joinedBy: opts.grudge === true ? "hostage" : "courtship",
    ...(opts.grudge === true ? { grudge: true } : {}),
    joinedAt: { year: 0, season: 0, week: 0 },
    ...(opts.married === false ? {} : { marriedAt: { year: 0, season: 0, week: 0 } }),
  };
}

function kid(motherId: string, n: number, year: number, season: 0 | 1 | 2 | 3 = 0): Child {
  const v = 50;
  return {
    id: `${motherId}-c${n}`,
    motherId,
    name: `아이${n}`,
    sex: "f",
    age: 0,
    bornAt: { year, season, week: 0 },
    traits: [],
    seed: {
      stats: { hp: v, def: v, thr: v, atk: v, crit: v, mind: v, spd: v, sup: v },
      lead: v,
      neg: v,
    },
    shownRange: b.shownRange,
  };
}

function game(members: FamilyMember[], children: Child[] = []): GameState {
  const s = newGame(1, content);
  s.clock = { year: 5, season: 1, week: 0 };
  s.family = members.map((m) => structuredClone(m));
  s.children = children;
  s.tribute = 10_000;
  return s;
}

/** 아이가 생기는 시드를 찾는다(결정론이라 시드만 바꿔 본다). */
function seedWhere(s: GameState, id: string, born: boolean): number {
  for (let seed = 0; seed < 500; seed += 1) {
    const t = structuredClone(s);
    t.seed = seed;
    takeCoupleTime(t, id, content);
    if ((t.children ?? []).length > (s.children ?? []).length === born) return seed;
  }
  throw new Error("no seed");
}

describe("부부의 시간: 막히는 이유 (작업 지시서 M2)", () => {
  const m = spouse("a");

  it("쓸 수 있으면 막히지 않는다", () => {
    expect(coupleTimeBlock(game([m]), m.id, content)).toBeUndefined();
    expect(coupleTimeReady(game([m]), content)).toEqual([m.id]);
  });

  it("unknownFamilyMember", () => {
    expect(coupleTimeBlock(game([m]), "nobody", content)).toBe("unknownFamilyMember");
  });

  it("unmarried: 혼인 전", () => {
    const single = spouse("s", { married: false });
    expect(coupleTimeBlock(game([single]), single.id, content)).toBe("unmarried");
  });

  it("lordAway: 끝나지 않은 원정이 있다", () => {
    const s = game([m]);
    s.expeditions = [{} as Expedition];
    expect(coupleTimeBlock(s, m.id, content)).toBe("lordAway");
  });

  it("age: 배우자 40세 이상", () => {
    const old = spouse("o", { age: b.spouseMaxAge });
    expect(coupleTimeBlock(game([old]), old.id, content)).toBe("age");
  });

  it("children: 그 배우자의 아이가 넷", () => {
    const four = [1, 2, 3, 4].map((n) => kid(m.id, n, 0));
    expect(coupleTimeBlock(game([m], four), m.id, content)).toBe("children");
  });

  it("recentBirth: 지난 4계절 안에 태어남", () => {
    // 지금 5년 여름. 4년 가을은 3계절 전, 4년 여름은 4계절 전.
    expect(coupleTimeBlock(game([m], [kid(m.id, 1, 4, 2)]), m.id, content)).toBe("recentBirth");
    expect(coupleTimeBlock(game([m], [kid(m.id, 1, 4, 1)]), m.id, content)).toBeUndefined();
  });

  it("capacity: 저택의 아이 정원이 참", () => {
    const others = [1, 2, 3, 4, 5, 6].map((n) => kid(`x${n}`, n, 0));
    expect(coupleTimeBlock(game([m], others), m.id, content)).toBe("capacity");
  });

  it("affinity: 친밀 40 미만", () => {
    const cold = spouse("c", { affinity: b.bands[0]!.min - 1 });
    expect(coupleTimeBlock(game([cold]), cold.id, content)).toBe("affinity");
  });

  it("coupleTimeTaken: 같은 배우자에게 한 계절 한 번, 다른 배우자에게는 또 쓴다", () => {
    const other = spouse("b");
    let s = must(applyDecision(game([m, other]), { kind: "coupleTime", memberId: m.id }, content));
    expect(coupleTimeBlock(s, m.id, content)).toBe("coupleTimeTaken");
    const r = applyDecision(s, { kind: "coupleTime", memberId: m.id }, content);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toBe("coupleTimeTaken");
    s = must(applyDecision(s, { kind: "coupleTime", memberId: other.id }, content));
    expect(s.coupleTime?.map((x) => x.memberId)).toEqual([m.id, other.id]);
    // 계절이 넘어가면 다시 쓸 수 있다.
    const next = endSeason(s, content);
    expect(next.coupleTime).toBeUndefined();
  });
});

describe("부부의 시간: 즉시 판정 (작업 지시서 M2)", () => {
  const m = spouse("a", { affinity: 70 });

  it("결정 1회를 쓰고, 아이가 생기면 그 자리에서 가문에 들고 소식이 온다", () => {
    const s = game([m]);
    s.seed = seedWhere(s, m.id, true);
    const after = must(applyDecision(s, { kind: "coupleTime", memberId: m.id }, content));
    expect(after.decisionsLeft).toBe(s.decisionsLeft - 1);
    const kids = after.children ?? [];
    expect(kids).toHaveLength(1);
    expect(kids[0]).toMatchObject({ motherId: m.id, age: 0, bornAt: s.clock });
    expect(after.coupleTime).toEqual([{ memberId: m.id, childId: kids[0]!.id }]);
    expect(
      after.news.some(
        (n) =>
          n.textKey === "news.person.birth" &&
          n.when.year === s.clock.year &&
          n.when.season === s.clock.season,
      ),
    ).toBe(true);
    // 게임 rng는 쓰지 않는다.
    expect(after.rngState).toEqual(s.rngState);
  });

  it("아이가 생기지 않으면 결정만 쓰고 소식은 없다", () => {
    const s = game([m]);
    s.seed = seedWhere(s, m.id, false);
    const after = must(applyDecision(s, { kind: "coupleTime", memberId: m.id }, content));
    expect(after.children ?? []).toHaveLength(0);
    expect(after.coupleTime).toEqual([{ memberId: m.id }]);
    expect(after.news.filter((n) => n.textKey === "news.person.birth")).toHaveLength(0);
  });

  it("같은 세이브, 같은 결정이면 같은 아이. 정찰을 앞뒤로 바꿔도 같다", () => {
    const s = game([m]);
    s.seed = seedWhere(s, m.id, true);
    const a = must(applyDecision(s, { kind: "coupleTime", memberId: m.id }, content));
    const a2 = must(applyDecision(s, { kind: "coupleTime", memberId: m.id }, content));
    expect(a2.children).toEqual(a.children);
    const scouted = must(
      applyDecision(s, { kind: "scout", kingdomId: "edel", mode: "scout" }, content),
    );
    const c = must(applyDecision(scouted, { kind: "coupleTime", memberId: m.id }, content));
    expect(c.children).toEqual(a.children);
  });

  it("품질은 결정한 순간의 친밀(85 이상 구간)", () => {
    const warm = spouse("w", { affinity: 90 });
    const s = game([warm]);
    s.seed = seedWhere(s, warm.id, true);
    const after = must(applyDecision(s, { kind: "coupleTime", memberId: warm.id }, content));
    const child = after.children![0]!;
    // 같은 부모, 품질 1.20~1.30이므로 시드 평균이 부모 평균(≈50~55)보다 높다.
    const avg = Object.values(child.seed.stats).reduce((x, y) => x + y, 0) / 8;
    expect(avg).toBeGreaterThan(50);
  });

  it("부부의 시간을 쓰지 않으면 여러 해가 지나도 아이가 생기지 않는다", () => {
    let s = game([spouse("a", { affinity: 100 })]);
    for (let i = 0; i < 24; i += 1) {
      s.tribute = 10_000;
      s = endSeason(s, content);
    }
    expect(s.children ?? []).toHaveLength(0);
  });

  it("결정 뒤 같은 계절에 원정 선포를 막지 않는다(이미 끝난 일)", () => {
    const s = game([m]);
    const after = must(applyDecision(s, { kind: "coupleTime", memberId: m.id }, content));
    // 원정이 열려도 이번 계절 기록은 남는다.
    after.expeditions = [{} as Expedition];
    expect(after.coupleTime).toHaveLength(1);
  });
});

describe("부부 상성 (작업 지시서 M2)", () => {
  it("보통: 요인이 없다", () => {
    const m = spouse("a");
    expect(compatibility(game([m]), m, content)).toEqual({ grade: "mid", reasons: [] });
    expect(birthChance(game([m]), m, content)).toBe(b.compat.chance.mid);
  });

  it("높음: 군주 출신과 같은 혈통 특성(+1)", () => {
    const m = spouse("a", { traits: ["spear"] });
    expect(compatibility(game([m]), m, content)).toEqual({ grade: "high", reasons: ["shared"] });
    expect(birthChance(game([m]), m, content)).toBe(b.compat.chance.high);
  });

  it("낮음: 원한이 남아 있다(-1), 비틀린 긍지가 되면 사라진다", () => {
    const m = spouse("a", { grudge: true });
    expect(compatibility(game([m]), m, content)).toEqual({ grade: "low", reasons: ["grudge"] });
    const proud = spouse("p");
    proud.twistedPride = true;
    expect(compatibility(game([proud]), proud, content).grade).toBe("mid");
  });

  it("낮음: 출신 왕조를 멸망시켰다(-1). 첫 볼모의 성채는 멸망이 아니다", () => {
    const m = spouse("a");
    const s = game([m]);
    s.territories.edel = { kingdomId: "edel", status: "ruined", since: s.clock, garrison: [] };
    expect(compatibility(s, m, content)).toEqual({ grade: "low", reasons: ["ruined"] });
    const keep = spouse("k", { kingdomId: KEEP_ID });
    expect(compatibility(game([keep]), keep, content).grade).toBe("mid");
  });

  it("요인이 엇갈리면 더한다: 같은 특성 + 원한 = 보통", () => {
    const m = spouse("a", { traits: ["spear"], grudge: true });
    expect(compatibility(game([m]), m, content)).toEqual({
      grade: "mid",
      reasons: ["shared", "grudge"],
    });
  });
});

describe("자동 가문의 부부의 시간 (작업 지시서 M2)", () => {
  const opts = { family: "courtship85", education: "neglect" } as const;

  it("상성 → 친밀 순으로 한 명에게, 결정 하나만 쓴다", () => {
    const mid = spouse("a", { affinity: 90 });
    const high = spouse("b", { affinity: 50, traits: ["spear"] });
    const s = game([mid, high]);
    const after = coupleTimeDecide(s, opts, content);
    expect(after.coupleTime?.map((x) => x.memberId)).toEqual([high.id]);
    expect(after.decisionsLeft).toBe(s.decisionsLeft - 1);
  });

  it("방치, 결정 없음, 원정 중이면 쓰지 않는다", () => {
    const s = game([spouse("a")]);
    expect(coupleTimeDecide(s, { family: "neglect", education: "neglect" }, content)).toBe(s);
    const none = structuredClone(s);
    none.decisionsLeft = 0;
    expect(coupleTimeDecide(none, opts, content)).toBe(none);
    const away = structuredClone(s);
    away.expeditions = [{} as Expedition];
    expect(coupleTimeDecide(away, opts, content)).toBe(away);
  });

  it("측정용 친밀 하한(Q-038 D안)이 있으면 그 아래 배우자는 건너뛴다", () => {
    const low = spouse("a", { affinity: 50, traits: ["spear"] });
    const ok = spouse("b", { affinity: 90 });
    const s = game([low, ok]);
    const gated = coupleTimeDecide(s, { ...opts, coupleMinAffinity: 85 }, content);
    expect(gated.coupleTime?.map((x) => x.memberId)).toEqual([ok.id]);
    const none = game([low]);
    expect(coupleTimeDecide(none, { ...opts, coupleMinAffinity: 85 }, content)).toBe(none);
  });
});

describe("세이브 12 → 13 (작업 지시서 M2)", () => {
  it("12 세이브를 13으로 옮기고, 부부의 시간 기록은 없음으로 시작한다", () => {
    const s = game([spouse("a")], [kid("a", 1, 3)]);
    const raw = JSON.parse(serializeGame(s)) as Record<string, unknown>;
    raw.saveVersion = 12;
    delete raw.coupleTime;
    const r = migrate(raw, content);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.saveVersion).toBe(13);
    const parsed = parseSave(JSON.stringify(r.state), content);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.state.coupleTime).toBeUndefined();
    expect(parsed.state.children).toHaveLength(1);
  });

  it("이번 계절 기록은 저장하고 다시 불러와도 남는다", () => {
    const m = spouse("a");
    const s = must(applyDecision(game([m]), { kind: "coupleTime", memberId: m.id }, content));
    const parsed = parseSave(serializeGame(s), content);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.state.coupleTime).toEqual(s.coupleTime);
  });
});
