import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { finishBattle, isFinished, stepRound } from "@engine/battle/simulate";
import type { BattleResult, EndReason, Side, StatBlock } from "@engine/battle/types";
import {
  advanceWeek,
  declareExpedition,
  resolveExpeditionBattle,
  setExpeditionFormation,
  siegeOptions,
  startExpeditionBattle,
  takeSurrender,
  willSurrender,
} from "@game/expedition";
import { deployView } from "@game/deployView";
import { foundUnit } from "@game/facilities";
import { atRank } from "@game/levels";
import { newGame } from "@game/newGame";
import type { Result } from "@game/result";
import { parseSave, serializeGame, shouldAutosave } from "@game/save";
import { endSeason } from "@game/season";
import type { GameState, RankId } from "@game/types";

/** 3단계 T31: 원정에 공성 붙이기. 기획서 4.3, 13.4.1절. */

const content = loadContent();
const TARGET = "edel";

function must(r: Result<GameState>): GameState {
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

/** 시작 로스터 11개에 예비대 2개를 창설해 붙인다. */
function withReserves(state: GameState): GameState {
  let s = { ...state, tribute: 10_000 };
  s = must(foundUnit(s, "shield", content));
  s = must(foundUnit(s, "archer", content));
  return s;
}

/** 그 등급으로 원정을 선포하고 도착(야전 대기)까지 간다. */
function arrive(rank: RankId, seed = 3, tweak?: (s: GameState) => GameState): GameState {
  let s = withReserves(atRank(newGame(seed, content), rank, content));
  if (tweak !== undefined) s = tweak(s);
  const cells = Object.values(s.player.formation.cells) as string[];
  const reserves = s.player.units.map((u) => u.id).filter((id) => !cells.includes(id));
  s = must(declareExpedition(s, { kind: "kingdom", id: TARGET }, cells, reserves, content));
  while (s.expeditions[0]!.phase !== "battle") s = must(advanceWeek(s, "continue", content));
  return s;
}

function fake(winner: Side, reason: EndReason, outA: string[] = [], outB: string[] = []) {
  const r: BattleResult = {
    winner,
    reason,
    endRound: 4,
    duels: [],
    survivors: { a: 11 - outA.length, b: 11 - outB.length },
    outUnits: { a: outA, b: outB },
    fielded: { a: [], b: [] },
    stood: { a: [], b: [] },
    fallenGenerals: [],
    events: [],
  };
  return r;
}

function fight(s: GameState): { state: GameState; result: BattleResult } {
  const session = startExpeditionBattle(s, content, { recordEvents: false });
  while (!isFinished(session)) stepRound(session);
  const result = finishBattle(session);
  return { state: must(resolveExpeditionBattle(s, result, content)), result };
}

function kingdomCells(s: GameState): string[] {
  return Object.values(s.kingdoms[TARGET]!.formation.cells) as string[];
}

/** 원정 중이면 그 원정의 편성(5단계 T52), 아니면 본거지 출전 편성의 칸에 선 부대. */
function playerCells(s: GameState): string[] {
  const exp = s.expeditions.find((e) => e.phase !== "done");
  return Object.values((exp?.formation ?? s.player.formation).cells) as string[];
}

/** 플레이어 군대를 크게 키운다(전투 결과를 확실히 하려는 테스트 장치). */
function strong(s: GameState): GameState {
  const stats = (v: number): StatBlock => ({
    hp: v,
    def: v,
    thr: v,
    atk: v,
    crit: v,
    mind: v,
    spd: v,
    sup: v,
  });
  return {
    ...s,
    player: {
      ...s.player,
      units: s.player.units.map((u) => ({ ...u, stats: stats(95), foundStat: 95, cohesion: 95 })),
    },
  };
}

/** 야전에서 이기고, 성에 나올 왕국 부대를 left개만 남긴 채 공성 앞까지 간다. */
function broken(left: number, seed = 3, outA: string[] = []): GameState {
  const s = arrive("demon", seed, strong);
  const ids = s.kingdoms[TARGET]!.units.map((u) => u.id);
  const gone = ids.slice(0, ids.length - left);
  const won = must(resolveExpeditionBattle(s, fake("a", "rout", outA, gone), content));
  return must(advanceWeek(won, "continue", content));
}

describe("성의 항복 (T156, Q-108)", () => {
  const limit = content.balance.outcome.routAtOrBelow;

  it("패주 기준 이하로 남은 성은 싸워도 첫 라운드에 끝나고, 항복은 그 전투와 같은 상태를 남긴다", () => {
    for (const seed of [3, 4, 5, 6]) {
      const s = broken(limit, seed);
      expect(willSurrender(s, s.expeditions[0]!, content)).toBe(true);
      const fought = fight(s);
      expect(fought.result).toMatchObject({ winner: "b", reason: "rout", endRound: 1 });
      const yielded = must(takeSurrender(s, content));
      expect(yielded.expeditions[0]!.phase).toBe("conquest");
      expect(yielded).toEqual(fought.state);
    }
  });

  it("하나라도 더 남았으면 항복하지 않는다", () => {
    const s = broken(limit + 1);
    expect(willSurrender(s, s.expeditions[0]!, content)).toBe(false);
    expect(takeSurrender(s, content)).toEqual({ ok: false, error: "noSurrender" });
  });

  it("공성 주가 되기 전에는 받을 수 없고, 우리도 패주 기준 이하면 싸운다", () => {
    const early = arrive("demon", 3, strong);
    const ids = early.kingdoms[TARGET]!.units.map((u) => u.id);
    const won = must(
      resolveExpeditionBattle(early, fake("a", "rout", [], ids.slice(limit)), content),
    );
    expect(willSurrender(won, won.expeditions[0]!, content)).toBe(true);
    expect(takeSurrender(won, content)).toEqual({ ok: false, error: "noSurrender" });

    const all = [...early.expeditions[0]!.units, ...early.expeditions[0]!.reserves];
    const worn = broken(limit, 3, all.slice(limit));
    expect(willSurrender(worn, worn.expeditions[0]!, content)).toBe(false);
  });
});

describe("원정에 공성 붙이기 (작업 지시서 T31)", () => {
  it("통합: 야전 → 공성 → 승리 → 점령 선택", () => {
    let s = arrive("demon", 3, strong);
    const field = fight(s);
    expect(field.result.winner).toBe("a");
    s = field.state;
    expect(s.expeditions[0]!.phase).toBe("siege");
    expect(s.expeditions[0]!.weeksLeftInPhase).toBe(1);
    expect(s.expeditions[0]!.result).toBeUndefined();
    // 공성 전에는 배상이 없다(공성을 포기할 때 받는다). 야전 경험은 받는다.
    expect(s.log.some((l) => l.kind === "reward.kingdom")).toBe(false);
    expect(s.lord.xp).toBeGreaterThan(0);

    // 다음 주에 공성. 그 주가 되기 전에는 배치할 수 없다.
    expect(setExpeditionFormation(s, s.player.formation.cells, [], content).ok).toBe(false);
    const week = s.clock.week;
    s = must(advanceWeek(s, "continue", content));
    expect(s.clock.week).toBe(week + 1);
    expect(s.expeditions[0]!.weeksLeftInPhase).toBe(0);
    expect(advanceWeek(s, "continue", content)).toEqual({ ok: false, error: "battlePending" });

    // 배치 화면: 공성 정보, 이탈 부대는 없다.
    const view = deployView(s, content)!;
    expect(view.siege).toEqual({ gateHp: 300, wall: 10 });
    const out = new Set(s.expeditions[0]!.siege!.playerOut);
    expect(view.pool.some((u) => out.has(u.id))).toBe(false);

    const session = startExpeditionBattle(s, content, { recordEvents: false });
    expect(session.input.siege).toEqual(siegeOptions(TARGET, content));
    // 수비는 a(왕국), 공격은 b(플레이어).
    const kingdomIds = new Set(s.kingdoms[TARGET]!.units.map((u) => u.id));
    expect(session.input.a.units.every((u) => kingdomIds.has(u.id))).toBe(true);
    expect(session.input.b.units.map((u) => u.id).sort()).toEqual(playerCells(s).sort());

    const siege = fight(s);
    expect(siege.result.winner).toBe("b");
    s = siege.state;
    expect(s.expeditions[0]!.phase).toBe("conquest");
    expect(s.expeditions[0]!.result).toEqual({ won: true, reason: siege.result.reason });
    // 점령 선택을 기다린다(T32). 계속은 거부된다.
    expect(advanceWeek(s, "continue", content)).toEqual({ ok: false, error: "conquestPending" });
    // 공성은 battleHistory에 넣지 않는다(야전 하나만).
    expect(s.battleHistory.filter((b) => b.kingdomId === TARGET)).toHaveLength(1);
  });

  it("야전에서 이탈한 부대는 양쪽 모두 공성 입력에 없다", () => {
    const s0 = arrive("demon");
    const pOut = playerCells(s0).slice(0, 2);
    const kOut = kingdomCells(s0).slice(0, 3);
    let s = must(resolveExpeditionBattle(s0, fake("a", "rout", pOut, kOut), content));
    expect(s.expeditions[0]!.siege).toEqual({
      field: { won: true, reason: "rout" },
      playerOut: pOut,
      kingdomOut: kOut,
    });
    s = must(advanceWeek(s, "continue", content));
    const session = startExpeditionBattle(s, content, { recordEvents: false });
    const kingdomIn = [
      ...session.input.a.units.map((u) => u.id),
      ...(session.input.a.reserves ?? []).map((u) => u.id),
    ];
    const playerIn = [
      ...session.input.b.units.map((u) => u.id),
      ...(session.input.b.reserves ?? []).map((u) => u.id),
    ];
    for (const id of kOut) expect(kingdomIn).not.toContain(id);
    for (const id of pOut) expect(playerIn).not.toContain(id);
    // 플레이어는 예비대 2개로 빈 두 칸을 채워 11칸이 된다. 잿불의 궁대 1개가 예비대로 남는다.
    expect(session.input.b.units).toHaveLength(11);
    expect(session.input.b.reserves).toHaveLength(1);
    // 왕국은 남은 부대로 편성을 다시 돌렸다.
    expect(session.input.a.units.length).toBe(
      Math.min(11, s.kingdoms[TARGET]!.units.length - kOut.length),
    );
  });

  it("이탈한 부대는 공성에 못 나오지만 원정과 함께 있다(훈련에서 빠지고 병영 명령을 못 받는다)", () => {
    const s0 = arrive("demon");
    const pOut = playerCells(s0).slice(0, 1);
    let s = must(resolveExpeditionBattle(s0, fake("a", "rout", pOut, []), content));
    expect(s.expeditions[0]!.units).not.toContain(pOut[0]);
    expect(s.expeditions[0]!.reserves).not.toContain(pOut[0]);
    const awayBefore = s.awayWeeks[pOut[0]!] ?? 0;
    s = must(advanceWeek(s, "continue", content));
    expect(s.awayWeeks[pOut[0]!]).toBe(awayBefore + 1);
    // 배치 화면에서 이탈한 부대를 넣으면 거부된다.
    const cells = { ...s.player.formation.cells };
    const firstCell = Object.keys(cells)[0] as keyof typeof cells;
    cells[firstCell] = pOut[0]!;
    expect(setExpeditionFormation(s, cells, [], content).ok).toBe(false);
  });

  it("왕국 부대가 11개 아래로 줄면 칸을 비운다", () => {
    const s0 = arrive("demon");
    const k = s0.kingdoms[TARGET]!;
    const keep = 7;
    const kOut = k.units.slice(0, k.units.length - keep).map((u) => u.id);
    let s = must(resolveExpeditionBattle(s0, fake("a", "rout", [], kOut), content));
    s = must(advanceWeek(s, "continue", content));
    const session = startExpeditionBattle(s, content, { recordEvents: false });
    expect(session.input.a.units).toHaveLength(keep);
    expect(session.input.a.reserves).toHaveLength(0);
  });

  it("공성 직전 확인 정찰은 거부되고, 야전에서 본 목록이 등급 2 리포트로 남는다", () => {
    const s0 = arrive("demon");
    const seen = kingdomCells(s0);
    const s = must(resolveExpeditionBattle(s0, fake("a", "rout"), content));
    const report = s.intel[TARGET]!;
    expect(report.level).toBe(2);
    expect(report.takenLevel).toBe(2);
    expect(report.takenAt).toEqual(s.clock);
    const snap = report.snapshot;
    expect(snap.level).toBe(2);
    if (snap.level !== 2) return;
    const names = new Map(s.kingdoms[TARGET]!.units.map((u) => [u.id, u.name]));
    expect(snap.units.map((u) => u.name).sort()).toEqual(seen.map((id) => names.get(id)!).sort());
    expect(advanceWeek(s, "confirmScout", content)).toEqual({
      ok: false,
      error: "siegeNoScout",
    });
    const next = must(advanceWeek(s, "continue", content));
    expect(advanceWeek(next, "confirmScout", content)).toEqual({
      ok: false,
      error: "siegeNoScout",
    });
  });

  it("이탈 부대 때문에 공성 편성이 11칸이 안 되어도, 돌아오면 출전 편성이 다시 11칸이다", () => {
    const s0 = arrive("demon");
    // 예비대(3)보다 많은 부대가 이탈해 공성 편성이 10칸이 된다.
    const pOut = playerCells(s0).slice(0, 4);
    let s = must(resolveExpeditionBattle(s0, fake("a", "rout", pOut), content));
    expect(playerCells(s)).toHaveLength(10);
    s = must(advanceWeek(s, "retreat", content));
    while (s.expeditions[0]!.phase !== "done") s = must(advanceWeek(s, "continue", content));
    expect(playerCells(s)).toHaveLength(11);
    // 이탈한 4개는 빈 칸 하나와 예비대(상한까지)로 돌아온다.
    for (const id of pOut)
      expect([...playerCells(s), ...s.player.formation.reserves]).toContain(id);
    // 다음 원정을 지금 편성 그대로 선포할 수 있다(같은 계절이라 다른 왕국).
    const next = declareExpedition(
      { ...s, decisionsLeft: 3 },
      { kind: "kingdom", id: "bern" },
      playerCells(s),
      s.player.formation.reserves,
      content,
    );
    expect(next.ok ? "ok" : next.error).toBe("ok");
  });

  it("이 수정 전에 11칸이 안 된 채 저장된 편성은 원정이 없는 계절 끝에 다시 찬다", () => {
    const s = atRank(newGame(3, content), "demon", content);
    const cells = { ...s.player.formation.cells };
    delete cells[Object.keys(cells)[0] as keyof typeof cells];
    const broken = { ...s, player: { ...s.player, formation: { cells, reserves: [] } } };
    expect(playerCells(broken)).toHaveLength(10);
    expect(playerCells(endSeason(broken, content))).toHaveLength(11);
  });

  it("배상받고 회군하면 흉마귀의 야전 승리와 같다", () => {
    const s0 = arrive("demon");
    const siege = must(resolveExpeditionBattle(s0, fake("a", "frontLanes"), content));
    const back = must(advanceWeek(siege, "retreat", content));
    expect(back.expeditions[0]!.phase).toBe("return");
    expect(back.expeditions[0]!.result).toEqual({ won: true, reason: "frontLanes" });
    const def = content.kingdoms.find((d) => d.id === TARGET)!;
    expect(back.log.filter((l) => l.kind === "reward.kingdom")).toEqual([
      { when: siege.clock, kind: "reward.kingdom", amount: def.production },
    ]);

    // 흉마귀: 같은 야전 승리가 곧바로 배상과 회군이 된다. 경험도 같다.
    const f0 = arrive("fiend");
    const fiend = must(resolveExpeditionBattle(f0, fake("a", "frontLanes"), content));
    expect(fiend.expeditions[0]!.phase).toBe("return");
    expect(fiend.expeditions[0]!.siege).toBeUndefined();
    expect(fiend.log.filter((l) => l.kind === "reward.kingdom")).toHaveLength(1);
    expect(fiend.lord.xp - f0.lord.xp).toBe(siege.lord.xp - s0.lord.xp);
  });

  it("흉마귀 등급에서는 공성 선택지가 없다", () => {
    const f0 = arrive("fiend");
    const s = must(resolveExpeditionBattle(f0, fake("a", "rout"), content));
    expect(s.expeditions[0]!.phase).not.toBe("siege");
    expect(s.expeditions[0]!.siege).toBeUndefined();
    delete s.prologue; // 탈환전을 마친 판(T49)
    expect(deployView(s, content)).toBeUndefined();
  });

  it("야전에서 지면 공성 없이 회군한다", () => {
    const s0 = arrive("demon");
    const s = must(resolveExpeditionBattle(s0, fake("b", "rout"), content));
    expect(s.expeditions[0]!.phase).toBe("return");
    expect(s.expeditions[0]!.siege).toBeUndefined();
  });

  it("공성에서 지면 회군하고, 같은 계절에 다시 원정할 수 없다", () => {
    let s = must(resolveExpeditionBattle(arrive("demon"), fake("a", "rout"), content));
    s = must(advanceWeek(s, "continue", content));
    s = must(resolveExpeditionBattle(s, fake("a", "siegeHeld"), content));
    expect(s.expeditions[0]!.phase).toBe("return");
    expect(s.expeditions[0]!.result).toEqual({ won: false, reason: "siegeHeld" });
    expect(s.log.some((l) => l.kind === "reward.kingdom")).toBe(false);
  });

  it("공성의 장군 사망은 플레이어가 진영 b다", () => {
    let s = must(resolveExpeditionBattle(arrive("demon"), fake("a", "rout"), content));
    s = must(advanceWeek(s, "continue", content));
    // 공성에 선 부대 하나에 장군을 붙여 둔다.
    const ledId = s.expeditions[0]!.units[0]!;
    s = {
      ...s,
      player: {
        ...s.player,
        units: s.player.units.map((u) => (u.id === ledId ? { ...u, generalId: "p-g1" } : u)),
      },
    };
    const led = s.player.units.find((u) => u.id === ledId)!;
    const r: BattleResult = {
      ...fake("b", "gateBroken"),
      fallenGenerals: [{ generalId: led.generalId!, side: "b", diedRoll: true }],
    };
    const after = must(resolveExpeditionBattle(s, r, content));
    expect(after.player.generals.some((g) => g.id === led.generalId)).toBe(false);
  });

  it("공성을 앞둔 상태와 점령 선택을 기다리는 상태는 자동 저장하고, 저장하고 불러와도 같다", () => {
    const s0 = arrive("demon");
    const s1 = must(resolveExpeditionBattle(s0, fake("a", "rout"), content));
    expect(shouldAutosave(s0, s1)).toBe(true);
    const s2 = must(advanceWeek(s1, "continue", content));
    expect(shouldAutosave(s1, s2)).toBe(true);
    const s3 = must(resolveExpeditionBattle(s2, fake("b", "gateBroken"), content));
    expect(shouldAutosave(s2, s3)).toBe(true);
    for (const s of [s1, s2, s3]) {
      const back = parseSave(serializeGame(s), content);
      expect(back.ok && back.state).toEqual(s);
    }
  });

  it("공성 입력: 규모별 성문, 성벽은 왕국 수치 + 문화 보정", () => {
    expect(siegeOptions("edel", content)).toMatchObject({ gateHp: 300, wall: 10 });
    // 베른은 기사 문화라 +10.
    expect(siegeOptions("bern", content)).toMatchObject({ gateHp: 300, wall: 20 });
    expect(siegeOptions("kron", content).wall).toBe(10);
  });
});
