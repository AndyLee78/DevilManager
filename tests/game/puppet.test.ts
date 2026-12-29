import { describe, expect, it } from "vitest";
import { breakAlliance, canClaim, claimant } from "@game/alliance";
import { loadContent } from "@content/load";
import { createRng } from "@engine/rng";
import { conquer, conquestChoices, conquestNetIncome, conquestPreview } from "@game/conquest";
import { conquestOutlook } from "@game/conquestOutlook";
import { endingSummary, settleEnding } from "@game/ending";
import { mapView } from "@game/forecast";
import { atRank } from "@game/levels";
import { assignPortraits } from "@game/portraits";
import type { Result } from "@game/result";
import { yearlyRoyals } from "@game/royals";
import { parseSave, serializeGame } from "@game/save";
import { applyDecision } from "@game/season";
import { taxRates, territoryIncome, territoryKind } from "@game/territory";
import { threatFloor } from "@game/threat";
import type { Expedition, GameState, Season } from "@game/types";
import { independence, setVassalTax, unrestFactors } from "@game/vassal";
import { allianceReady } from "../helpers/alliance";

/** T149: 괴뢰 왕조. 기획서 17.3절, 18장, Q-093·Q-096. */

const content = loadContent();
const c = content.campaign.conquest;

function must<T>(r: Result<T>): T {
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

function siegeWon(targetId: string): Expedition {
  return {
    targetKind: "kingdom",
    targetId,
    units: [],
    reserves: [],
    phase: "conquest",
    weeksLeftInPhase: 0,
    path: ["home", targetId],
    crossedSeason: false,
    weeksOut: 1,
    formation: { cells: {}, reserves: [] },
    home: false,
  };
}

/** 보낸 사람이 그만큼 산 동맹. */
function allied(seasons: number) {
  const { s, id, envoy, spouse } = allianceReady(content);
  assignPortraits(s, content);
  const made = must(
    applyDecision(
      s,
      { kind: "alliance", kingdomId: id, generalId: envoy.id, royalId: spouse.id },
      content,
    ),
  );
  const at = made.clock.year * 4 + made.clock.season + seasons;
  made.clock = { year: Math.floor(at / 4), season: (at % 4) as Season, week: 0 };
  return { s: made, id, envoy };
}

/** 왕좌를 요구하며 깨고, 그 나라의 공성에서 막 이긴 판. */
function claimed() {
  const { s, id, envoy } = allied(c.puppet.years * 4);
  const next = must(breakAlliance(s, content));
  next.expeditions = [siegeWon(id)];
  return { s: next, id, envoy };
}

describe("왕좌를 요구하며 깬다 (T149)", () => {
  it("햇수를 채우면 늘 살아남아 왕좌를 요구한다. 위협도의 벌은 그대로다", () => {
    const { s, id, envoy } = allied(c.puppet.years * 4);
    expect(canClaim(s, content)).toBe(true);
    for (let seed = 1; seed <= 40; seed += 1) {
      const x = must(breakAlliance({ ...s, rngState: createRng(seed).getState() }, content));
      expect(claimant(x, id)?.id).toBe(envoy.id);
      expect(x.lord.threat).toBe(s.lord.threat + content.campaign.alliance.breakThreat);
      expect(x.news.some((n) => n.textKey === "news.war.allianceClaim")).toBe(true);
    }
  });

  it("깬 뒤에는 보낸 사람의 짝이 구애할 왕족으로 남지 않는다", () => {
    const { s, id } = allied(c.puppet.years * 4);
    const spouse = s.alliance!.spouse.id;
    const seen = (x: GameState) => {
      const snap = x.intel[id]!.snapshot!;
      if (snap.level === 0 || snap.level === 1) throw new Error("no royals");
      return [...snap.adultPrincesses, ...(snap.adultPrinces ?? [])].map((p) => p.royalId);
    };
    expect(seen(s)).toContain(spouse);
    expect(seen(must(breakAlliance(s, content)))).toEqual(seen(s).filter((x) => x !== spouse));
  });

  it("한 계절이라도 모자라거나 한 번 배신한 왕조면 요구하지 못한다", () => {
    const { s, id } = allied(c.puppet.years * 4 - 1);
    expect(canClaim(s, content)).toBe(false);
    let dead = 0;
    for (let seed = 1; seed <= 40; seed += 1) {
      const x = must(breakAlliance({ ...s, rngState: createRng(seed).getState() }, content));
      expect(claimant(x, id)).toBeUndefined();
      if (x.captives === undefined) dead += 1;
      x.expeditions = [siegeWon(id)];
      expect(conquestChoices(x, id)).toEqual(["ruin", "vassal"]);
      expect(conquer(x, "puppet", content)).toEqual({ ok: false, error: "noClaimant" });
    }
    expect(dead).toBeGreaterThan(0);
    const old = allied(c.puppet.years * 4).s;
    old.kingdoms[id]!.betrayed = true;
    expect(canClaim(old, content)).toBe(false);
  });
});

describe("괴뢰 왕조", () => {
  it("요구하는 사람이 있을 때만 고를 수 있고, 그 사람이 왕이 된다", () => {
    const { s, id, envoy } = claimed();
    expect(conquestChoices(s, id)).toEqual(["ruin", "vassal", "puppet"]);
    const steps: string[] = [];
    const next = must(conquer(s, "puppet", content, (step) => steps.push(step)));
    expect(steps).toHaveLength(7);
    const t = next.territories[id]!;
    expect(t).toMatchObject({
      status: "vassal",
      king: { id: envoy.id, name: envoy.name },
      tax: c.puppet.tax,
      unrest: c.vassalStartUnrest,
    });
    expect(territoryKind(t)).toBe("puppet");
    expect(next.captives).toBeUndefined();
    expect(next.player.generals.some((g) => g.id === envoy.id)).toBe(false);
    expect(next.lord.threat).toBe(s.lord.threat + c.threat.puppet);
    // 왕국군과 장군, 왕족은 속국처럼 남는다.
    expect(next.kingdoms[id]!.units).toEqual(s.kingdoms[id]!.units);
    expect(next.kingdoms[id]!.royals).toEqual(s.kingdoms[id]!.royals);
    expect(next.chronicle.events.some((e) => e.kind === "puppet" && e.place === id)).toBe(true);
    expect(next.news.some((n) => n.textKey === "news.person.puppetKing")).toBe(true);
    expect(mapView(next, content).nodes.find((n) => n.id === id)).toMatchObject({
      territory: "vassal",
      puppet: true,
    });
    expect(must(parseSave(serializeGame(next), content))).toEqual(next);
  });

  it("멸망이나 속국을 고르면 그 사람은 장군으로 돌아온다", () => {
    for (const choice of ["ruin", "vassal"] as const) {
      const { s, id, envoy } = claimed();
      const next = must(conquer(s, choice, content));
      expect(next.player.generals.some((g) => g.id === envoy.id)).toBe(true);
      expect(next.territories[id]!.king).toBeUndefined();
    }
  });

  it("한 번 배신한 왕조는 요구하는 사람이 있어도 멸망만이다", () => {
    const { s, id } = claimed();
    s.kingdoms[id]!.betrayed = true;
    expect(conquestChoices(s, id)).toEqual(["ruin"]);
  });

  it("세 선택의 수입과 위협도가 저마다 다르고, 미리 보기가 실제와 같다", () => {
    const { s, id } = claimed();
    const production = content.kingdoms.find((k) => k.id === id)!.production;
    const seen = (["ruin", "vassal", "puppet"] as const).map((choice) => {
      const p = conquestPreview(id, choice, content);
      const next = must(conquer(s, choice, content));
      expect(new Map(territoryIncome(next, content)).get(id)).toBeCloseTo(p.seasonIncome);
      expect(next.lord.threat - s.lord.threat).toBe(p.threat);
      expect(threatFloor(next, content)).toBe(p.floor);
      expect(conquestNetIncome(s, choice, content)).toBeDefined();
      return p;
    });
    expect(seen.map((p) => p.seasonIncome / production)).toEqual([1, 0.5, 0.4]);
    expect(seen.map((p) => p.threat)).toEqual([8, 4, 2]);
  });

  it("기본 불만만 적게 쌓이고, 가혹 징수는 그대로 불만을 더한다", () => {
    const { s, id } = claimed();
    const at = (choice: "vassal" | "puppet") => must(conquer(s, choice, content));
    const base = (x: GameState) =>
      unrestFactors(x, id, content).find((f) => f.kind === "base")!.amount;
    expect(base(at("vassal"))).toBe(content.campaign.unrest.base);
    expect(base(at("puppet"))).toBe(c.puppet.unrest);
    const rest = (x: GameState) => unrestFactors(x, id, content).filter((f) => f.kind !== "base");
    expect(rest(at("puppet"))).toEqual(rest(at("vassal")));
    // 점령 선택 화면의 전망도 같은 값을 쓴다.
    const { rebelThreshold, noGarrison } = content.campaign.unrest;
    expect(conquestOutlook(s, id, "puppet", content).revolt!.latest).toBe(
      Math.ceil((rebelThreshold - c.vassalStartUnrest) / (c.puppet.unrest + noGarrison)),
    );

    const p = at("puppet");
    p.expeditions = [];
    const { base: low, harsh } = taxRates(p.territories[id], content);
    const high = harsh.at(-1)!;
    const raised = must(setVassalTax(p, id, high, content));
    expect(unrestFactors(raised, id, content)).toContainEqual({
      kind: "harshTax",
      amount: c.harshTax.unrest,
    });
    expect(setVassalTax(p, id, c.harshTax.rates.at(-1)!, content)).toEqual({
      ok: false,
      error: "badTaxRate",
    });
    expect(must(setVassalTax(raised, id, low, content)).territories[id]!.tax).toBe(low);
  });

  it("왕족이 계속 태어난다", () => {
    const { s, id } = claimed();
    const next = must(conquer(s, "puppet", content));
    const before = next.kingdoms[id]!.royals.length;
    for (let year = 1; year <= 30; year += 1) {
      next.clock.year += 1;
      yearlyRoyals(next, content, createRng(year));
    }
    expect(next.kingdoms[id]!.royals.length).toBeGreaterThan(before);
  });

  it("반란으로 잃으면 왕도 잃는다. 다시 점령해도 멸망만이다", () => {
    const { s, id, envoy } = claimed();
    const next = must(conquer(s, "puppet", content));
    independence(next, id, content);
    expect(next.territories[id]).toBeUndefined();
    expect(claimant(next, id)).toBeUndefined();
    expect(next.player.generals.some((g) => g.id === envoy.id)).toBe(false);
    expect(conquestChoices(next, id)).toEqual(["ruin"]);
  });

  it("왕의 얼굴을 새 왕자에게 주지 않는다", () => {
    const { s, id, envoy } = claimed();
    const next = must(conquer(s, "puppet", content));
    const face = next.territories[id]!.king!.portraitId;
    expect(face).toBeDefined();
    const pool = content.portraits.filter((p) => p.pool === "prince").length;
    for (const k of Object.values(next.kingdoms)) k.royals = [];
    next.player.generals = Array.from({ length: pool - 1 }, (_, n) => {
      const g = { ...structuredClone(envoy), id: `new-${n}` };
      delete g.portraitId;
      return g;
    });
    assignPortraits(next, content);
    expect(next.player.generals.map((g) => g.portraitId)).not.toContain(face);
  });

  it("엔딩에서는 속국으로 센다", () => {
    const { s, id } = claimed();
    const lord = atRank(s, "overlord", content);
    for (const k of content.kingdoms) {
      if (k.id === id) continue;
      lord.territories[k.id] = {
        kingdomId: k.id,
        status: "vassal",
        since: { ...lord.clock },
        garrison: [],
      };
    }
    const next = must(conquer(lord, "puppet", content));
    settleEnding(next, id, content);
    expect(next.ending).toMatchObject({
      kingdomId: id,
      ruined: 0,
      vassal: content.kingdoms.length,
    });
    expect(endingSummary(next)!.vassals).toContain(id);
  });
});
