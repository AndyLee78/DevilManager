import { describe, expect, it } from "vitest";
import {
  allianceBlock,
  allianceChance,
  allianceGift,
  breakAlliance,
  breakBlock,
  distrustLeft,
  envoys,
  freeCaptives,
  matches,
  weddingBlock,
  yearsAbroad,
} from "@game/alliance";
import { loadContent } from "@content/load";
import { createRng } from "@engine/rng";
import { coalitionChance, springCoalition } from "@game/coalition";
import { conquer } from "@game/conquest";
import { endingSummary, settleEnding } from "@game/ending";
import { declareExpedition, defaultSortie } from "@game/expedition";
import { finaleBlocked, independentKingdoms, isFinale } from "@game/finale";
import { mapView } from "@game/forecast";
import { hostageMode } from "@game/hostage";
import { decayReport } from "@game/intel";
import { atRank, rankUnlocks } from "@game/levels";
import { rollMarket } from "@game/market";
import { assignPortraits } from "@game/portraits";
import type { Result } from "@game/result";
import { parseSave, serializeGame } from "@game/save";
import { applyDecision, endSeason } from "@game/season";
import { bordersUs, isAdjacent } from "@game/territory";
import type { Expedition, GameState } from "@game/types";
import { borderBattles, kingdomMarket } from "@game/world";
import { allianceReady, seen } from "../helpers/alliance";

/** T148: 외교 혼인과 동맹. 기획서 17.3절, 21장. */

const content = loadContent();
const a = content.campaign.alliance;
const ready = () => allianceReady(content);

function must<T>(r: Result<T>): T {
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

function wed(s: GameState, kingdomId: string, generalId: string, royalId: string): GameState {
  return must(applyDecision(s, { kind: "alliance", kingdomId, generalId, royalId }, content));
}

function allied() {
  const { s, id, envoy, spouse } = ready();
  return { before: s, s: wed(s, id, envoy.id, spouse.id), id, envoy, spouse };
}

/** 이 나라들만 독립국으로 남긴다. 나머지는 속국이다. */
function leaveOnly(s: GameState, ids: readonly string[]): void {
  s.territories = {};
  for (const k of content.kingdoms) {
    if (ids.includes(k.id)) continue;
    s.territories[k.id] = {
      kingdomId: k.id,
      status: "vassal",
      since: { ...s.clock },
      garrison: [],
      unrest: 0,
    };
  }
}

function marching(targetId: string, phase: Expedition["phase"] = "march"): Expedition {
  return {
    targetKind: "kingdom",
    targetId,
    units: [],
    reserves: [],
    phase,
    weeksLeftInPhase: 1,
    path: ["home", targetId],
    crossedSeason: false,
    weeksOut: 0,
    formation: { cells: {}, reserves: [] },
    home: false,
  };
}

describe("외교 혼인의 조건 (T148, Q-094·Q-095)", () => {
  it("조건을 채우면 청할 수 있고, 하나라도 빠지면 까닭을 알린다", () => {
    const { s, id, envoy, spouse } = ready();
    expect(weddingBlock(s, id, envoy.id, spouse.id, content)).toBeUndefined();
    const why = (change: (x: GameState) => void, k = id) => {
      const x = structuredClone(s);
      change(x);
      return allianceBlock(x, k, content);
    };
    expect(allianceBlock(atRank(s, "demon", content), id, content)).toBe("allianceRank");
    expect(why((x) => (x.lord.threat = 39))).toBeUndefined();
    expect(why((x) => (x.lord.threat = 40))).toBe("allianceThreat");
    expect(why((x) => (x.intel[id]!.level = 1))).toBe("courtshipIntel");
    expect(why((x) => (x.tribute = allianceGift(id, content)! - 1))).toBe("notEnoughTribute");
    expect(why((x) => x.expeditions.push(marching(id)))).toBe("courtshipAtWar");
    expect(why((x) => leaveOnly(x, []))).toBe("ownTerritory");
    expect(why((x) => (x.occupied = { [id]: "other" }))).toBe("occupiedLand");
    const major = content.kingdoms.find((k) => k.size === "major")!.id;
    expect(allianceBlock(s, major, content)).toBe("allianceMajor");
  });

  it("연합군에 든 나라와는 맺지 못한다. 끝난 원정은 막지 않는다", () => {
    const { s, id } = ready();
    s.expeditions.push(marching(id, "done"));
    expect(allianceBlock(s, id, content)).toBeUndefined();
    s.coalition = {
      members: [id],
      target: "x",
      phase: "declared",
      declaredAt: { ...s.clock },
      tactic: "bulwark",
    };
    expect(allianceBlock(s, id, content)).toBe("allianceCoalition");
  });

  it("충성이 모자란 왕자, 제 나라, 원정 중인 장군, 다른 장군은 보내지 못한다", () => {
    const { s, id, envoy, spouse } = ready();
    const blockOf = (x: GameState, k = id) =>
      envoys(x, k, content).find((e) => e.general.id === envoy.id)?.block;
    expect(envoys(s, id, content).map((e) => e.general.id)).toEqual([envoy.id]);
    expect(blockOf(s, envoy.homeland!)).toBe("envoyKin");
    const low = structuredClone(s);
    low.player.generals.find((g) => g.id === envoy.id)!.loyalty = a.minLoyalty - 1;
    expect(blockOf(low)).toBe("envoyLoyalty");
    expect(weddingBlock(low, id, envoy.id, spouse.id, content)).toBe("envoyLoyalty");
    const away = structuredClone(s);
    const unit = away.player.units[0]!;
    unit.generalId = envoy.id;
    away.expeditions.push({ ...marching("elsewhere"), units: [unit.id] });
    expect(blockOf(away)).toBe("unitAway");
    const retainer = s.player.generals.find((g) => g.origin === "retainer")!;
    expect(weddingBlock(s, id, retainer.id, spouse.id, content)).toBe("unknownGeneral");
  });

  it("왕자는 공주와, 딸은 왕자와 짝이 된다. 어머니의 나라는 피가 이어져 안 된다", () => {
    const { s, id, envoy } = ready();
    expect(matches(s, id, envoy).every((r) => r.sex === "f")).toBe(true);
    const child = { ...structuredClone(envoy), id: "mom-c1", origin: "family" as const };
    delete child.homeland;
    delete child.loyalty;
    const girl = { ...child, sex: "f" as const };
    expect(matches(s, id, girl).length).toBeGreaterThan(0);
    expect(matches(s, id, girl).every((r) => r.sex === "m")).toBe(true);
    // 성별을 모르는 옛 자식은 가리지 않는다.
    expect(new Set(matches(s, id, child).map((r) => r.sex))).toEqual(new Set(["m", "f"]));
    s.player.generals.push(girl);
    s.family.push({
      id: "mom",
      kingdomId: id,
      age: 40,
      profile: s.kingdoms[id]!.royals.find((r) => r.profile !== undefined)!.profile!,
      affinity: 50,
      joinedBy: "courtship",
      joinedAt: { ...s.clock },
    });
    expect(envoys(s, id, content).find((e) => e.general.id === "mom-c1")?.block).toBe("envoyKin");
    s.family[s.family.length - 1]!.kingdomId = "elsewhere";
    expect(envoys(s, id, content).find((e) => e.general.id === "mom-c1")?.block).toBeUndefined();
  });
});

describe("성사와 거절", () => {
  it("성사: 큰 결정, 예물, 위협도, 명부, 연대기, 소식", () => {
    const { s, id, envoy, spouse } = ready();
    s.player.units[0]!.generalId = envoy.id;
    const next = wed(s, id, envoy.id, spouse.id);
    expect(next.decisionsLeft).toBe(s.decisionsLeft - 1);
    expect(next.tribute).toBe(s.tribute - allianceGift(id, content)!);
    expect(next.log.at(-1)).toMatchObject({ kind: "alliance.gift" });
    expect(next.lord.threat).toBe(s.lord.threat - a.threat);
    expect(next.player.generals.some((g) => g.id === envoy.id)).toBe(false);
    expect(next.player.units.some((u) => u.generalId === envoy.id)).toBe(false);
    expect(next.kingdoms[id]!.royals.some((r) => r.id === spouse.id)).toBe(false);
    expect(next.alliance).toMatchObject({
      kingdomId: id,
      person: { id: envoy.id, name: envoy.name },
      spouse: { id: spouse.id, name: spouse.profile!.name },
      since: s.clock,
    });
    expect(next.chronicle.events.at(-1)).toMatchObject({ kind: "allied", place: id });
    expect(next.news.some((n) => n.textKey === "news.person.allianceMade")).toBe(true);
    // 떠난 장군은 쓰러진 것으로 남지 않는다.
    expect(next.chronicle.tenures.some((x) => x.end === "fell")).toBe(false);
    // 게임의 난수는 그대로다.
    expect(next.rngState).toEqual(s.rngState);
    expect(allianceBlock(next, id, content)).toBe("allianceBusy");
  });

  it("위협도는 가진 땅의 바닥 아래로 내려가지 않는다", () => {
    const { s, id, envoy, spouse } = ready();
    const lands = content.kingdoms
      .filter((k) => k.id !== id && k.id !== envoy.homeland)
      .slice(0, 5);
    for (const k of lands) {
      s.territories[k.id] = { kingdomId: k.id, status: "ruined", since: s.clock, garrison: [] };
    }
    const floor = lands.length * content.campaign.threat.floor.ruin;
    s.lord.threat = floor + 3;
    expect(wed(s, id, envoy.id, spouse.id).lord.threat).toBe(floor);
  });

  it("하던 구애의 상대를 짝으로 보내면 구애가 끝난다", () => {
    const { s, id, envoy, spouse } = ready();
    const courting = must(
      applyDecision(s, { kind: "courtship", kingdomId: id, royalId: spouse.id }, content),
    );
    expect(wed(courting, id, envoy.id, spouse.id).courtship).toBeNull();
  });

  it("동맹을 깬 뒤에는 절반만 응한다. 거절하면 큰 결정만 쓴다", () => {
    const { s, id, envoy, spouse } = ready();
    expect(allianceChance(s, content)).toBe(1);
    s.allianceBroken = { kingdomId: "elsewhere", at: { ...s.clock } };
    expect(allianceChance(s, content)).toBe(a.breakMult);
    let made = 0;
    let refused: GameState | undefined;
    const n = 200;
    for (let seed = 1; seed <= n; seed += 1) {
      const x = { ...s, rngState: createRng(seed).getState() };
      const r = wed(x, id, envoy.id, spouse.id);
      if (r.alliance === undefined) refused = r;
      else made += 1;
    }
    expect(made / n).toBeGreaterThan(0.38);
    expect(made / n).toBeLessThan(0.62);
    expect(refused).toMatchObject({
      tribute: s.tribute,
      decisionsLeft: s.decisionsLeft - 1,
      lord: { threat: s.lord.threat },
    });
    expect(refused!.player.generals.some((g) => g.id === envoy.id)).toBe(true);
    expect(refused!.news.some((x) => x.textKey === "news.person.allianceRefused")).toBe(true);
  });
});

describe("동맹의 효과", () => {
  it("서로 전쟁하지 않는다: 선포할 수 없고 지도가 까닭을 보인다. 볼모도 요구하지 않는다", () => {
    const { s, id } = allied();
    const sortie = defaultSortie(s, content)!;
    const r = declareExpedition(s, { kind: "kingdom", id }, sortie.units, sortie.reserves, content);
    expect(r).toEqual({ ok: false, error: "alliedKingdom" });
    const node = mapView(s, content).nodes.find((n) => n.id === id)!;
    expect(node).toMatchObject({ ally: true, locked: "alliedKingdom" });
    expect(isAdjacent(s, id, content)).toBe(false);
    s.expeditions.push({ ...marching(id, "done"), reparation: 50 });
    expect(hostageMode(s, id, content)).toBeUndefined();
  });

  it("연합군에 들지 않는다", () => {
    const { s, id } = allied();
    const others = content.kingdoms
      .filter((k) => k.id !== id)
      .slice(0, 3)
      .map((k) => k.id);
    leaveOnly(s, [id, ...others]);
    s.lord.threat = 100;
    s.clock = { ...s.clock, season: 0 };
    let formed = 0;
    for (let seed = 1; seed <= 60; seed += 1) {
      const x = structuredClone(s);
      x.rngState = createRng(seed).getState();
      springCoalition(x, content);
      if (x.coalition === undefined) continue;
      formed += 1;
      expect(x.coalition.members).not.toContain(id);
    }
    expect(formed).toBeGreaterThan(10);
    // 동맹을 빼고 독립국이 하나면 연합이 생기지 않는다.
    leaveOnly(s, [id, others[0]!]);
    expect(coalitionChance(s, content)).toBe(0);
  });

  it("정보 등급이 2 아래로 떨어지지 않는다. 다른 나라는 떨어진다", () => {
    const { s, id } = allied();
    const other = content.kingdoms.find((k) => k.id !== id)!.id;
    seen(s, other, 4, content);
    for (const k of [id, other]) decayReport(s, k, 4, content);
    expect(s.intel[id]!.level).toBe(a.intelFloor);
    expect(s.intel[other]!.level).toBe(0);
  });

  it("시장에 그 나라 매물이 늘 있고, 내놓은 부대가 먼저 나오며, 다른 왕국이 사 가지 않는다", () => {
    const { s, id } = allied();
    for (let seed = 1; seed <= 30; seed += 1) {
      s.rngState = createRng(seed).getState();
      s.market.disbanded = [];
      rollMarket(s, content);
      expect(s.market.listings.some((l) => l.kingdomId === id)).toBe(true);
    }
    const unit = structuredClone(s.player.units[0]!);
    const sold = (kingdomId: string, n: number) => ({
      id: `sold-${kingdomId}-${n}`,
      kingdomId,
      culture: content.kingdoms.find((k) => k.id === kingdomId)!.cultures[0]!,
      source: "sold" as const,
      unit: { ...structuredClone(unit), id: `sold-${kingdomId}-${n}` },
    });
    const other = content.kingdoms.find((k) => k.id !== id)!.id;
    s.market.disbanded = [...Array.from({ length: 9 }, (_, n) => sold(other, n)), sold(id, 0)];
    rollMarket(s, content);
    expect(s.market.listings[0]!.id).toBe(`sold-${id}-0`);
    // 다른 왕국은 동맹국의 매물을 사지 않는다.
    let bought = 0;
    for (let seed = 1; seed <= 20; seed += 1) {
      const x = structuredClone(s);
      x.market.listings = content.troops.flatMap((tr, n) =>
        [id, other].map((k) => {
          const l = sold(k, 100 + n);
          return { ...l, unit: { ...l.unit, troop: tr.id } };
        }),
      );
      kingdomMarket(x, content, createRng(seed), x.clock);
      const left = x.market.listings;
      expect(left.filter((l) => l.kingdomId === id)).toHaveLength(content.troops.length);
      bought += content.troops.length - left.filter((l) => l.kingdomId === other).length;
    }
    expect(bought).toBeGreaterThan(0);
  });
});

describe("이미 있던 일과 만날 때", () => {
  it("동맹국도 이웃과 국경에서 싸운다. 우리는 끌려가지 않는다", () => {
    const { s, id } = allied();
    let fought = 0;
    for (let seed = 1; seed <= 20; seed += 1) {
      const x = structuredClone(s);
      const news = borderBattles(x, content, createRng(seed));
      if (news.some((n) => n.params.kingdom === id || n.params.other === id)) fought += 1;
      expect(x.expeditions).toEqual(s.expeditions);
      expect(x.player).toEqual(s.player);
      expect(x.alliance).toEqual(s.alliance);
    }
    expect(fought).toBeGreaterThan(0);
  });

  it("그 나라에서 온 용병은 동맹을 맺거나 깨도 계약대로 남는다", () => {
    const { s, id, envoy, spouse } = ready();
    const merc = { fee: 5, seasons: 3, seasonsLeft: 3, kingdomId: id };
    s.player.units[0]!.mercenary = merc;
    const made = wed(s, id, envoy.id, spouse.id);
    expect(made.player.units[0]!.mercenary).toEqual(merc);
    expect(must(breakAlliance(made, content)).player.units[0]!.mercenary).toEqual(merc);
    expect(bordersUs(made, id, content)).toBe(bordersUs(s, id, content));
  });

  it("다른 나라로 나간 원정은 그대로 간다", () => {
    const { s, id, envoy, spouse } = ready();
    const other = content.kingdoms.find((k) => k.id !== id)!.id;
    s.expeditions.push(marching(other));
    expect(wed(s, id, envoy.id, spouse.id).expeditions).toEqual(s.expeditions);
  });

  it("계절과 해를 넘겨도 이어지고, 보낸 사람도 나이를 먹는다", () => {
    let { s } = allied();
    const age = s.alliance!.person.age;
    const from = s.alliance!.since;
    for (let i = 0; i < 4; i += 1) s = endSeason(s, content);
    expect(s.alliance!.person.age).toBe(age + 1);
    expect(yearsAbroad(s.alliance!, s.clock)).toBe(1);
    expect(s.alliance!.since).toEqual(from);
    const again = parseSave(serializeGame(s), content);
    expect(must(again)).toEqual(s);
  });
});

describe("초상", () => {
  it("보낸 사람과 볼모의 얼굴은 남고, 새로 온 왕자에게 주지 않는다", () => {
    const { s, id, envoy, spouse } = ready();
    assignPortraits(s, content);
    const next = wed(s, id, envoy.id, spouse.id);
    const face = next.alliance!.person.portraitId;
    expect(face).toBeDefined();
    const captive = structuredClone(next);
    captive.captives = [{ kingdomId: id, person: captive.alliance!.person }];
    delete captive.alliance;
    for (const x of [next, captive]) {
      // 왕자 초상보다 많은 왕자를 부르기 전까지는 겹치지 않는다.
      const pool = content.portraits.filter((p) => p.pool === "prince").length;
      for (const k of Object.values(x.kingdoms)) k.royals = [];
      x.player.generals = Array.from({ length: pool - 1 }, (_, n) => {
        const g = { ...structuredClone(envoy), id: `new-${n}` };
        delete g.portraitId;
        return g;
      });
      assignPortraits(x, content);
      expect(x.player.generals.map((g) => g.portraitId)).not.toContain(face);
    }
  });
});

describe("파기", () => {
  it("위협도가 오르고, 다른 나라는 5년 동안 절반만 응하며, 그 나라는 응하지 않는다", () => {
    const { s, id } = allied();
    const next = must(breakAlliance(s, content));
    expect(next.alliance).toBeUndefined();
    expect(next.lord.threat).toBe(s.lord.threat + a.breakThreat);
    expect(next.decisionsLeft).toBe(s.decisionsLeft);
    expect(distrustLeft(next, content)).toBe(a.breakYears * 4);
    next.lord.threat = 0;
    expect(allianceBlock(next, id, content)).toBe("allianceBetrayed");
    next.clock.year += a.breakYears;
    expect(distrustLeft(next, content)).toBe(0);
    expect(allianceChance(next, content)).toBe(1);
    expect(allianceBlock(next, id, content)).toBeUndefined();
    expect(breakAlliance(next, content)).toEqual({ ok: false, error: "noAlliance" });
  });

  it("보낸 사람은 볼모로 잡히거나 죽는다. 볼모는 그 나라를 점령하면 돌아온다", () => {
    const { s, id, envoy } = allied();
    let held: GameState | undefined;
    let dead = 0;
    const n = 200;
    for (let seed = 1; seed <= n; seed += 1) {
      const x = must(breakAlliance({ ...s, rngState: createRng(seed).getState() }, content));
      expect(x.player.generals.some((g) => g.id === envoy.id)).toBe(false);
      if (x.captives === undefined) {
        dead += 1;
        expect(x.news.some((k) => k.textKey === "news.war.allianceDead")).toBe(true);
      } else held = x;
    }
    expect(dead / n).toBeGreaterThan(0.38);
    expect(dead / n).toBeLessThan(0.62);
    expect(held!.captives).toMatchObject([{ kingdomId: id, person: { id: envoy.id } }]);
    const other = structuredClone(held!);
    freeCaptives(other, "elsewhere");
    expect(other).toEqual(held);
    held!.expeditions.push(marching(id, "conquest"));
    for (const choice of ["ruin", "vassal"] as const) {
      const won = must(conquer(held!, choice, content));
      expect(won.captives).toBeUndefined();
      expect(won.player.generals.find((g) => g.id === envoy.id)).toMatchObject({
        origin: "prince",
        loyalty: 60,
      });
      expect(won.news.some((k) => k.textKey === "news.person.captiveFreed")).toBe(true);
    }
  });

  it("깨면 그 나라를 칠 수 있고, 하던 구애는 끝난다", () => {
    const { s, id } = allied();
    s.courtship = {
      kingdomId: id,
      royalId: "someone",
      progress: 1,
      need: 4,
      gift: 20,
      missed: 0,
      vassal: false,
      startedAt: { ...s.clock },
    };
    const next = must(breakAlliance(s, content));
    expect(next.courtship).toBeNull();
    expect(independentKingdoms(next, content)).toContain(id);
    expect(mapView(next, content).nodes.find((n) => n.id === id)!.locked).not.toBe("alliedKingdom");
  });

  it("먼저 치를 방어전이 있으면 깨지 못한다", () => {
    const { s } = allied();
    s.rebellions = [{ kingdomId: "x", formation: null }];
    expect(breakBlock(s, content)).toBe("rebellionPending");
  });
});

describe("최종전 (기획서 21장)", () => {
  const others = (id: string) => content.kingdoms.filter((k) => k.id !== id).map((k) => k.id);

  it("동맹국은 남은 독립 왕국으로 세지 않는다. 동맹을 남기고 끝낼 수 있다", () => {
    const { s, id } = allied();
    const [last] = others(id);
    leaveOnly(s, [id, last!]);
    expect(independentKingdoms(s, content)).toEqual([last]);
    expect(finaleBlocked(s, last!, content)).toBe(true);
    const lord = atRank(s, "overlord", content);
    expect(isFinale(lord, last!, content)).toBe(true);
    lord.territories[last!] = {
      kingdomId: last!,
      status: "ruined",
      since: { ...lord.clock },
      garrison: [],
    };
    settleEnding(lord, last!, content);
    expect(lord.ending).toMatchObject({ kingdomId: last });
    expect(endingSummary(lord)!.ally).toBe(id);
  });

  it("마지막으로 남을 나라와는 맺지 못한다. 원정이 나간 나라는 남은 수에서 뺀다", () => {
    const { s, id } = ready();
    const [x, y] = others(id);
    leaveOnly(s, [id]);
    expect(allianceBlock(s, id, content)).toBe("allianceLast");
    leaveOnly(s, [id, x!]);
    expect(allianceBlock(s, id, content)).not.toBe("allianceLast");
    s.expeditions = [marching(x!)];
    expect(allianceBlock(s, id, content)).toBe("allianceLast");
    leaveOnly(s, [id, x!, y!]);
    expect(allianceBlock(s, id, content)).not.toBe("allianceLast");
  });

  it("마지막 왕국을 치러 나간 동안에는 동맹을 깨지 못한다", () => {
    const { s, id } = allied();
    const [last] = others(id);
    leaveOnly(s, [id, last!]);
    const lord = atRank(s, "overlord", content);
    expect(breakBlock(lord, content)).toBeUndefined();
    lord.expeditions = [marching(last!)];
    expect(breakBlock(lord, content)).toBe("allianceFinaleOut");
  });

  it("상급 악마가 될 때 열린 것으로 알린다", () => {
    const at = (from: "demon" | "archdemon", to: "archdemon" | "greatDemon") =>
      rankUnlocks(from, to, "ember", content).some((u) => u.kind === "alliance");
    expect(at("demon", "archdemon")).toBe(true);
    expect(at("archdemon", "greatDemon")).toBe(false);
  });
});
