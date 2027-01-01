import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import type { BattleResult, Side } from "@engine/battle/types";
import {
  advanceWeek,
  declareExpedition,
  resolveExpeditionBattle,
  startExpeditionBattle,
} from "@game/expedition";
import { foundAbility } from "@game/facilities";
import {
  actGains,
  affinityForecast,
  neglectStreak,
  familyAuras,
  plannedEventKingdoms,
  plannedFamilyCosts,
  setFamilyPolicy,
  setFestival,
  settleFamily,
} from "@game/family";
import { seasonForecast } from "@game/forecast";
import { detectChance } from "@game/intel";
import { atRank, currentRank } from "@game/levels";
import { newGame } from "@game/newGame";
import type { Result } from "@game/result";
import { endSeason, nextClock } from "@game/season";
import { KEEP_ID } from "@game/prologue";
import { isAdjacent } from "@game/territory";
import type { AuraId, Expedition, FamilyMember, GameState, IntelReport } from "@game/types";
import { unrestFactors, unrestOutlook } from "@game/vassal";

/** 4단계 T41: 가문 생활. 기획서 15.4절. */

const content = loadContent();
const f = content.campaign.family;

function must(r: Result<GameState>): GameState {
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

let seq = 0;
function member(
  aura: AuraId,
  opts: { affinity?: number; grudge?: boolean; kingdomId?: string } = {},
): FamilyMember {
  seq += 1;
  const v = 60;
  return {
    id: `t-r${seq}`,
    kingdomId: opts.kingdomId ?? "edel",
    age: 20,
    profile: {
      name: `시험${seq}`,
      traits: ["spear"],
      aura,
      stats: { hp: v, def: v, thr: v, atk: v, crit: v, mind: v, spd: v, sup: v },
      lead: v,
      neg: v,
    },
    affinity: opts.affinity ?? 50,
    joinedBy: opts.grudge === true ? "hostage" : "courtship",
    ...(opts.grudge === true ? { grudge: true } : {}),
    joinedAt: { year: 0, season: 0, week: 0 },
  };
}

function withFamily(s: GameState, ...members: FamilyMember[]): GameState {
  const next = structuredClone(s);
  next.family = members.map((m) => structuredClone(m));
  next.tribute = 10_000;
  return next;
}

/** 계절 끝 가문 처리만 한 번. */
function settle(s: GameState, away = false): GameState {
  const next = structuredClone(s);
  if (away) next.expeditions = [{} as Expedition];
  settleFamily(next, content, nextClock(next.clock));
  if (away) next.expeditions = [];
  return next;
}

const base = newGame(1, content);

describe("가문 계절 방침 (작업 지시서 T41)", () => {
  it("볼모(친밀 12)가 선물 + 공동 행사로 친밀 40에 닿는 데 6~8계절", () => {
    const hostage = member("finance", { affinity: 12, grudge: true });
    let s = withFamily(base, hostage);
    s = must(setFamilyPolicy(s, hostage.id, { gift: true, event: true }));
    let seasons = 0;
    while (s.family[0]!.affinity < 40) {
      s.tribute = 10_000;
      s = endSeason(s, content);
      seasons += 1;
      expect(seasons).toBeLessThan(20);
    }
    expect(seasons).toBeGreaterThanOrEqual(6);
    expect(seasons).toBeLessThanOrEqual(8);
  });

  it("머무름 +1, 원한이면 -1. 선물은 +6에 비용 10, 원한이면 절반", () => {
    const a = member("finance", { affinity: 50 });
    const b = member("craft", { affinity: 50, grudge: true });
    let s = settle(withFamily(base, a, b));
    expect(s.family.map((m) => m.affinity)).toEqual([50 + f.stay, 50 + f.grudge.stay]);

    s = withFamily(base, a, b);
    s = must(setFamilyPolicy(s, a.id, { gift: true, event: false }));
    s = must(setFamilyPolicy(s, b.id, { gift: true, event: false }));
    const before = s.tribute;
    s = settle(s);
    expect(s.family.map((m) => m.affinity)).toEqual([
      50 + f.gift.gain,
      50 + f.gift.gain * f.grudge.mult,
    ]);
    expect(s.tribute).toBe(before - 2 * f.gift.cost);
    expect(s.log.at(-1)).toMatchObject({ kind: "family.gift", amount: -2 * f.gift.cost });
  });

  it("선물 비용을 못 내면 머무름이 된다", () => {
    const a = member("finance", { affinity: 50 });
    let s = withFamily(base, a);
    s = must(setFamilyPolicy(s, a.id, { gift: true, event: false }));
    s.tribute = f.gift.cost - 1;
    s = settle(s);
    expect(s.family[0]!.affinity).toBe(50 + f.stay);
    expect(s.tribute).toBe(f.gift.cost - 1);
  });

  it.each([
    [10_000, 3],
    [35, 2],
    [12, 1],
    [0, 0],
  ])("정산 뒤 공물 %i: 예상 잔액이 방침 비용까지 넣어 실제와 같다", (rest, kinds) => {
    const a = member("finance", { affinity: 50 });
    const b = member("craft", { affinity: 50 });
    let s = setFestival(withFamily(base, a, b), true);
    s = must(setFamilyPolicy(s, a.id, { gift: true, event: true }));
    s = must(setFamilyPolicy(s, b.id, { gift: true, event: true }));
    // 정산을 마친 공물이 rest가 되게 맞춘다. 모자라면 그 몫은 내지 않는다.
    const idle = { ...s, festival: false, family: s.family.map((m) => ({ ...m })) };
    for (const m of idle.family) delete m.policy;
    s.tribute += rest - seasonForecast(idle, content).endBalance;
    const seen = seasonForecast(s, content);
    const next = endSeason(s, content);
    expect(seen.endBalance).toBeCloseTo(next.tribute);
    const paid = next.log.filter((x) => /^family\./.test(x.kind)).map((x) => [x.kind, x.amount]);
    expect(
      seen.lines.filter((l) => /^family\./.test(l.kind)).map((l) => [l.kind, l.amount]),
    ).toEqual(paid);
    expect(paid).toHaveLength(kinds);
  });

  it("공동 행사는 군주가 원정 중이 아닐 때만, 원한이면 절반", () => {
    const a = member("finance", { affinity: 50 });
    const b = member("craft", { affinity: 50, grudge: true });
    let s = withFamily(base, a, b);
    s = must(setFamilyPolicy(s, a.id, { gift: false, event: true }));
    s = must(setFamilyPolicy(s, b.id, { gift: false, event: true }));
    expect(settle(s).family.map((m) => m.affinity)).toEqual([
      50 + f.event.gain,
      50 + f.event.gain * f.grudge.mult,
    ]);
    // 원정 중이면 행사가 없어 머무름.
    expect(settle(s, true).family.map((m) => m.affinity)).toEqual([
      50 + f.stay,
      50 + f.grudge.stay,
    ]);
  });

  it("축제: 비용 25, 전원 +4(원한도 그대로), 다른 방침과 겹친다", () => {
    const a = member("finance", { affinity: 50 });
    const b = member("craft", { affinity: 50, grudge: true });
    let s = setFestival(withFamily(base, a, b), true);
    s = must(setFamilyPolicy(s, a.id, { gift: true, event: false }));
    const before = s.tribute;
    s = settle(s);
    expect(s.family.map((m) => m.affinity)).toEqual([
      50 + f.gift.gain + f.festival.gain,
      50 + f.grudge.stay + f.festival.gain,
    ]);
    expect(s.tribute).toBe(before - f.gift.cost - f.festival.cost);
    expect(s.log.some((e) => e.kind === "family.festival" && e.amount === -f.festival.cost)).toBe(
      true,
    );
    // 끄면 열지 않는다.
    const off = settle(setFestival(s, false));
    expect(off.log.filter((e) => e.kind === "family.festival")).toHaveLength(1);
  });

  it("방치: 군주가 2계절 연속 원정이면 그 계절부터 전원 -3, 돌아오면 끝난다", () => {
    const a = member("finance", { affinity: 50 });
    let s = settle(withFamily(base, a), true);
    expect(s.family[0]!.affinity).toBe(50 + f.stay);
    expect(s.awaySeasons).toBe(1);
    s = settle(s, true);
    expect(s.family[0]!.affinity).toBe(50 + 2 * f.stay + f.neglect);
    s = settle(s, true);
    expect(s.family[0]!.affinity).toBe(50 + 3 * f.stay + 2 * f.neglect);
    s = settle(s);
    expect(s.awaySeasons).toBeUndefined();
    expect(s.family[0]!.affinity).toBe(50 + 4 * f.stay + 2 * f.neglect);
  });

  it("친밀은 0~100으로 자른다", () => {
    const lo = member("finance", { affinity: 0, grudge: true });
    const hi = member("craft", { affinity: 99 });
    // 원한의 머무름과 방치로 내려가도 0.
    let low = settle(withFamily(base, lo), true);
    low = settle(low, true);
    expect(low.family[0]!.affinity).toBe(0);
    // 선물·행사·축제로 올라가도 100.
    let high = setFestival(withFamily(base, hi), true);
    high = must(setFamilyPolicy(high, hi.id, { gift: true, event: true }));
    high = settle(high);
    expect(high.family[0]!.affinity).toBe(f.affinityMax);
  });

  it("원한은 친밀 80 이상에서 비틀린 긍지로 바뀌고 소식이 다음 계절에 온다", () => {
    const a = member("finance", { affinity: f.grudge.prideAt - 2, grudge: true });
    let s = withFamily(base, a);
    s = must(setFamilyPolicy(s, a.id, { gift: true, event: false }));
    const arrives = nextClock(s.clock);
    const { news } = settleFamily(s, content, arrives);
    expect(s.family[0]!.affinity).toBe(f.grudge.prideAt + 1);
    expect(s.family[0]!.grudge).toBeUndefined();
    expect(s.family[0]!.twistedPride).toBe(true);
    expect(news).toHaveLength(1);
    expect(news[0]).toMatchObject({ textKey: "news.person.twistedPride", when: arrives });
  });

  it("가문에 없는 사람에게는 방침을 정할 수 없다", () => {
    const r = setFamilyPolicy(base, "nobody", { gift: true, event: false });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toBe("unknownFamilyMember");
  });
});

describe("오라 (작업 지시서 T41)", () => {
  it("한 사람이면 표의 값, 원한이면 페널티 값", () => {
    for (const aura of ["finance", "training", "scouting", "morale", "craft", "command"] as const) {
      expect(familyAuras({ family: [member(aura)] }, content)[aura]).toBeCloseTo(
        f.auras[aura][0],
        10,
      );
      expect(familyAuras({ family: [member(aura, { grudge: true })] }, content)[aura]).toBeCloseTo(
        f.auras[aura][1],
        10,
      );
    }
    expect(familyAuras({ family: [] }, content).finance).toBe(0);
  });

  it("같은 오라 두 번째부터 × 0.5. 원한 없는 사람을 먼저 센다", () => {
    const [good, bad] = f.auras.finance;
    const three = [member("finance"), member("finance"), member("finance")];
    expect(familyAuras({ family: three }, content).finance).toBeCloseTo(good * 2, 10);
    const mixed = [member("finance", { grudge: true }), member("finance")];
    expect(familyAuras({ family: mixed }, content).finance).toBeCloseTo(
      good + bad * f.auraRepeatMult,
      10,
    );
    // 다른 오라는 서로 감쇠하지 않는다.
    const other = familyAuras({ family: [member("finance"), member("craft")] }, content);
    expect(other.finance).toBeCloseTo(good, 10);
    expect(other.craft).toBe(f.auras.craft[0]);
  });
});

describe("오라가 닿는 계산 지점 (작업 지시서 T41)", () => {
  it("재정: 공물 정산의 본거지 수입", () => {
    const home = content.campaign.economy.homeIncome;
    const income = (s: GameState) =>
      endSeason(s, content).log.find((e) => e.kind === "income.home")!.amount;
    expect(income(withFamily(base))).toBe(home);
    expect(income(withFamily(base, member("finance")))).toBe(
      Math.round(home * (1 + f.auras.finance[0])),
    );
    expect(income(withFamily(base, member("finance", { grudge: true })))).toBe(
      Math.round(home * (1 + f.auras.finance[1])),
    );
  });

  it("훈련: 계절 끝 훈련 상승량", () => {
    const prep = (s: GameState) => {
      const next = structuredClone(s);
      const u = next.player.units[0]!;
      // 합동 훈련은 같은 레인의 짝이 있어야 들으므로(Q-010 C) 혼자 크는 대형 훈련으로 잰다.
      u.drill = "formation";
      u.cohesion = 0;
      return next;
    };
    const gain = (s: GameState) => endSeason(s, content).player.units[0]!.cohesion;
    const plain = gain(prep(withFamily(base)));
    const boosted = gain(prep(withFamily(base, member("training"))));
    expect(plain).toBeGreaterThan(0);
    expect(boosted / plain).toBeCloseTo(1 + f.auras.training[0], 6);
  });

  it("정찰: 발각 확률", () => {
    const b = 0.3;
    const plain = detectChance({ family: [] }, b, "edel", content);
    expect(detectChance({ family: [member("scouting")] }, b, "edel", content)).toBeCloseTo(
      plain + f.auras.scouting[0],
      10,
    );
    expect(
      detectChance({ family: [member("scouting", { grudge: true })] }, b, "edel", content),
    ).toBeCloseTo(plain + f.auras.scouting[1], 10);
  });

  it("장인: 부대 창설 능력", () => {
    const plain = foundAbility(withFamily(base), content);
    expect(foundAbility(withFamily(base, member("craft")), content)).toBe(plain + f.auras.craft[0]);
  });

  /** 성년 공주와 상관없이, 본거지와 이어진 왕국에 원정해 전투 직전까지. */
  function toBattle(s: GameState): GameState {
    const g = atRank(s, "fiend", content);
    const id = Object.keys(g.kingdoms).find((k) => isAdjacent(g, k, content))!;
    const cells = Object.values(g.player.formation.cells) as string[];
    let cur = must(declareExpedition(g, { kind: "kingdom", id }, cells, [], content));
    while (cur.expeditions[0]!.phase !== "battle")
      cur = must(advanceWeek(cur, "continue", content));
    return cur;
  }

  it("사기: 전투 입력의 시작 사기", () => {
    const rank = currentRank(atRank(base, "fiend", content), content).moraleBonus;
    const plain = startExpeditionBattle(toBattle(withFamily(base)), content);
    const boosted = startExpeditionBattle(toBattle(withFamily(base, member("morale"))), content);
    expect(plain.input.a.units.every((u) => (u.rankBonus ?? 0) === rank)).toBe(true);
    expect(boosted.input.a.units.every((u) => u.rankBonus === rank + f.auras.morale[0])).toBe(true);
    // 적에게는 붙지 않는다.
    expect(boosted.input.b.units.every((u) => u.rankBonus === undefined)).toBe(true);
  });

  it("지휘: 승리한 출전 부대의 연대 상승", () => {
    const won: BattleResult = {
      winner: "a" as Side,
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
    const delta = (s: GameState) => {
      const cur = toBattle(s);
      const id = cur.expeditions[0]!.units[0]!;
      const before = cur.player.units.find((u) => u.id === id)!.cohesion;
      const after = must(resolveExpeditionBattle(cur, won, content));
      return after.player.units.find((u) => u.id === id)!.cohesion - before;
    };
    const plain = delta(withFamily(base));
    expect(plain).toBe(content.campaign.battleAftermath.winCoh);
    expect(delta(withFamily(base, member("command")))).toBe(plain + f.auras.command[0]);
  });
});

/** 2026-12-07 개정(작업 지시서 M1): 공동 행사의 비용과 정치 효과. 기획서 15.4절. */
describe("공동 행사의 비용과 정치 효과 (작업 지시서 M1)", () => {
  const evt = f.event;

  function vassal(s: GameState, id: string, unrest = 40): GameState {
    const next = structuredClone(s);
    next.territories[id] = {
      kingdomId: id,
      status: "vassal",
      since: { ...next.clock },
      unrest,
      tax: content.campaign.conquest.vassalTax,
      garrison: [],
    };
    return next;
  }

  function report(s: GameState, id: string, level: IntelReport["level"]): GameState {
    const next = structuredClone(s);
    next.intel[id] = {
      kingdomId: id,
      level,
      takenAt: { ...next.clock },
      takenLevel: level,
      detected: false,
      snapshot: {} as IntelReport["snapshot"],
    };
    return next;
  }

  it("데이터: 비용 5, 친밀 +3, 속국 불만 -4", () => {
    expect(evt).toEqual({ cost: 5, gain: 3, unrest: -4 });
    expect(base.kingdoms.edel).toBeDefined();
  });

  it("공물이 넉넉하면 행사 비용을 내고 장부에 남긴다", () => {
    const a = member("finance", { affinity: 50 });
    let s = withFamily(base, a);
    s = must(setFamilyPolicy(s, a.id, { gift: false, event: true }));
    const before = s.tribute;
    s = settle(s);
    expect(s.family[0]!.affinity).toBe(50 + evt.gain);
    expect(s.tribute).toBe(before - evt.cost);
    expect(s.log.at(-1)).toMatchObject({ kind: "family.event", amount: -evt.cost });
  });

  it("공물이 모자라면 행사가 열리지 않고 머무름, 정치 효과도 없다", () => {
    const a = member("finance", { affinity: 50 });
    let s = withFamily(base, a);
    s = must(setFamilyPolicy(s, a.id, { gift: false, event: true }));
    s.tribute = evt.cost - 1;
    const r = settleFamily(s, content, nextClock(s.clock));
    expect(s.family[0]!.affinity).toBe(50 + f.stay);
    expect(s.tribute).toBe(evt.cost - 1);
    expect(r.eventKingdoms).toEqual([]);
  });

  it("선물과 행사를 함께 걸면 선물을 먼저 낸다", () => {
    const a = member("finance", { affinity: 50 });
    let s = withFamily(base, a);
    s = must(setFamilyPolicy(s, a.id, { gift: true, event: true }));
    s.tribute = f.gift.cost + evt.cost - 1;
    s = settle(s);
    expect(s.family[0]!.affinity).toBe(50 + f.gift.gain);
    expect(s.tribute).toBe(evt.cost - 1);
  });

  it("원한이면 친밀은 절반(+1.5), 정치 효과는 그대로", () => {
    const a = member("finance", { affinity: 50, grudge: true });
    let s = withFamily(vassal(base, "edel"), a);
    s = must(setFamilyPolicy(s, a.id, { gift: false, event: true }));
    const r = settleFamily(s, content, nextClock(s.clock));
    expect(s.family[0]!.affinity).toBe(50 + evt.gain * f.grudge.mult);
    expect(evt.gain * f.grudge.mult).toBe(1.5);
    expect(r.eventKingdoms).toEqual(["edel"]);
  });

  it("속국 출신: 그 계절 불만 요인에 -4가 붙는다", () => {
    const a = member("finance", { affinity: 50 });
    let s = withFamily(vassal(base, "edel"), a);
    s = must(setFamilyPolicy(s, a.id, { gift: false, event: true }));
    const plain = endSeason(withFamily(vassal(base, "edel"), a), content);
    const held = endSeason(s, content);
    expect(held.territories.edel!.unrest! - plain.territories.edel!.unrest!).toBe(evt.unrest);
    // 화면의 전망도 같은 요인을 보인다.
    expect(unrestOutlook(s, "edel", content).factors).toContainEqual({
      kind: "familyEvent",
      amount: evt.unrest,
    });
    expect(unrestFactors(s, "edel", content).some((x) => x.kind === "familyEvent")).toBe(false);
  });

  it("독립국 출신: 그 계절 리포트 등급이 내려가지 않는다", () => {
    const a = member("finance", { affinity: 50 });
    const start = report(withFamily(base, a), "edel", 3);
    const held = must(setFamilyPolicy(start, a.id, { gift: false, event: true }));
    expect(endSeason(start, content).intel.edel!.level).toBe(
      3 - content.campaign.intel.seasonDecay,
    );
    expect(endSeason(held, content).intel.edel!.level).toBe(3);
  });

  it("첫 볼모(성채 출신)와 멸망한 나라 출신은 정치 효과가 없다", () => {
    const keep = member("finance", { affinity: 50, kingdomId: KEEP_ID });
    const ruinedFrom = member("craft", { affinity: 50, kingdomId: "edel" });
    let s = withFamily(base, keep, ruinedFrom);
    s.territories.edel = {
      kingdomId: "edel",
      status: "ruined",
      since: { ...s.clock },
      garrison: [],
    };
    s = must(setFamilyPolicy(s, keep.id, { gift: false, event: true }));
    s = must(setFamilyPolicy(s, ruinedFrom.id, { gift: false, event: true }));
    expect(plannedEventKingdoms(s)).toEqual([]);
    const r = settleFamily(s, content, nextClock(s.clock));
    expect(r.eventKingdoms).toEqual([]);
    // 친밀은 오른다.
    expect(s.family.map((m) => m.affinity)).toEqual([50 + evt.gain, 50 + evt.gain]);
  });

  it("같은 나라 출신이 둘이어도 정치 효과는 한 번", () => {
    const a = member("finance", { affinity: 50 });
    const b = member("craft", { affinity: 50 });
    let s = withFamily(vassal(base, "edel"), a, b);
    s = must(setFamilyPolicy(s, a.id, { gift: false, event: true }));
    s = must(setFamilyPolicy(s, b.id, { gift: false, event: true }));
    expect(settleFamily(structuredClone(s), content, nextClock(s.clock)).eventKingdoms).toEqual([
      "edel",
    ]);
    const factors = unrestOutlook(s, "edel", content).factors.filter(
      (x) => x.kind === "familyEvent",
    );
    expect(factors).toHaveLength(1);
  });

  it("군주가 원정 중이면 행사도 비용도 정치 효과도 없다", () => {
    const a = member("finance", { affinity: 50 });
    let s = withFamily(vassal(base, "edel"), a);
    s = must(setFamilyPolicy(s, a.id, { gift: false, event: true }));
    s.expeditions = [{} as Expedition];
    expect(plannedEventKingdoms(s)).toEqual([]);
    expect(plannedFamilyCosts(s, content).event).toBe(0);
    const before = s.tribute;
    const r = settleFamily(s, content, nextClock(s.clock));
    expect(r.eventKingdoms).toEqual([]);
    expect(s.tribute).toBe(before);
  });

  it("예정 비용: 선물, 행사, 축제", () => {
    const a = member("finance", { affinity: 50 });
    const b = member("craft", { affinity: 50 });
    let s = withFamily(base, a, b);
    s = must(setFamilyPolicy(s, a.id, { gift: true, event: true }));
    s = must(setFamilyPolicy(s, b.id, { gift: false, event: true }));
    s = setFestival(s, true);
    expect(plannedFamilyCosts(s, content)).toEqual({
      gift: f.gift.cost,
      event: 2 * evt.cost,
      festival: f.festival.cost,
    });
  });
});

describe("계절 끝 친밀 전망 (가문 화면 행동 단추)", () => {
  it("사람마다 정산과 같은 값을 내고, 원래 상태는 바꾸지 않는다", () => {
    const a = member("finance", { affinity: 40 });
    const b = member("training", { affinity: 30, grudge: true });
    const c = member("scouting", { affinity: 20 });
    a.policy = { gift: true, event: true };
    b.policy = { gift: true, event: false };
    let s = withFamily(base, a, b, c);
    s = setFestival(s, true);
    const before = structuredClone(s);
    const fc = affinityForecast(s, content);
    expect(s).toEqual(before);
    const settled = settle(s);
    for (const m of settled.family) expect(fc[m.id]).toBe(m.affinity);
    expect(fc[a.id]).toBe(40 + f.gift.gain + f.event.gain + f.festival.gain);
    expect(fc[b.id]).toBe(30 + f.gift.gain * f.grudge.mult + f.festival.gain);
    expect(fc[c.id]).toBe(20 + f.stay + f.festival.gain);
  });

  it("행동별 친밀 상승은 원한 배수를 곱한다(전망과 같은 값)", () => {
    const a = member("finance", { affinity: 40 });
    const b = member("training", { affinity: 30, grudge: true });
    const s = withFamily(base, a, b);
    expect(actGains(s, s.family[0]!, content)).toEqual({ gift: f.gift.gain, event: f.event.gain });
    const g = actGains(s, s.family[1]!, content);
    expect(g).toEqual({ gift: f.gift.gain * f.grudge.mult, event: f.event.gain * f.grudge.mult });
    s.family[1]!.policy = { gift: true, event: true };
    expect(affinityForecast(s, content)[b.id]).toBe(30 + g.gift + g.event);
  });

  it("방치로 깎이는 계절을 미리 안다. 떠나기 전에도 물을 수 있다(T183)", () => {
    const s = withFamily(base, member("finance", { affinity: 40 }));
    const exp = [{} as GameState["expeditions"][number]];
    for (let past = 0; past < f.neglectSeasons + 1; past += 1) {
      const home = { ...structuredClone(s), ...(past > 0 ? { awaySeasons: past } : {}) };
      const away = { ...home, expeditions: exp };
      const drop = affinityForecast(away, content)[s.family[0]!.id]! - (40 + f.stay);
      const want = past + 1 >= f.neglectSeasons ? past + 1 : undefined;
      expect(neglectStreak(away, content)).toBe(want);
      expect(neglectStreak(home, content, true)).toBe(want);
      expect(neglectStreak(home, content)).toBeUndefined();
      expect(drop).toBe(want === undefined ? 0 : f.neglect);
      expect(neglectStreak({ ...away, family: [] }, content)).toBeUndefined();
    }
  });

  it("공물이 모자라도 걸어 둔 행동을 센다(전망)", () => {
    const a = member("finance", { affinity: 40 });
    a.policy = { gift: true, event: false };
    const s = withFamily(base, a);
    s.tribute = 0;
    expect(affinityForecast(s, content)[a.id]).toBe(40 + f.gift.gain);
  });
});
