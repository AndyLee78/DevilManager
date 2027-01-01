import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { t } from "@content/text";
import type { BattleResult, CellId, Side } from "@engine/battle/types";
import { finishBattle, isFinished, stepRound } from "@engine/battle/simulate";
import { deployView } from "@game/deployView";
import {
  advanceWeek,
  battleExpedition,
  declareExpedition,
  resolveExpeditionBattle,
} from "@game/expedition";
import { assignFormation } from "@game/formation";
import { currentGoal, nextGuide } from "@game/guide";
import { keepAlerts } from "@game/keepAlerts";
import { BEATS } from "@game/kingdomAi";
import { newGame } from "@game/newGame";
import { autoPrologue } from "@game/prologue";
import { parseSave, serializeGame, shouldAutosave } from "@game/save";
import { expeditionOdds } from "@game/odds";
import { applyDecision, endSeason } from "@game/season";
import type { GameState } from "@game/types";
import {
  resolveVanguard,
  setVanguardFormation,
  startVanguardBattle,
  vanguardArmy,
  vanguardError,
} from "@game/vanguard";

/** T75: 이웃 왕국의 선발대(첫 30분의 이야기 야전, Q-042). */

const content = loadContent();
const v = content.campaign.vanguard;

function must<T>(r: { ok: true; state: T } | { ok: false; error: string }): T {
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

function fake(winner: Side): BattleResult {
  return {
    winner,
    reason: "rout",
    endRound: 4,
    duels: [],
    survivors: { a: 3, b: 3 },
    outUnits: { a: [], b: [] },
    fielded: { a: [], b: [] },
    stood: { a: [], b: [] },
    fallenGenerals: [],
    events: [],
  };
}

/** 탈환전을 이기고 첫 봄을 넘긴 판. */
function summer(seed = 1): GameState {
  const s = endSeason(autoPrologue(newGame(seed, content), content, 20), content);
  expect(s.clock).toMatchObject({ year: 1, season: 1 });
  return s;
}

describe("나타나고 물러간다", () => {
  it("첫해 여름에만 나타나고, 싸우지 않으면 계절이 끝나며 물러간다", () => {
    const spring = autoPrologue(newGame(1, content), content, 20);
    expect(spring.vanguard).toBeUndefined();
    const s = summer();
    expect(s.vanguard).toEqual({ attempts: 0 });
    expect(s.news.some((n) => n.textKey === "news.war.vanguard.arrive")).toBe(true);
    let next = endSeason(s, content);
    expect(next.vanguard).toBeUndefined();
    expect(next.news.some((n) => n.textKey === "news.war.vanguard.leave")).toBe(true);
    // 다음 해 여름에는 오지 않는다.
    for (let i = 0; i < 4; i += 1) {
      next = endSeason(next, content);
      expect(next.vanguard).toBeUndefined();
    }
  });

  it("탈환전이 남았거나 이미 흉마귀면 나타나지 않는다", () => {
    expect(endSeason(newGame(1, content), content).vanguard).toBeUndefined();
    const fiend = autoPrologue(newGame(1, content), content, 20);
    fiend.lord.xp = 5000;
    expect(endSeason(fiend, content).vanguard).toBeUndefined();
  });

  it("나타나는 일은 게임 rng와 왕국을 바꾸지 않는다", () => {
    const spring = autoPrologue(newGame(1, content), content, 20);
    const off = structuredClone(content);
    off.campaign.start = { ...off.campaign.start, year: 99 };
    const a = endSeason(spring, content);
    const b = endSeason(spring, off);
    expect(a.vanguard).toBeDefined();
    expect(b.vanguard).toBeUndefined();
    expect(a.rngState).toEqual(b.rngState);
    expect(a.kingdoms).toEqual(b.kingdoms);
  });
});

describe("싸움", () => {
  it("데이터의 고정 편성이 그 왕국이 자주 쓰는 전술의 칸에 선다", () => {
    const cells = vanguardArmy(content).units.map((u) => u.cell);
    expect(cells).toEqual(v.army.units.map((u) => u.cell));
    expect([...cells].sort()).toEqual(content.tactics.wings.map((c) => c.cell).sort());
    const scouted = scout(summer());
    const snap = scouted.intel[v.kingdom]!.snapshot;
    expect("usualTactic" in snap && snap.usualTactic).toBe("wings");
  });

  it("이기면 변방 던전의 경험과 공물을 받고 선발대가 사라진다. 결정과 왕국은 그대로다", () => {
    const s = summer();
    const won = must(resolveVanguard(s, fake("a"), content));
    expect(won.vanguard).toBeUndefined();
    expect(won.lord.xp - s.lord.xp).toBe(content.campaign.xp.frontierDungeon);
    expect(won.tribute - s.tribute).toBe(v.reward.tribute);
    expect(won.log.at(-1)).toMatchObject({ kind: "reward.vanguard", amount: v.reward.tribute });
    expect(won.decisionsLeft).toBe(s.decisionsLeft);
    expect(won.kingdoms).toEqual(s.kingdoms);
    expect(won.lord.threat).toBe(s.lord.threat);
    expect(shouldAutosave(s, won)).toBe(true);
    expect(resolveVanguard(won, fake("a"), content)).toEqual({ ok: false, error: "noVanguard" });
    // 이긴 뒤 계절이 끝나도 「물러갔다」는 소식은 없다.
    const after = endSeason(won, content);
    expect(after.news.some((n) => n.textKey === "news.war.vanguard.leave")).toBe(false);
  });

  it("져도 진 횟수 말고는 아무것도 바뀌지 않고, 다른 무작위로 다시 싸운다", () => {
    const s = summer();
    const lost = must(resolveVanguard(s, fake("b"), content));
    expect(lost).toEqual({ ...s, vanguard: { attempts: 1 } });
    const result = (g: GameState) => {
      const b = startVanguardBattle(g, content);
      while (!isFinished(b)) stepRound(b);
      return finishBattle(b);
    };
    expect(result(s)).toEqual(result(s));
    expect(result(lost).events).not.toEqual(result(s).events);
  });

  it("원정이나 반란이 있으면 싸울 수 없고, 배치는 출전 11부대를 검사한다", () => {
    const s = summer();
    expect(vanguardError(s)).toBeUndefined();
    const f = s.player.formation;
    const cells = Object.values(f.cells) as string[];
    const out = must(
      declareExpedition(s, { kind: "dungeon", id: "ruinedWatch" }, cells, f.reserves, content),
    );
    expect(vanguardError(out)).toBe("expeditionBusy");
    expect(deployView(out, content)).toBeUndefined();
    const rebels = structuredClone(s);
    rebels.rebellions = [{ kingdomId: "bern" }] as GameState["rebellions"];
    expect(vanguardError(rebels)).toBe("rebellionPending");
    const short = { ...f.cells };
    delete short[Object.keys(short)[0] as CellId];
    expect(setVanguardFormation(s, short, [], content)).toEqual({
      ok: false,
      error: "sortieCount",
    });
    expect(must(setVanguardFormation(s, f.cells, f.reserves, content)).player.formation).toEqual(f);
  });

  it("세이브에 남는다", () => {
    const s = must(resolveVanguard(summer(), fake("b"), content));
    expect(must(parseSave(serializeGame(s), content)).vanguard).toEqual({ attempts: 1 });
  });
});

function marchHome(state: GameState): GameState {
  let g = state;
  for (let i = 0; i < 20 && g.expeditions.some((e) => e.phase !== "done"); i += 1) {
    g = battleExpedition(g)
      ? must(resolveExpeditionBattle(g, fake("a"), content))
      : must(advanceWeek(g, "continue", content));
  }
  return g;
}

/** 여름에 에델을 정찰해 이번 계절의 등급 2 리포트를 받은 판. */
function scout(s: GameState): GameState {
  let seed = s;
  for (let i = 0; i < 20; i += 1) {
    let g = structuredClone(seed);
    g = must(applyDecision(g, { kind: "scout", kingdomId: v.kingdom, mode: "scout" }, content));
    const f = g.player.formation;
    const cells = Object.values(f.cells) as string[];
    g = must(
      declareExpedition(g, { kind: "dungeon", id: "jackalDen" }, cells, f.reserves, content),
    );
    g = marchHome(g);
    const r = g.intel[v.kingdom];
    if (r !== undefined && r.level >= 2) return g;
    seed = summer(i + 2);
  }
  throw new Error("no report");
}

describe("화면에 넘기는 것", () => {
  it("리포트가 없으면 안개, 등급 2면 선발대의 목록과 전술, 한 번 지면 칸 배치", () => {
    const s = summer();
    const fog = deployView(s, content)!;
    expect(fog).toMatchObject({ targetKind: "vanguard", targetId: v.kingdom, fieldSize: 11 });
    expect(fog.enemy).toEqual({ kind: "fog", level: 0 });

    const known = deployView(scout(s), content)!.enemy;
    expect(known.kind).toBe("fog");
    if (known.kind === "fog") {
      expect(known.usualTactic).toBe("wings");
      expect(known.list!.map((u) => u.troop)).toEqual(v.army.units.map((u) => u.troop));
    }

    const lost = must(resolveVanguard(s, fake("b"), content));
    const seen = deployView(lost, content)!.enemy;
    expect(seen.kind).toBe("silhouette");
    if (seen.kind === "silhouette") {
      expect(Object.keys(seen.cells).sort()).toEqual(v.army.units.map((u) => u.cell).sort());
    }
  });

  it("거점 알림, 지금 목표, 처음 한 번의 안내", () => {
    const s = summer();
    expect(keepAlerts(s, content)).toContainEqual({
      place: "throne",
      reason: "vanguard",
      count: 1,
    });
    expect(currentGoal(s, content).key).toBe("goal.vanguard");
    const g = { ...s, guide: { seen: ["hqFirst"], off: false } };
    expect(nextGuide(g, "hq", content)).toBe("vanguardFirst");
    const won = must(resolveVanguard(g, fake("a"), content));
    expect(currentGoal(won, content).key).toBe("goal.ember");
  });

  it("안내는 승산이 우세한 던전부터 권한다(T183)", () => {
    const s = summer();
    const units = Object.values(s.player.formation.cells) as string[];
    const mark = (id: string) => expeditionOdds(s, { kind: "dungeon", id }, units, content).mark;
    expect(mark("ruinedWatch")).toBe("good");
    // 들개 굴은 시작 편성으로 늘 지고, 배치를 맞추면 대체로 이긴다.
    expect(mark("jackalDen")).toBe("even");
    const text = t("tutorial.vanguardFirst");
    const at = (id: string) => text.indexOf(t(`dungeon.${id}`));
    expect(at("ruinedWatch")).toBeGreaterThan(-1);
    expect(at("ruinedWatch")).toBeLessThan(at("jackalDen"));
  });
});

describe("승률 (T75 완료 기준)", () => {
  it("리포트가 가리키는 대응 전술은 시작 편성보다 훨씬 자주 이긴다", () => {
    const n = 60;
    let home = 0;
    let counter = 0;
    const wins = (g: GameState) => {
      const b = startVanguardBattle(g, content, { recordEvents: false });
      while (!isFinished(b)) stepRound(b);
      return finishBattle(b).winner === "a";
    };
    for (let seed = 1; seed <= n; seed += 1) {
      const s = summer(seed);
      if (wins(s)) home += 1;
      const g = structuredClone(s);
      g.player.formation = assignFormation(g.player.units, BEATS.wings, content);
      if (wins(g)) counter += 1;
    }
    console.log(`선발대전: 시작 편성 ${home}/${n}, 대응 전술 ${counter}/${n}`);
    expect(counter / n).toBeGreaterThanOrEqual(0.65);
    expect((counter - home) / n).toBeGreaterThanOrEqual(0.25);
  }, 60000);
});
