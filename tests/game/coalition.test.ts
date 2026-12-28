import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { finishBattle, isFinished, stepRound } from "@engine/battle/simulate";
import type { BattleResult } from "@engine/battle/types";
import { autoSeason } from "@game/autoplay";
import {
  coalitionArmy,
  coalitionChance,
  defaultDefenseFormation,
  defenders,
  resolveDefense,
  setDefenseFormation,
  springCoalition,
  startDefenseBattle,
  startInvasion,
} from "@game/coalition";
import { conquer } from "@game/conquest";
import { declareExpedition, defaultSortie, advanceWeek } from "@game/expedition";
import { finaleOut, independentKingdoms, isFinale } from "@game/finale";
import { mapView } from "@game/forecast";
import { homeBattleError } from "@game/homeBattle";
import { atRank } from "@game/levels";
import { coalitionMuster } from "@game/muster";
import { newGame } from "@game/newGame";
import type { Result } from "@game/result";
import { parseSave, serializeGame } from "@game/save";
import { applyDecision, endSeason } from "@game/season";
import { isAdjacent, isRuined } from "@game/territory";
import { unitPower } from "@game/units";
import { spawnRemnant } from "@game/vassal";
import type { CoalitionState, Expedition, GameState } from "@game/types";

/** T114: 연합군의 규칙(기획서 21.1절, Q-053·Q-054). */

const content = loadContent();
const rule = content.campaign.coalition;

function must<T>(r: Result<T>): T {
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

function own(s: GameState, id: string, status: "ruined" | "vassal"): void {
  s.territories[id] = {
    kingdomId: id,
    status,
    since: { ...s.clock },
    garrison: [],
    ...(status === "vassal" ? { unrest: 0, tax: content.campaign.conquest.vassalTax } : {}),
  };
  if (status === "vassal") return;
  s.kingdoms[id]!.units = [];
  s.kingdoms[id]!.generals = [];
  s.kingdoms[id]!.royals = [];
  s.kingdoms[id]!.formation = { cells: {}, reserves: [] };
}

function game(ruined: string[], vassals: string[] = [], seed = 3): GameState {
  const s = atRank(newGame(seed, content), "demon", content);
  delete s.prologue;
  for (const id of ruined) own(s, id, "ruined");
  for (const id of vassals) own(s, id, "vassal");
  return s;
}

/** 연합이 이미 와 있는 겨울 첫머리. */
function invaded(s: GameState, target: string, members: string[]): GameState {
  s.coalition = {
    members,
    target,
    phase: "invading",
    declaredAt: { ...s.clock },
    tactic: Object.keys(content.tactics)[0] as CoalitionState["tactic"],
  };
  return s;
}

function result(winner: "a" | "b", over: Partial<BattleResult> = {}): BattleResult {
  return {
    winner,
    reason: "rout",
    fallenGenerals: [],
    outUnits: { a: [], b: [] },
    fielded: { a: [], b: [] },
    stood: { a: [], b: [] },
    ...over,
  } as unknown as BattleResult;
}

/** 점령 선택을 기다리는 원정. */
function atConquest(s: GameState, target: string): GameState {
  const f = s.player.formation;
  const exp: Expedition = {
    targetKind: "kingdom",
    targetId: target,
    units: Object.values(f.cells) as string[],
    reserves: [...f.reserves],
    phase: "conquest",
    weeksLeftInPhase: 0,
    path: ["home", target],
    crossedSeason: false,
    weeksOut: 3,
    formation: structuredClone(f),
    home: true,
  } as unknown as Expedition;
  s.expeditions = [exp];
  return s;
}

const news = (s: GameState) => s.news.map((n) => n.textKey);
const formed = (s: GameState): GameState => {
  // 위협도 100이면 확률이 0.7이다. 결성되는 해까지 해를 바꿔 본다.
  for (let y = 5; y < 60; y += 1) {
    const n = structuredClone(s);
    n.clock = { year: y, season: 0, week: 0 };
    n.lord.threat = 100;
    springCoalition(n, content);
    if (n.coalition !== undefined) return n;
  }
  throw new Error("never formed");
};

describe("결성", () => {
  it("문턱, 내 영지, 독립국 둘이 있어야 하고 확률은 (위협도 − base) × mult다", () => {
    const t = content.campaign.threat.coalition;
    const s = game(["bern"]);
    s.lord.threat = t.at - 1;
    expect(coalitionChance(s, content)).toBe(0);
    s.lord.threat = t.at;
    expect(coalitionChance(s, content)).toBeCloseTo((t.at - t.base) * t.mult);
    const none = game([]);
    none.lord.threat = 100;
    expect(coalitionChance(none, content)).toBe(0);
    const ids = content.kingdoms.map((k) => k.id);
    const last = game(ids.slice(0, -1));
    last.lord.threat = 100;
    expect(independentKingdoms(last, content)).toHaveLength(1);
    expect(coalitionChance(last, content)).toBe(0);
  });

  it("이어진 영지가 없으면 결성하지 않는다. 엔딩 뒤에도 없다", () => {
    // edel은 본거지하고만 이어져 있다.
    const s = game(["edel"]);
    s.lord.threat = 100;
    expect(coalitionChance(s, content)).toBe(0);
    const e = game(["bern"]);
    e.lord.threat = 100;
    e.ending = { kind: "ruins", when: e.clock, kingdomId: "bern", ruined: 1, vassal: 0 };
    expect(coalitionChance(e, content)).toBe(0);
  });

  it("최종전 원정이 나가 있으면 그해에는 결성하지 않는다", () => {
    const ids = content.kingdoms.map((k) => k.id).filter((id) => id !== "isparen" && id !== "bern");
    const s = atRank(game(ids), content.campaign.levels.finaleRank, content);
    s.kingdoms.bern!.betrayed = true;
    s.lord.threat = 100;
    expect(coalitionChance(s, content)).toBeGreaterThan(0);
    atConquest(s, "isparen").expeditions[0]!.phase = "march";
    expect(finaleOut(s, content)).toBe(true);
    expect(coalitionChance(s, content)).toBe(0);
  });

  it("가맹국은 노리는 영지에 가까운 독립국 2~3개이고, 앞장선 나라는 그 영지와 이어져 있다", () => {
    for (let seed = 1; seed <= 12; seed += 1) {
      const s = formed(game(["bern", "sael"], ["kron"], seed));
      const c = s.coalition!;
      expect(c.members.length).toBeGreaterThanOrEqual(rule.members[0]);
      expect(c.members.length).toBeLessThanOrEqual(rule.members[1]);
      expect(Object.keys(s.territories)).toContain(c.target);
      const free = independentKingdoms(s, content);
      expect(c.members.every((id) => free.includes(id))).toBe(true);
      expect(
        content.map.edges.some(
          (e) =>
            (e.a === c.target && e.b === c.members[0]) ||
            (e.b === c.target && e.a === c.members[0]),
        ),
      ).toBe(true);
      expect(c.phase).toBe("declared");
      expect(news(s)).toContain("news.war.coalition.declared");
    }
  });

  it("영지가 하나뿐이면 그곳을 노린다", () => {
    expect(formed(game(["bern"])).coalition!.target).toBe("bern");
  });

  it("같은 시드는 같은 해에 같은 연합을 만들고 게임 rng는 그대로다", () => {
    const run = () => {
      let s = game(["bern", "sael"], ["kron"]);
      const seen: string[] = [];
      for (let i = 0; i < 12; i += 1) {
        s.lord.threat = 100;
        s = autoSeason(s, "conquestVassal", content).state;
        if (s.coalition !== undefined) seen.push(JSON.stringify([s.clock, s.coalition]));
      }
      return seen;
    };
    const first = run();
    expect(first.length).toBeGreaterThan(0);
    expect(run()).toEqual(first);
    const s = game(["bern"]);
    s.lord.threat = 100;
    const rng = [...s.rngState];
    springCoalition(s, content);
    expect(s.rngState).toEqual(rng);
  });
});

describe("군대", () => {
  it("가맹국의 지금 부대에서 전력이 센 11개와 예비대다. 나라가 적히고 커버는 절반이다", () => {
    const s = invaded(game(["bern"]), "bern", ["rin", "kron"]);
    const all = ["rin", "kron"]
      .flatMap((id) =>
        s.kingdoms[id]!.units.map((own) => {
          const u = { ...own, cohesion: Math.max(0, own.cohesion + rule.cohesion) };
          return { id, u, p: unitPower(u, content) };
        }),
      )
      .sort((a, b) => b.p - a.p);
    const army = coalitionArmy(s, s.coalition!, content);
    expect(army.units).toHaveLength(11);
    expect(army.reserves).toHaveLength(content.balance.substitution.maxReserves);
    expect(army.foreignCoverMult).toBe(rule.foreignCover);
    const worst = Math.min(...army.units.map((u) => all.find((x) => x.u.id === u.id)!.p));
    expect(worst).toBeCloseTo(all[10]!.p);
    for (const u of [...army.units, ...army.reserves!]) {
      expect(u.origin).toBe(all.find((x) => x.u.id === u.id)!.id);
    }
  });

  it("섞인 군대는 연대가 낮다. 0 아래로는 내려가지 않고 나라의 부대는 그대로다(Q-060)", () => {
    expect(rule.cohesion).toBeLessThan(0);
    const s = invaded(game(["bern"]), "bern", ["rin", "kron"]);
    s.kingdoms.rin!.units[0]!.cohesion = 1;
    const before = JSON.stringify(s.kingdoms);
    const own = new Map(
      ["rin", "kron"].flatMap((id) => s.kingdoms[id]!.units.map((u) => [u.id, u.cohesion])),
    );
    const m = coalitionMuster(s, s.coalition!, content);
    for (const u of m.units) {
      expect(u.cohesion).toBe(Math.max(0, own.get(u.id)! + rule.cohesion));
    }
    expect(JSON.stringify(s.kingdoms)).toBe(before);
  });

  it("가맹국을 점령하면 그 나라 부대가 빠지고, 하나만 남으면 깨지며 남은 나라의 정보가 열린다", () => {
    const s = atConquest(invaded(game(["bern"]), "bern", ["rin", "kron", "harmat"]), "kron");
    s.coalition!.phase = "declared";
    s.intel = {};
    const two = must(conquer(s, "vassal", content));
    expect(two.coalition!.members).toEqual(["rin", "harmat"]);
    expect(coalitionArmy(two, two.coalition!, content).units.some((u) => u.origin === "kron")).toBe(
      false,
    );
    const one = must(conquer(atConquest(two, "rin"), "ruin", content));
    expect(one.coalition).toBeUndefined();
    expect(one.intel.harmat!.level).toBe(rule.brokenIntel);
    expect(news(one)).toContain("news.war.coalition.broken");
  });
});

describe("침공과 방어", () => {
  it("가을이 끝나면 온다. 그 전에는 기다리지 않고, 막기 전에는 결정과 원정을 못 한다", () => {
    let s = game(["bern"]);
    s.clock = { year: 6, season: 1, week: 0 };
    s = invaded(s, "bern", ["rin", "kron"]);
    s.coalition!.phase = "declared";
    s = endSeason(s, content);
    expect(s.clock.season).toBe(2);
    expect(homeBattleError(s)).toBeUndefined();
    s = endSeason(s, content);
    expect(s.clock.season).toBe(3);
    expect(homeBattleError(s)).toBe("coalitionPending");
    expect(applyDecision(s, { kind: "pass" }, content)).toEqual({
      ok: false,
      error: "coalitionPending",
    });
    const { units, reserves } = defaultSortie(s, content)!;
    expect(declareExpedition(s, { kind: "kingdom", id: "kron" }, units, reserves, content)).toEqual(
      { ok: false, error: "coalitionPending" },
    );
  });

  it("원정이 가을을 넘기면 방어전을 치르기 전에는 주가 흐르지 않는다", () => {
    const s = atConquest(invaded(game(["bern"]), "bern", ["rin", "kron"]), "sael");
    s.expeditions[0]!.phase = "march";
    s.expeditions[0]!.weeksLeftInPhase = 2;
    expect(advanceWeek(s, "continue", content)).toEqual({ ok: false, error: "coalitionPending" });
  });

  it("원정 나간 부대와 다른 영지의 주둔은 못 나오고, 그 영지의 주둔은 나온다", () => {
    const s = invaded(game([], ["bern", "sael"]), "bern", ["rin", "kron"]);
    const ids = s.player.units.map((u) => u.id);
    s.territories.bern!.garrison = [ids[0]!];
    s.territories.sael!.garrison = [ids[1]!];
    const free = () => defenders(s).map((u) => u.id);
    expect(free()).toContain(ids[0]);
    expect(free()).not.toContain(ids[1]);
    atConquest(s, "edel");
    s.expeditions[0]!.units = [ids[2]!];
    s.expeditions[0]!.reserves = [];
    expect(free()).not.toContain(ids[2]);
    const f = defaultDefenseFormation(s, content);
    const used = [...Object.values(f.cells), ...f.reserves] as string[];
    expect(new Set(used).size).toBe(used.length);
    expect(used.every((id) => free().includes(id))).toBe(true);
    expect(Object.keys(f.cells)).toHaveLength(Math.min(11, free().length));
  });

  it("고른 배치로 그 영지의 성벽에서 싸우고, 본거지 편성은 바뀌지 않는다", () => {
    const s = invaded(game(["bern"]), "bern", ["rin", "kron"]);
    const f = defaultDefenseFormation(s, content);
    const [a, b] = Object.keys(f.cells) as (keyof typeof f.cells)[];
    const cells = { ...f.cells, [a!]: f.cells[b!]!, [b!]: f.cells[a!]! };
    const set = must(setDefenseFormation(s, cells, f.reserves, content));
    expect(set.player.formation).toEqual(s.player.formation);
    expect(set.coalition!.formation!.cells).toEqual(cells);
    expect(setDefenseFormation(s, {}, [], content)).toEqual({ ok: false, error: "sortieCount" });
    const session = startDefenseBattle(set, content);
    expect(session.siege!.wall).toBe(content.kingdoms.find((k) => k.id === "bern")!.wall + 10);
    while (!isFinished(session)) stepRound(session);
    const r = resolveDefense(set, finishBattle(session), content);
    expect(r.ok).toBe(true);
    expect(homeBattleError(must(r))).toBeUndefined();
  });

  it("막을 부대가 없으면 싸우지 않고 잃는다", () => {
    const s = invaded(game([], ["bern"]), "bern", ["rin", "kron"]);
    s.coalition!.phase = "declared";
    atConquest(s, "edel");
    s.expeditions[0]!.units = s.player.units.map((u) => u.id);
    startInvasion(s, content);
    expect(s.territories.bern).toBeUndefined();
    expect(s.coalition).toBeUndefined();
    expect(homeBattleError(s)).toBeUndefined();
  });

  it("기다리는 사이 반란으로 잃은 땅에는 방어전이 없다", () => {
    const s = invaded(game([], ["bern"]), "bern", ["rin", "kron"]);
    delete s.territories.bern;
    expect(homeBattleError(s)).toBeUndefined();
    expect(resolveDefense(s, result("a"), content)).toEqual({ ok: false, error: "noInvasion" });
  });
});

describe("결과", () => {
  it("이기면 땅을 지키고 연합군의 부대는 진 연대와 충원 대기를 받는다. 장군 사망도 남는다", () => {
    const s = invaded(game(["bern"]), "bern", ["rin", "kron"]);
    const m = coalitionMuster(s, s.coalition!, content);
    const hit = Object.values(m.formation.cells)[0]!;
    const home = m.origin.get(hit)!;
    const led = ["rin", "kron"].flatMap((id) => s.kingdoms[id]!.generals.map((g) => ({ id, g })));
    const dead = led[0]!;
    const n = must(
      resolveDefense(
        s,
        result("a", {
          outUnits: { a: [], b: [hit] },
          fielded: { a: [], b: [] },
          stood: { a: [], b: [] },
          fallenGenerals: [{ side: "b", generalId: dead.g.id, diedRoll: true }],
        } as Partial<BattleResult>),
        content,
      ),
    );
    expect(n.territories.bern).toBeDefined();
    expect(n.coalition).toMatchObject({ phase: "fought", beaten: true });
    const coh = (g: GameState) => g.kingdoms[home]!.units.find((u) => u.id === hit)!;
    expect(coh(n).cohesion).toBeLessThan(coh(s).cohesion);
    expect(n.kingdoms[home]!.routed).toContain(hit);
    expect(n.kingdoms[dead.id]!.generals.some((g) => g.id === dead.g.id)).toBe(false);
    expect(n.chronicle.events.map((e) => e.kind)).toContain("coalitionWon");
  });

  it("한 번 진 연합은 봄마다 절반쯤 깨지고, 안 깨지면 다시 선전포고한다", () => {
    let broken = 0;
    const years = 200;
    for (let y = 1; y <= years; y += 1) {
      const s = invaded(game(["bern"]), "bern", ["rin", "kron"]);
      s.clock = { year: y, season: 0, week: 0 };
      s.coalition!.phase = "fought";
      s.coalition!.beaten = true;
      springCoalition(s, content);
      if (s.coalition === undefined) {
        broken += 1;
        expect(s.intel.rin!.level).toBeGreaterThanOrEqual(1);
      } else {
        expect(s.coalition).toMatchObject({ phase: "declared", target: "bern", beaten: true });
      }
    }
    expect(broken / years).toBeGreaterThan(rule.breakChance - 0.12);
    expect(broken / years).toBeLessThan(rule.breakChance + 0.12);
  });

  it("아직 지지 않은 연합은 깨지지 않지만, 노릴 영지가 없으면 흩어진다", () => {
    for (let y = 1; y <= 30; y += 1) {
      const s = invaded(game(["bern"]), "bern", ["rin", "kron"]);
      s.clock = { year: y, season: 0, week: 0 };
      s.coalition!.phase = "fought";
      springCoalition(s, content);
      expect(s.coalition?.phase).toBe("declared");
      delete s.territories.bern;
      springCoalition(s, content);
      expect(s.coalition).toBeUndefined();
    }
  });

  it("땅을 빼앗은 연합은 그 자리에서 흩어지고, 정보는 열리지 않으며, 다음 봄에 새로 생길 수 있다(Q-058)", () => {
    for (const status of ["ruined", "vassal"] as const) {
      const lands = status === "ruined" ? game(["bern", "sael"]) : game(["sael"], ["bern"]);
      const s = invaded(lands, "bern", ["rin", "kron"]);
      s.intel = {};
      const n = must(resolveDefense(s, result("b"), content));
      expect(n.coalition).toBeUndefined();
      expect(news(n)).toContain("news.war.coalition.done");
      expect(news(n)).not.toContain("news.war.coalition.broken");
      expect(n.intel.rin).toBeUndefined();
      expect(formed(n).coalition!.beaten).toBeUndefined();
    }
  });

  it("속국을 잃으면 반란에서 진 것과 같이 독립한다", () => {
    const s = invaded(game([], ["bern"]), "bern", ["rin", "kron"]);
    const n = must(resolveDefense(s, result("b"), content));
    expect(n.territories.bern).toBeUndefined();
    expect(n.occupied).toBeUndefined();
    expect(n.kingdoms.bern!.betrayed).toBe(true);
    expect(independentKingdoms(n, content)).toContain("bern");
  });

  it("멸망 영지는 가까운 가맹국의 땅이 되고 그 나라를 점령하면 되찾는다", () => {
    const s = invaded(game(["bern"]), "bern", ["kron", "rin"]);
    spawnRemnant(s, "bern");
    const lost = must(resolveDefense(s, result("b"), content));
    const holder = lost.occupied!.bern!;
    expect(["kron", "rin"]).toContain(holder);
    expect(lost.territories.bern).toBeUndefined();
    expect(Object.keys(lost.dungeons).some((id) => id.startsWith("remnant-"))).toBe(false);
    expect(isRuined(lost, "bern")).toBe(true);
    expect(independentKingdoms(lost, content)).not.toContain("bern");
    // 빼앗긴 땅은 칠 수 없고, 그 땅으로 이어진 주인은 칠 수 있다.
    expect(isAdjacent(lost, "bern", content)).toBe(false);
    expect(isAdjacent(lost, holder, content)).toBe(true);
    expect(mapView(lost, content).nodes.find((x) => x.id === "bern")!.locked).toBe("occupiedLand");
    const { units, reserves } = defaultSortie(lost, content)!;
    expect(
      declareExpedition(lost, { kind: "kingdom", id: "bern" }, units, reserves, content),
    ).toEqual({ ok: false, error: "occupiedLand" });

    const threat = lost.lord.threat;
    const back = must(conquer(atConquest(lost, holder), "vassal", content));
    expect(back.occupied).toBeUndefined();
    expect(back.territories.bern!.status).toBe("ruined");
    expect(back.lord.threat).toBe(threat + content.campaign.conquest.threat.vassal);
  });

  it("본거지 둘레를 모두 빼앗겨도 칠 수 있는 나라가 남는다", () => {
    const s = game([]);
    for (const id of ["edel", "bern", "sael"]) {
      own(s, id, "ruined");
      delete s.territories[id];
    }
    s.occupied = { edel: "kron", bern: "kron", sael: "meridan" };
    const open = content.kingdoms.map((k) => k.id).filter((id) => isAdjacent(s, id, content));
    expect(open.sort()).toEqual(["kron", "meridan"]);
  });

  it("빼앗긴 땅이 있어도 여러 해를 넘기고, 저장했다 불러도 같다", () => {
    const s = invaded(game(["bern"]), "bern", ["kron", "rin"]);
    let n = must(resolveDefense(s, result("b"), content));
    for (let i = 0; i < 8; i += 1) n = endSeason(n, content);
    expect(n.occupied?.bern).toBeDefined();
    expect(must(parseSave(serializeGame(n), content))).toEqual(n);
  });

  it("멸망 영지를 빼앗긴 뒤에도 최종전과 엔딩에 닿는다", () => {
    const ids = content.kingdoms.map((k) => k.id);
    const s = atRank(
      invaded(game(ids.filter((id) => id !== "arden" && id !== "isparen")), "harmat", [
        "arden",
        "isparen",
      ]),
      content.campaign.levels.finaleRank,
      content,
    );
    const lost = must(resolveDefense(s, result("b"), content));
    expect(lost.occupied).toEqual({ harmat: "arden" });
    const one = must(conquer(atConquest(lost, "isparen"), "ruin", content));
    expect(one.ending).toBeUndefined();
    expect(one.coalition).toBeUndefined();
    expect(isFinale(one, "arden", content)).toBe(true);
    const end = must(conquer(atConquest(one, "arden"), "ruin", content));
    expect(end.ending).toMatchObject({ kingdomId: "arden", ruined: ids.length, vassal: 0 });
  });
});

describe("자동 진행", () => {
  it("방어전을 치르고 기록에 남긴다", () => {
    const s = invaded(game(["bern"]), "bern", ["kron", "rin"]);
    s.clock = { year: 6, season: 3, week: 0 };
    const r = autoSeason(s, "conquestVassal", content);
    expect(r.summary.coalitionBattles).toHaveLength(1);
    expect(r.summary.coalitionBattles[0]!.target).toBe("bern");
    expect(r.state.clock).toMatchObject({ year: 7, season: 0 });
  });
});
