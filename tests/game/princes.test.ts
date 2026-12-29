import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { t } from "@content/text";
import { createRng } from "@engine/rng";
import { familyDecide } from "@game/autoFamily";
import { assignGeneral } from "@game/barracks";
import { conquer } from "@game/conquest";
import { armyFrom, declareExpedition } from "@game/expedition";
import { canLead, isSlacking } from "@game/generals";
import { hasHostageFrom, takeHostage } from "@game/hostage";
import { projectReport } from "@game/intel";
import { atRank, generalSlots } from "@game/levels";
import { newGame } from "@game/newGame";
import { adultPrinces, growPrince, princeGeneral, settlePrinces } from "@game/princes";
import type { Result } from "@game/result";
import { parseSave, serializeGame } from "@game/save";
import { applyDecision, endSeason } from "@game/season";
import { successors } from "@game/succession";
import type { GameState, GeneralState } from "@game/types";
import { unitNeeds } from "@game/unitNeeds";

/** T143: 왕자의 규칙. 기획서 17.1절, 18장. */

const content = loadContent();
const p = content.campaign.prince;
const adult = content.campaign.royals.adultAge;
const HOME = "edel";
const ID = "edel-prince";

function must(r: Result<GameState>): GameState {
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

/** 에델에 그 나이의 왕자 하나만 있는 판. 등급 4로 정찰해 두었다. */
function world(age = 20, seed = 3): GameState {
  const s = atRank(newGame(seed, content), "demon", content);
  delete s.prologue;
  s.tribute = 5000;
  const k = s.kingdoms[HOME]!;
  k.royals = [{ id: ID, sex: "m", age }];
  if (age >= adult) {
    growPrince(
      s,
      k.royals[0]!,
      content.kingdoms.find((d) => d.id === HOME)!,
      content,
    );
  }
  look(s);
  return s;
}

function look(s: GameState): void {
  s.intel[HOME] = {
    kingdomId: HOME,
    level: 4,
    takenAt: { ...s.clock },
    takenLevel: 4,
    detected: false,
    snapshot: projectReport(s.kingdoms[HOME]!, 4, content, createRng(1)),
  };
}

function vassal(s: GameState, unrest = 0): GameState {
  s.territories[HOME] = {
    kingdomId: HOME,
    status: "vassal",
    since: { ...s.clock },
    unrest,
    tax: 0.5,
    garrison: [],
  };
  return s;
}

const court = (s: GameState) =>
  applyDecision(s, { kind: "courtship", kingdomId: HOME, royalId: ID }, content);
const army = (s: GameState) => {
  const f = s.player.formation;
  return armyFrom(s.player.units, s.player.generals, f, undefined, f.reserves, content);
};
const newsKeys = (s: GameState) => s.news.map((n) => n.textKey.replace("news.person.", ""));
const mine = (s: GameState) => s.player.generals.find((g) => g.id === ID);

/** 교섭이 끝날 때까지 계절을 넘긴다. */
function finish(s0: GameState): GameState {
  let s = must(court(s0));
  for (let i = 0; i < 10 && s.courtship !== null; i += 1) s = endSeason(s, content);
  return s;
}

/** 우리 장군이 된 왕자. */
function enlist(s: GameState, loyalty: number, over: Partial<GeneralState> = {}): GeneralState {
  const royal = adultPrinces(s, HOME)[0]!;
  const g = { ...princeGeneral(royal, HOME, loyalty, content), ...over };
  s.player.generals.push(g);
  s.kingdoms[HOME]!.royals = [];
  return g;
}

describe("성년", () => {
  it("18세가 되는 봄에 신상과 소식이 생긴다. 오라와 공주 신상은 없다", () => {
    let s = world(adult - 1);
    expect(adultPrinces(s, HOME)).toHaveLength(0);
    const { year } = s.clock;
    while (s.clock.year === year) s = endSeason(s, content);
    const royal = adultPrinces(s, HOME)[0]!;
    expect(royal.age).toBe(adult);
    expect(royal.profile).toBeUndefined();
    expect(royal.prince).not.toHaveProperty("aura");
    expect(newsKeys(s)).toContain("princeAdult");
    const [lo, hi] = content.campaign.royals.mainAbility.minor;
    const best = Math.max(...Object.values(royal.prince.stats));
    expect(best).toBeGreaterThanOrEqual(lo);
    expect(best).toBeLessThanOrEqual(hi);
  });

  it("30세가 되면 명부에서 빠지고 소식이 온다", () => {
    let s = world(content.campaign.royals.leaveAge - 1);
    const { year } = s.clock;
    while (s.clock.year === year) s = endSeason(s, content);
    expect(s.kingdoms[HOME]!.royals.some((r) => r.id === ID)).toBe(false);
    expect(newsKeys(s)).toContain("princeLeft");
  });

  it("성년 전 왕자는 교섭으로도 볼모로도 멸망으로도 들일 수 없다", () => {
    for (let age = 0; age < adult; age += 1) {
      const s = vassal(world(age));
      expect(court(s)).toEqual({ ok: false, error: "notAdultRoyal" });
      expect(takeHostage(s, HOME, ID, content)).toEqual({ ok: false, error: "notAdultRoyal" });
    }
    for (let seed = 1; seed <= 20; seed += 1) {
      const after = ruin(world(adult - 1, seed));
      expect(mine(after)).toBeUndefined();
    }
  });
});

describe("충성 교섭", () => {
  it("구애와 자리, 기간, 예물이 같고, 끝나면 충성을 안고 장군이 된다", () => {
    const s = world();
    const begun = must(court(s));
    expect(begun.decisionsLeft).toBe(s.decisionsLeft - 1);
    expect(begun.courtship).toMatchObject({
      target: "prince",
      need: content.campaign.courtship.seasons.minor,
      gift: content.campaign.courtship.gift.minor,
    });
    expect(court(begun)).toEqual({ ok: false, error: "courtshipBusy" });
    const done = finish(s);
    const g = mine(done)!;
    expect(g).toMatchObject({ origin: "prince", homeland: HOME, retired: false });
    expect(g.loyalty).toBeGreaterThanOrEqual(p.freeLoyalty[0]);
    expect(g.loyalty).toBeLessThanOrEqual(p.freeLoyalty[1]);
    expect(canLead(g, content)).toBe(true);
    expect(done.family.some((m) => m.id === ID)).toBe(false);
    expect(done.kingdoms[HOME]!.royals.some((r) => r.id === ID)).toBe(false);
    expect(newsKeys(done)).toContain("princeJoined");
    // 저장을 오간다.
    const back = parseSave(serializeGame(done), content);
    expect(back).toEqual({ ok: true, state: done });
  });

  it("속국이면 더 빠르고 싸다", () => {
    const free = must(court(world())).courtship!;
    const under = must(court(vassal(world()))).courtship!;
    expect(under.need).toBeLessThan(free.need);
    expect(under.gift).toBeLessThan(free.gift);
  });

  it("그 나라의 볼모를 잡고 있으면 시작 충성이 낮다. 늘 30~80 안이다", () => {
    const start = (s: GameState) => mine(finish(s))!.loyalty!;
    for (let seed = 1; seed <= 6; seed += 1) {
      const held = world(20, seed);
      enlist(held, 100, { id: "held", hostage: true });
      held.kingdoms[HOME]!.royals = structuredClone(world(20, seed).kingdoms[HOME]!.royals);
      const a = start(world(20, seed));
      const b = start(held);
      expect(b).toBe(a + p.hostageHeld);
      expect(b).toBeGreaterThanOrEqual(30);
    }
    expect(p.vassalLoyalty[1]).toBe(80);
  });

  it("예물이 두 계절 끊기면 끝나고, 전쟁을 선포하면 바로 끝난다", () => {
    let s = must(court(world()));
    s.tribute = -100000;
    for (let i = 0; i < content.campaign.courtship.missLimit; i += 1) s = endSeason(s, content);
    expect(s.courtship).toBeNull();
    expect(newsKeys(s)).toContain("princeFailed");
    expect(mine(s)).toBeUndefined();

    const war = must(court(world()));
    const f = war.player.formation;
    const cells = Object.values(f.cells) as string[];
    const out = must(
      declareExpedition(war, { kind: "kingdom", id: HOME }, cells, f.reserves, content),
    );
    expect(out.courtship).toBeNull();
    expect(newsKeys(out)).toContain("princeEnded");
  });

  it("정보가 모자라면 시작할 수 없다", () => {
    const s = world();
    delete s.intel[HOME];
    expect(court(s)).toEqual({ ok: false, error: "courtshipIntel" });
  });
});

describe("볼모", () => {
  it("충성 20에서 시작해 50을 넘어야 부대를 이끈다", () => {
    const before = vassal(world());
    let s = must(takeHostage(before, HOME, ID, content));
    expect(mine(s)).toMatchObject({ hostage: true, loyalty: p.hostageLoyalty });
    expect(hasHostageFrom(s, HOME)).toBe(true);
    expect(s.lord.threat).toBe(before.lord.threat + content.campaign.hostage.threat);
    expect(s.territories[HOME]!.unrest).toBe(content.campaign.hostage.unrest);
    const unit = s.player.units[0]!;
    expect(assignGeneral(s, unit.id, ID, content)).toEqual({ ok: false, error: "hostageLoyalty" });
    expect(successors(s, unit, content).some((x) => x.general.id === ID)).toBe(false);
    expect(t("error.hostageLoyalty")).not.toBe("error.hostageLoyalty");
    let seasons = 0;
    while (!canLead(mine(s)!, content)) {
      settlePrinces(s, content, s.clock);
      seasons += 1;
    }
    expect(seasons).toBe(7);
    // 한번 마음을 열면 저절로 더 오르지 않는다.
    const { loyalty } = mine(s)!;
    settlePrinces(s, content, s.clock);
    expect(mine(s)!.loyalty).toBe(loyalty);
    s = must(assignGeneral(s, unit.id, ID, content));
    expect(s.player.units[0]!.generalId).toBe(ID);
  });

  it("부대를 맡지 못하는 볼모는 놀고 있는 장군으로 세지 않는다", () => {
    const s = world();
    const free = unitNeeds(s, content).freeGenerals;
    enlist(s, p.hostageLoyalty, { hostage: true });
    expect(unitNeeds(s, content).freeGenerals).toBe(free);
  });
});

describe("태업과 망명", () => {
  it("충성이 20 아래면 부대에 붙어 있어도 전투에서 돕지 않는다", () => {
    const s = world();
    const g = enlist(s, 60);
    const unitId = Object.values(s.player.formation.cells)[0]!;
    for (const u of s.player.units) if (u.id === unitId) u.generalId = g.id;
    const led = () => army(s).units.find((u) => u.id === unitId)?.general?.id;
    expect(led()).toBe(ID);
    g.loyalty = content.campaign.market.loyalty.slackBelow;
    expect(led()).toBe(ID);
    g.loyalty -= 1;
    expect(isSlacking(g, content)).toBe(true);
    expect(led()).toBeUndefined();
  });

  it("파산한 계절마다 충성이 있는 장군 모두의 충성이 깎인다", () => {
    const s = world();
    enlist(s, 60);
    s.player.generals.push({ ...structuredClone(mine(s)!), id: "x", origin: "exile", loyalty: 1 });
    s.tribute = -100000;
    const after = endSeason(s, content);
    expect(mine(after)!.loyalty).toBe(60 + content.campaign.market.loyalty.bankruptPerSeason);
    expect(after.player.generals.find((g) => g.id === "x")!.loyalty).toBe(0);
  });

  it("출신 속국의 불만이 높으면 충성이 깎이고, 10 아래면 그 왕조의 장군으로 돌아간다", () => {
    const s = vassal(world(), content.campaign.unrest.rebelThreshold);
    const g = enlist(s, p.leaveBelow - p.unrestPerSeason);
    const unit = s.player.units[0]!;
    unit.generalId = g.id;
    expect(settlePrinces(s, content, s.clock)).toEqual([]);
    expect(mine(s)!.loyalty).toBe(p.leaveBelow);
    const news = settlePrinces(s, content, s.clock);
    expect(news.map((n) => n.textKey)).toEqual(["news.person.princeDefected"]);
    expect(mine(s)).toBeUndefined();
    expect(unit.generalId).toBeUndefined();
    const back = s.kingdoms[HOME]!.generals.find((x) => x.id === ID)!;
    expect(back.loyalty).toBeUndefined();
  });

  it("출신이 속국이 아니면 충성이 낮아도 떠나지 않는다", () => {
    const s = world();
    enlist(s, 0);
    expect(settlePrinces(s, content, s.clock)).toEqual([]);
    expect(mine(s)).toBeDefined();
  });
});

/** 공성에서 이긴 자리에서 멸망을 고른다. */
function ruin(s: GameState): GameState {
  const f = s.player.formation;
  const next = must(
    declareExpedition(
      s,
      { kind: "kingdom", id: HOME },
      Object.values(f.cells) as string[],
      f.reserves,
      content,
    ),
  );
  next.expeditions[0]!.phase = "conquest";
  return must(conquer(next, "ruin", content));
}

describe("멸망", () => {
  it("남은 성년 왕자는 맹세하거나 사라지고, 명부는 빈다. 맹세의 비율은 왕국 장군과 같다", () => {
    let sworn = 0;
    const n = 200;
    const base = world();
    for (let i = 0; i < n; i += 1) {
      const s = structuredClone(base);
      s.rngState = createRng(i).getState();
      const after = ruin(s);
      expect(after.kingdoms[HOME]!.royals).toEqual([]);
      const g = mine(after);
      if (g === undefined) continue;
      sworn += 1;
      expect(g.loyalty).toBe(content.campaign.conquest.surrenderLoyalty);
      expect(newsKeys(after)).toContain("princeSworn");
    }
    expect(sworn / n).toBeGreaterThan(0.2);
    expect(sworn / n).toBeLessThan(0.4);
  });

  it("이미 우리 장군인 그 나라 왕자의 충성이 깎인다", () => {
    const s = world();
    enlist(s, 60);
    expect(mine(ruin(s))!.loyalty).toBe(60 + p.homeRuined);
  });
});

describe("자동 진행", () => {
  const opts = { family: "courtship85", education: "focus" } as const;

  it("장군 자리가 비면 왕자를 교섭하고, 자리가 차 있으면 하지 않는다", () => {
    const text = readFileSync("tests/fixtures/saves/v25-princes.json", "utf8");
    const s = must(parseSave(text, content) as Result<GameState>);
    for (const id of Object.keys(s.kingdoms)) {
      if (s.intel[id] !== undefined) s.intel[id].level = 4;
    }
    s.player.generals = s.player.generals.slice(0, 3);
    for (const u of s.player.units) delete u.generalId;
    s.decisionsLeft = 2;
    s.expeditions = [];
    // 이 세이브는 용사가 본거지에 와 있다. 그 전투를 치르기 전에는 결정을 내릴 수 없다.
    delete s.heroRaid;
    expect(familyDecide(s, opts, content).courtship?.target).toBe("prince");
    const one = s.player.generals[0]!;
    while (s.player.generals.length < generalSlots(s, content)) {
      s.player.generals.push({ ...structuredClone(one), id: `f${s.player.generals.length}` });
    }
    expect(familyDecide(s, opts, content).courtship?.target).not.toBe("prince");
  });
});
