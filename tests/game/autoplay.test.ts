import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { finishBattle, isFinished, stepRound } from "@engine/battle/simulate";
import {
  ageGeneralsOnly,
  autoRun,
  autoSeason,
  trainArmy,
  type AutoWarOptions,
} from "@game/autoplay";
import { NO_FAMILY } from "@game/autoFamily";
import { NO_WORLD } from "@game/autoWorld";
import { advanceWeek, declareExpedition, startExpeditionBattle } from "@game/expedition";
import { atRank, xpForLevel } from "@game/levels";
import { drillLimit } from "@game/facilities";
import { unitAbility } from "@game/units";
import { newGame as freshGame } from "@game/newGame";
import type { Result } from "@game/result";
import type { Clock, GameState } from "@game/types";

/** 2단계 T23: 세월 넘기기. */

const content = loadContent();

/** 3단계 T28: 잔불은 왕국에 원정할 수 없다. 왕국 원정을 다루는 이 테스트들은 흉마귀에서 시작한다. */
function newGame(seed: number, c: typeof content) {
  return atRank(freshGame(seed, c), "fiend", c);
}
const SEASONS = 8;

function must(r: Result<GameState>): GameState {
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

function index(c: Clock): number {
  return c.year * 4 + c.season;
}

describe("autoRun", () => {
  it("같은 시드와 방침이면 같은 결과다", () => {
    const a = autoRun(newGame(11, content), 4, "scoutWeakest", content);
    const b = autoRun(newGame(11, content), 4, "scoutWeakest", content);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });

  it("8계절을 진행하면 시계가 8계절 나아가고 계절마다 요약이 하나씩 나온다", () => {
    for (const policy of ["idle", "scoutWeakest", "dungeon"] as const) {
      const start = newGame(3, content);
      const r = autoRun(start, SEASONS, policy, content);
      expect(index(r.state.clock) - index(start.clock)).toBe(SEASONS);
      expect(r.seasons).toHaveLength(SEASONS);
      expect(r.seasons.map((s) => index(s.clock))).toEqual(
        Array.from({ length: SEASONS }, (_, i) => index(start.clock) + i),
      );
    }
  });

  it("idle은 싸우지 않는다", () => {
    const r = autoRun(newGame(5, content), 4, "idle", content);
    expect(r.seasons.every((s) => s.battles.length === 0 && s.retreats.length === 0)).toBe(true);
  });

  it("dungeon은 던전하고만 싸운다", () => {
    const r = autoRun(freshGame(5, content), 4, "dungeon", content);
    const ids = new Set(content.dungeons.map((d) => d.id));
    const battles = r.seasons.flatMap((s) => s.battles);
    expect(battles.length).toBeGreaterThan(0);
    expect(battles.every((b) => ids.has(b.targetId))).toBe(true);
  });

  it("scoutWeakest는 왕국에 원정하고, 싸우거나 회군한다", () => {
    const r = autoRun(newGame(9, content), SEASONS, "scoutWeakest", content);
    const kingdoms = new Set(content.kingdoms.map((k) => k.id));
    const touched = r.seasons.flatMap((s) => [...s.battles.map((b) => b.targetId), ...s.retreats]);
    expect(touched.length).toBeGreaterThan(0);
    expect(touched.every((id) => kingdoms.has(id))).toBe(true);
  });

  it("8계절 세월 넘기기가 10초 안에 끝난다", () => {
    const t0 = performance.now();
    autoRun(newGame(21, content), SEASONS, "scoutWeakest", content);
    expect(performance.now() - t0).toBeLessThan(10_000);
  }, 15_000);

  it("계절을 넘긴 원정도 다음 계절에 마저 끝낸다", () => {
    let s = freshGame(13, content);
    const units = Object.values(s.player.formation.cells) as string[];
    s = { ...s, clock: { ...s.clock, week: content.campaign.season.weeks - 1 } };
    s = must(
      declareExpedition(s, { kind: "dungeon", id: content.dungeons[0]!.id }, units, [], content),
    );
    s = must(advanceWeek(s, "continue", content));
    expect(s.expeditions[0]!.phase).not.toBe("done");
    const r = autoSeason(s, "idle", content);
    expect(r.state.expeditions[0]?.phase ?? "done").toBe("done");
  });
});

describe("startExpeditionBattle recordEvents", () => {
  it("이벤트를 기록하지 않아도 결과는 같다", () => {
    let s = newGame(17, content);
    const units = Object.values(s.player.formation.cells) as string[];
    s = must(
      declareExpedition(s, { kind: "kingdom", id: content.kingdoms[0]!.id }, units, [], content),
    );
    while (s.expeditions[0]!.phase !== "battle") s = must(advanceWeek(s, "continue", content));
    const run = (recordEvents: boolean) => {
      const session = startExpeditionBattle(s, content, { recordEvents });
      while (!isFinished(session)) stepRound(session);
      return finishBattle(session);
    };
    const full = run(true);
    const fast = run(false);
    expect(fast.events).toHaveLength(0);
    expect(full.events.length).toBeGreaterThan(0);
    expect({ ...fast, events: [] }).toEqual({ ...full, events: [] });
  });
});

/** 3단계 T35: 점령 방침, 요약 확장, 장군만 늙히기. */
describe("세월 넘기기 점령 방침", () => {
  const YEARS6 = 24;

  /** 기본 능력으로는 악마 등급에서도 왕국을 못 이긴다(밸런스는 나중). 점령 흐름을 보려고 능력을 올린다. */
  function strongDemon(seed: number): GameState {
    const s = atRank(freshGame(seed, content), "demon", content);
    for (const u of s.player.units) {
      for (const k of Object.keys(u.stats)) (u.stats as Record<string, number>)[k] = 95;
      u.cohesion = 80;
    }
    return s;
  }

  const runs = Object.fromEntries(
    (["conquestRuin", "conquestVassal", "vassalNeglect"] as const).map((p) => [
      p,
      autoRun(strongDemon(5), YEARS6, p, content),
    ]),
  );

  it("6년(24계절)을 진행하고, 같은 시드면 같은 결과다", () => {
    for (const p of ["conquestRuin", "conquestVassal", "vassalNeglect"] as const) {
      const r = runs[p]!;
      expect(r.seasons).toHaveLength(YEARS6);
      expect(JSON.stringify(autoRun(strongDemon(5), YEARS6, p, content))).toBe(JSON.stringify(r));
    }
    // 왕국의 배치 평가(Q-037) 모의 전투로 길어졌다. 전체 실행에서 기본 5초를 넘긴다.
  }, 60_000);

  it("멸망 위주는 점령한 왕국을 모두 멸망시킨다", () => {
    const last = runs.conquestRuin!.seasons.at(-1)!;
    expect(last.territories.length).toBeGreaterThan(0);
    expect(last.territories.every((t) => t.status === "ruined")).toBe(true);
  });

  it("속국 위주는 속국에 2개를 주둔시키고, 빠진 출전 부대를 채워 원정을 이어 간다", () => {
    const r = runs.conquestVassal!;
    const vassals = r.state.territories;
    const ids = Object.keys(vassals).filter((id) => vassals[id]!.status === "vassal");
    expect(ids.length).toBeGreaterThan(0);
    // 마지막 계절에 막 속국이 된 곳은 원정 부대가 돌아온 다음 계절에 주둔을 채운다(지도 12국, T50).
    const before = new Set(r.seasons.at(-2)!.territories.map((t) => t.id));
    for (const id of ids.filter((x) => before.has(x))) {
      expect(vassals[id]!.garrison, id).toHaveLength(2);
    }
    // 첫 속국이 생긴 뒤에도 싸움이 있다.
    const first = r.seasons.findIndex((s) => s.territories.some((t) => t.status === "vassal"));
    expect(first).toBeGreaterThanOrEqual(0);
    expect(r.seasons.slice(first + 1).some((s) => s.battles.length > 0)).toBe(true);
    expect(r.state.player.units.length).toBeGreaterThan(11);
  });

  it("공성 전투에는 야전 뒤 남은 부대 수가 붙는다 (T36)", () => {
    const battles = runs.conquestRuin!.seasons.flatMap((s) => s.battles);
    const sieges = battles.filter((b) => b.siege !== undefined);
    expect(sieges.length).toBeGreaterThan(0);
    // 공성은 야전 승리 뒤에만 붙으므로 야전이 공성보다 적을 수 없다.
    expect(battles.length - sieges.length).toBeGreaterThanOrEqual(sieges.length);
    for (const b of sieges) {
      expect(b.siege!.playerLeft).toBeGreaterThan(0);
      expect(b.siege!.kingdomLeft).toBeGreaterThanOrEqual(0);
    }
  });

  it("속국 방치는 주둔을 비우고 반란이 난다. 반란 칸은 그 계절 끝 반란이다", () => {
    const r = runs.vassalNeglect!;
    const rebels = r.seasons.flatMap((s) => s.rebels);
    expect(rebels.length).toBeGreaterThan(0);
    for (const s of r.seasons) {
      for (const t of s.territories) if (t.status === "vassal") expect(t.garrison).toBe(0);
    }
  });

  it("요약의 레벨·등급·위협도·명부는 그 계절을 마친 상태와 맞는다", () => {
    const r = runs.conquestRuin!;
    const last = r.seasons.at(-1)!;
    expect(last.level).toBe(r.state.lord.level);
    expect(last.rank).toBe(r.state.lord.rank);
    expect(last.threat).toBe(r.state.lord.threat);
    const active = r.state.player.generals.filter((g) => !g.retired);
    expect(last.roster.active).toBe(active.length);
    const joined = r.seasons.flatMap((s) => s.roster.joined);
    expect(joined.length).toBeGreaterThan(0);
    for (const j of joined) expect(["surrendered", "awakened"]).toContain(j.origin);
  });

  it("등급이 오르면 rankUps에 그 계절이 남는다", () => {
    const start = freshGame(5, content);
    const fiend = content.campaign.levels.ranks.find((x) => x.id === "fiend")!;
    start.lord = { ...start.lord, xp: xpForLevel(fiend.level, content) - 1 };
    const r = autoRun(start, 4, "dungeon", content);
    expect(r.rankUps[0]?.rank).toBe("fiend");
    const i = r.seasons.findIndex(
      (s) =>
        s.clock.year === r.rankUps[0]!.clock.year && s.clock.season === r.rankUps[0]!.clock.season,
    );
    expect(r.seasons[i]!.rank).toBe("fiend");
    expect(i === 0 ? start.lord.rank : r.seasons[i - 1]!.rank).toBe("ember");
  });

  it("6년 점령 세월 넘기기가 30초 안에 끝난다", () => {
    const t0 = performance.now();
    autoRun(strongDemon(8), YEARS6, "conquestVassal", content);
    expect(performance.now() - t0).toBeLessThan(30_000);
  }, 40_000);
});

/** 점령 방침의 사람 흉내(Q-023 뒤): 훈련, 재정찰, 이길 만할 때만 왕국전. */
describe("점령 방침의 육성과 판단", () => {
  const kingdoms = new Set(content.kingdoms.map((k) => k.id));

  it("주둔하지 않은 부대 중 표시 능력이 낮은 부대부터 훈련 한도만큼 열 훈련을 준다", () => {
    const start = freshGame(5, content);
    const limit = drillLimit(start, content);
    const lowest = [...start.player.units]
      .sort((a, b) => unitAbility(a, content) - unitAbility(b, content) || a.id.localeCompare(b.id))
      .slice(0, limit)
      .map((u) => u.id);
    const r = autoSeason(start, "conquestRuin", content);
    const drilled = r.state.player.units.filter((u) => u.drill !== null).map((u) => u.id);
    expect(drilled.sort()).toEqual([...lowest].sort());
    for (const u of r.state.player.units) {
      if (u.drill !== null) expect(["front", "middle", "back"]).toContain(u.drill);
    }
  });

  it("공물이 넉넉하면 훈련 시설을 짓는다", () => {
    const start = freshGame(5, content);
    start.tribute = 1000;
    const r = autoRun(start, 2, "conquestRuin", content);
    expect(r.state.player.facilities.training).toBeGreaterThan(start.player.facilities.training);
  });

  it("왕국과 싸울 수 있으면 리포트 없는 인접 왕국에 정찰대를 보내고, 리포트 없이는 왕국을 치지 않는다", () => {
    const r = autoSeason(newGame(5, content), "conquestRuin", content);
    expect(r.state.log.some((l) => l.kind === "intel.scout")).toBe(true);
    expect(r.summary.battles.some((b) => kingdoms.has(b.targetId))).toBe(false);
  });

  it("리포트 전력 눈금이 내 출전 눈금 이상이면 치지 않고, 낮으면 친다", () => {
    const s = autoSeason(newGame(5, content), "conquestRuin", content).state;
    expect(Object.keys(s.intel).length).toBeGreaterThan(0);
    const withGauge = (g: number) => {
      const c = structuredClone(s);
      for (const id of Object.keys(c.intel)) c.intel[id]!.snapshot.powerGauge = g;
      return c;
    };
    const strong = autoSeason(withGauge(10), "conquestRuin", content);
    expect(strong.summary.battles.some((b) => kingdoms.has(b.targetId))).toBe(false);
    const weak = autoSeason(withGauge(1), "conquestRuin", content);
    expect(weak.summary.battles.some((b) => kingdoms.has(b.targetId))).toBe(true);
  });
});

describe("ageGeneralsOnly", () => {
  it("나이만 N년 흘리고 시계·공물은 그대로다. 같은 상태면 같은 결과다", () => {
    const start = freshGame(5, content);
    const r = ageGeneralsOnly(start, 30, content);
    expect(r.state.clock).toEqual(start.clock);
    expect(r.state.tribute).toBe(start.tribute);
    // 은퇴하면 그해부터 나이를 더 먹지 않는다. 은퇴하지 않은 장군은 30년을 다 먹는다.
    for (const g of start.player.generals) {
      const after = r.state.player.generals.find((x) => x.id === g.id)!;
      if (after.retired) expect(after.age).toBeLessThanOrEqual(g.age + 30);
      else expect(after.age).toBe(g.age + 30);
      expect(after.age).toBeGreaterThan(g.age);
    }
    for (const name of r.retired) {
      expect(r.state.player.generals.find((g) => g.name === name)!.retired).toBe(true);
    }
    expect(r.retired.length).toBeGreaterThan(0);
    expect(JSON.stringify(ageGeneralsOnly(start, 30, content))).toBe(JSON.stringify(r));
  });
});

describe("싸우는 방법 (T106 측정)", () => {
  const run = (war?: AutoWarOptions) => {
    let s = newGame(3, content);
    const battles: string[] = [];
    for (let i = 0; i < 4; i += 1) {
      const r = autoSeason(s, "conquestVassal", content, NO_FAMILY, NO_WORLD, war);
      s = r.state;
      battles.push(...r.summary.battles.map((b) => b.targetId));
    }
    return { state: JSON.stringify(s), battles, confirms: count(s, "intel.confirm") };
  };
  const count = (s: GameState, kind: string) => s.log.filter((l) => l.kind === kind).length;
  const attack: AutoWarOptions["attack"] = (s, id) => s.intel[id] !== undefined;

  it("고르지 않으면 늘 방벽인 기본 방침과 같다", () => {
    expect(run({ formation: "fixed" }).state).toBe(run().state);
  });

  it("confirm만 확인 정찰을 하고, 같은 시드면 같은 결과다", () => {
    const confirm = run({ formation: "confirm", attack });
    expect(confirm.confirms).toBeGreaterThan(0);
    expect(confirm.state).toBe(run({ formation: "confirm", attack }).state);
    expect(run({ formation: "advice", attack }).confirms).toBe(0);
  });

  it("attack이 거부한 왕국은 치지 않는다", () => {
    const ids = new Set(content.kingdoms.map((k) => k.id));
    const none = run({ formation: "fixed", attack: () => false });
    expect(none.battles.some((id) => ids.has(id))).toBe(false);
  });

  it("potential은 창설 능력이 높은 부대부터, 다 자란 부대는 빼고 훈련한다", () => {
    const s = newGame(3, content);
    const [strong, done] = s.player.units;
    strong!.foundStat = 72;
    done!.foundStat = 90;
    for (const k of Object.keys(done!.stats) as (keyof NonNullable<typeof done>["stats"])[])
      done!.stats[k] = 115;
    done!.cohesion = 100;
    const drilled = trainArmy(s, content, "potential").player.units.filter((u) => u.drill !== null);
    expect(drilled.map((u) => u.id)).toContain(strong!.id);
    expect(drilled.map((u) => u.id)).not.toContain(done!.id);
    expect(drilled.length).toBeLessThanOrEqual(drillLimit(s, content));
  });
});
