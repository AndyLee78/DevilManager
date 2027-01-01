import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { finishBattle, isFinished, stepRound } from "@engine/battle/simulate";
import type { BattleResult } from "@engine/battle/types";
import { assignGeneral } from "@game/barracks";
import { chronicle } from "@game/chronicle";
import {
  advanceWeek,
  declareExpedition,
  resolveExpeditionBattle,
  startExpeditionBattle,
  type ExpeditionTarget,
} from "@game/expedition";
import { mapView } from "@game/forecast";
import {
  atRank,
  barracksCap,
  canSiege,
  hasBeatenKingdom,
  levelForXp,
  rankForLevel,
  rankUnlocks,
  rankUps,
  xpProgress,
  withRankBonus,
  xpForLevel,
} from "@game/levels";
import { newGame } from "@game/newGame";
import type { Result } from "@game/result";
import { parseSave, serializeGame } from "@game/save";
import { applyDecision, endSeason } from "@game/season";
import type { GameState, RankId } from "@game/types";
import { generalFromAbility } from "@game/units";

/** 3단계 T28: 레벨, 경험, 등급. 기획서 5장, 데이터 명세 9.3 levels·xp. */

const content = loadContent();
const xp = content.campaign.xp;

function must(r: Result<GameState>): GameState {
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

function at(rank: RankId, seed = 1): GameState {
  return atRank(newGame(seed, content), rank, content);
}

/** 왕국을 이긴 적이 있는 판. */
function beaten(s: GameState): GameState {
  chronicle(s, "fieldWon", { place: "sael" });
  return s;
}

function sortie(s: GameState): string[] {
  return Object.values(s.player.formation.cells) as string[];
}

function declare(s: GameState, target: ExpeditionTarget): Result<GameState> {
  return declareExpedition(s, target, sortie(s), [], content);
}

/** 도착할 때까지 행군한다. */
function arrive(s: GameState): GameState {
  let cur = s;
  while (cur.expeditions[0]!.phase !== "battle") cur = must(advanceWeek(cur, "continue", content));
  return cur;
}

/** 전투를 실제로 돌리되 승패만 정해서 결과를 처리한다. 경험 계산을 보려는 것이라 승패를 고정한다. */
function settleBattle(s: GameState, winner: "a" | "b"): GameState {
  const session = startExpeditionBattle(s, content, { recordEvents: false });
  while (!isFinished(session)) stepRound(session);
  const result: BattleResult = { ...finishBattle(session), winner, reason: "rout" };
  return must(resolveExpeditionBattle(s, result, content));
}

describe("레벨과 누적 경험 (기획서 5장 표)", () => {
  it("레벨별 누적 필요 경험: 5까지 360, 16까지 2,340, 24까지 4,692, 32까지 7,812, 40까지 11,700", () => {
    expect(xpForLevel(1, content)).toBe(0);
    expect(xpForLevel(2, content)).toBe(72);
    expect(xpForLevel(5, content)).toBe(360);
    expect(xpForLevel(16, content)).toBe(2340);
    expect(xpForLevel(24, content)).toBe(4692);
    expect(xpForLevel(32, content)).toBe(7812);
    expect(xpForLevel(40, content)).toBe(11700);
  });

  it("경계: 359는 레벨 4, 360은 레벨 5", () => {
    expect(levelForXp(0, content)).toBe(1);
    expect(levelForXp(359, content)).toBe(4);
    expect(levelForXp(360, content)).toBe(5);
    expect(levelForXp(2339, content)).toBe(15);
    expect(levelForXp(2340, content)).toBe(16);
  });

  it("등급: 1~4 잔불, 5~15 흉마귀, 16~23 악마, 24~31 상급 악마, 32~39 대악마, 40 이상 마왕", () => {
    expect(rankForLevel(4, content).id).toBe("ember");
    expect(rankForLevel(5, content).id).toBe("fiend");
    expect(rankForLevel(15, content).id).toBe("fiend");
    expect(rankForLevel(16, content).id).toBe("demon");
    expect(rankForLevel(23, content).id).toBe("demon");
    expect(rankForLevel(24, content).id).toBe("archdemon");
    expect(rankForLevel(31, content).id).toBe("archdemon");
    expect(rankForLevel(32, content).id).toBe("greatDemon");
    expect(rankForLevel(39, content).id).toBe("greatDemon");
    expect(rankForLevel(40, content).id).toBe("overlord");
    expect(rankForLevel(99, content).id).toBe("overlord");
  });

  it("대악마와 마왕의 값은 기획서 5장과 20.1절 표 그대로다(T105)", () => {
    const r = (id: RankId) => content.campaign.levels.ranks.find((x) => x.id === id);
    expect(r("greatDemon")).toEqual({
      id: "greatDemon",
      level: 32,
      generalSlots: 9,
      scouts: 3,
      wars: 2,
      barracksCap: 5,
      moraleBonus: 12,
    });
    expect(r("overlord")).toEqual({
      id: "overlord",
      level: 40,
      generalSlots: 11,
      scouts: 4,
      wars: 3,
      barracksCap: 5,
      moraleBonus: 15,
    });
    // 누적 경험: 32까지 7,812, 40까지 11,700(5장).
    expect(levelForXp(7811, content)).toBe(31);
    expect(levelForXp(7812, content)).toBe(32);
    expect(levelForXp(11699, content)).toBe(39);
    expect(levelForXp(11700, content)).toBe(40);
  });
});

describe("경험은 일이 일어날 때, 레벨과 등급은 계절 끝에", () => {
  it("변방 던전 승리: 경험 40, 레벨은 계절 끝까지 그대로", () => {
    let s = newGame(3, content);
    s = { ...s, lord: { ...s.lord, xp: 340 } };
    s = settleBattle(arrive(must(declare(s, { kind: "dungeon", id: "ruinedWatch" }))), "a");
    expect(s.lord.xp).toBe(340 + xp.frontierDungeon);
    expect(s.lord).toMatchObject({ level: 1, rank: "ember" });
    const ended = endSeason(s, content);
    expect(ended.lord).toMatchObject({ level: 5, rank: "fiend" });
  });

  it("같은 계절에 같은 던전을 다시 깨면 경험은 1/4", () => {
    let s = newGame(5, content);
    s = settleBattle(arrive(must(declare(s, { kind: "dungeon", id: "jackalDen" }))), "a");
    while (s.expeditions[0]!.phase !== "done") s = must(advanceWeek(s, "continue", content));
    s = settleBattle(arrive(must(declare(s, { kind: "dungeon", id: "jackalDen" }))), "a");
    expect(s.lord.xp).toBe(xp.frontierDungeon * (1 + xp.repeatDungeonMult));
  });

  it("보급로 던전 승리는 60, 지면 경험이 없다", () => {
    const win = settleBattle(
      arrive(must(declare(at("fiend"), { kind: "dungeon", id: "kronCanal" }))),
      "a",
    );
    expect(win.lord.xp - at("fiend").lord.xp).toBe(xp.supplyDungeon);
    const loss = settleBattle(
      arrive(must(declare(at("fiend"), { kind: "dungeon", id: "kronCanal" }))),
      "b",
    );
    expect(loss.lord.xp).toBe(at("fiend").lord.xp);
  });

  it("약소국 야전 승리는 80", () => {
    const s0 = at("fiend");
    const s = settleBattle(arrive(must(declare(s0, { kind: "kingdom", id: "bern" }))), "a");
    expect(s.lord.xp - s0.lord.xp).toBe(xp.fieldWin.minor);
  });

  it("연대 70 이상 부대 유지 보조금: 계절 끝에 그런 부대 하나당 10", () => {
    const s = newGame(7, content);
    const veterans = structuredClone(s);
    for (const u of veterans.player.units.slice(0, 3)) u.cohesion = xp.veteranThreshold;
    veterans.player.units[3]!.cohesion = xp.veteranThreshold - 0.5;
    expect(endSeason(veterans, content).lord.xp).toBe(3 * xp.veteranUnitPerSeason);
    expect(endSeason(s, content).lord.xp).toBe(0);
  });

  it("같은 계절에 두 구간을 넘으면 등급이 두 번 오른다(잔불 → 흉마귀 → 악마)", () => {
    const s = newGame(9, content);
    const rich = { ...s, lord: { ...s.lord, xp: 2340 } };
    const ended = endSeason(rich, content);
    expect(ended.lord).toMatchObject({ level: 16, rank: "demon" });
    expect(rankUps(s.lord.rank, ended.lord.rank, content)).toEqual(["fiend", "demon"]);
    expect(rankUps("demon", "demon", content)).toEqual([]);
  });

  it("레벨 24에 닿으면 상급 악마가 되고, 마왕 위로는 경험만 쌓인다", () => {
    const s = newGame(9, content);
    const ended = endSeason({ ...s, lord: { ...s.lord, xp: 5000 } }, content);
    expect(ended.lord.level).toBe(24);
    expect(ended.lord.rank).toBe("archdemon");
    const more = endSeason({ ...s, lord: { ...s.lord, xp: 20000 } }, content);
    expect(more.lord.level).toBeGreaterThan(40);
    expect(more.lord.rank).toBe("overlord");
  });

  it("상급 악마에서 멈춰 있던 저장 게임은 다음 계절 끝에 마왕이 된다(T105)", () => {
    const s = atRank(newGame(9, content), "archdemon", content);
    const stuck: GameState = { ...s, lord: { ...s.lord, level: 40, xp: 11700 } };
    const loaded = parseSave(serializeGame(stuck), content);
    if (!loaded.ok) throw new Error(loaded.error);
    expect(loaded.state.lord).toMatchObject({ level: 40, rank: "archdemon" });
    const ended = endSeason(loaded.state, content);
    expect(ended.lord.rank).toBe("overlord");
    expect(rankUps("archdemon", ended.lord.rank, content)).toEqual(["greatDemon", "overlord"]);
    const again = parseSave(serializeGame(ended), content);
    expect(again.ok && again.state.lord.rank).toBe("overlord");
  });
});

describe("등급 제한 거부", () => {
  it("잔불은 왕국에 원정할 수 없고, 흉마귀는 할 수 있다", () => {
    expect(declare(newGame(1, content), { kind: "kingdom", id: "edel" })).toEqual({
      ok: false,
      error: "rankNoWar",
    });
    expect(declare(at("fiend"), { kind: "kingdom", id: "edel" }).ok).toBe(true);
  });

  it("변방 던전은 흉마귀가 되어도 왕국을 처음 이길 때까지 열려 있다 (T172, Q-112)", () => {
    const watch: ExpeditionTarget = { kind: "dungeon", id: "ruinedWatch" };
    expect(declare(newGame(1, content), watch).ok).toBe(true);
    expect(declare(at("fiend"), watch).ok).toBe(true);
    expect(declare(beaten(at("fiend")), watch)).toEqual({ ok: false, error: "dungeonClosed" });
    expect(declare(beaten(at("fiend")), { kind: "dungeon", id: "kronCanal" }).ok).toBe(true);
  });

  it("던전 승리나 왕국에 진 싸움으로는 닫히지 않는다", () => {
    const when = { year: 0, season: 0, week: 0 } as const;
    const s = at("fiend");
    s.battleHistory = [
      { kingdomId: "ruinedWatch", tactic: "wedge", won: true, when },
      { kingdomId: "edel", tactic: "wedge", won: false, when },
    ];
    expect(hasBeatenKingdom(s)).toBe(false);
    s.battleHistory.push({ kingdomId: "edel", tactic: "wedge", won: true, when });
    expect(hasBeatenKingdom(s)).toBe(true);
  });

  it("왕국을 처음 이기면 닫혔다는 소식이 한 번만 온다", () => {
    const closed = (s: GameState) =>
      s.news.filter((n) => n.textKey === "news.dungeon.frontierClosed").length;
    const fight = (s: GameState) => {
      const ready = arrive(must(declare(s, { kind: "kingdom", id: "edel" })));
      const session = startExpeditionBattle(ready, content);
      while (!isFinished(session)) stepRound(session);
      const won: BattleResult = { ...finishBattle(session), winner: "a" };
      return must(resolveExpeditionBattle(ready, won, content));
    };
    const first = fight(at("fiend"));
    expect(closed(first)).toBe(1);
    expect(hasBeatenKingdom(first)).toBe(true);
    expect(closed(fight(beaten(at("fiend"))))).toBe(0);
  });

  it("지도에도 같은 잠금이 보인다", () => {
    const lock = (s: GameState, id: string) => mapView(s, content).nodes.find((n) => n.id === id)!;
    expect(lock(newGame(1, content), "edel").locked).toBe("rankNoWar");
    expect(lock(newGame(1, content), "ruinedWatch").locked).toBeUndefined();
    expect(lock(at("fiend"), "edel").locked).toBeUndefined();
    expect(lock(at("fiend"), "ruinedWatch").locked).toBeUndefined();
    expect(lock(beaten(at("fiend")), "ruinedWatch").locked).toBe("dungeonClosed");
    expect(lock(at("fiend"), "kronCanal").locked).toBeUndefined();
  });

  it("중견국은 악마부터, 강국은 이 단계에서 열리지 않는다 (5단계 T50)", () => {
    // 길로 닿게 하려고 사이의 왕국을 속국으로 둔다(인접 규칙은 그대로).
    const reach = (rank: RankId, ...ids: string[]) => {
      const s = at(rank);
      for (const id of ids) {
        s.territories[id] = {
          kingdomId: id,
          status: "vassal",
          since: { ...s.clock },
          garrison: [],
        };
      }
      return s;
    };
    const lock = (s: GameState, id: string) =>
      mapView(s, content).nodes.find((n) => n.id === id)!.locked;
    // 약소국 린은 흉마귀부터.
    expect(declare(reach("fiend", "bern"), { kind: "kingdom", id: "rin" }).ok).toBe(true);
    // 중견국 하르마트: 흉마귀는 거부, 악마는 허용.
    expect(declare(reach("fiend", "bern", "rin"), { kind: "kingdom", id: "harmat" })).toEqual({
      ok: false,
      error: "rankTooLowForSize",
    });
    expect(lock(reach("fiend", "bern", "rin"), "harmat")).toBe("rankTooLowForSize");
    expect(declare(reach("demon", "bern", "rin"), { kind: "kingdom", id: "harmat" }).ok).toBe(true);
    expect(lock(reach("demon", "bern", "rin"), "harmat")).toBeUndefined();
    // 강국 아르덴: 상급 악마까지 거부, 대악마부터 허용(T105).
    expect(
      declare(reach("demon", "bern", "rin", "harmat"), { kind: "kingdom", id: "arden" }),
    ).toEqual({ ok: false, error: "rankTooLowForSize" });
    expect(lock(reach("demon", "bern", "rin", "harmat"), "arden")).toBe("rankTooLowForSize");
    const arden = (rank: RankId) => reach(rank, "bern", "rin", "harmat");
    expect(declare(arden("archdemon"), { kind: "kingdom", id: "arden" }).ok).toBe(false);
    expect(lock(arden("archdemon"), "arden")).toBe("rankTooLowForSize");
    expect(declare(arden("greatDemon"), { kind: "kingdom", id: "arden" }).ok).toBe(true);
    expect(lock(arden("greatDemon"), "arden")).toBeUndefined();
    // 이어지지 않은 중견국은 악마라도 인접 규칙으로 막힌다.
    expect(declare(at("demon"), { kind: "kingdom", id: "harmat" })).toEqual({
      ok: false,
      error: "notAdjacent",
    });
  });

  it("공성은 악마부터다", () => {
    expect(canSiege(newGame(1, content), content)).toBe(false);
    expect(canSiege(at("fiend"), content)).toBe(false);
    expect(canSiege(at("demon"), content)).toBe(true);
  });

  it("장군 슬롯을 넘는 배속은 거부하고, 옮기기와 바꾸기는 받는다", () => {
    const base = newGame(2, content);
    base.player.generals.push(
      generalFromAbility({ id: "p-g3", name: "셋째", ability: 60, naturalRow: "M" }, content),
    );
    const [u1, u2, u3] = base.player.units.map((u) => u.id);
    let s = must(assignGeneral(base, u1!, "p-g1", content));
    s = must(assignGeneral(s, u2!, "p-g2", content));
    // 잔불은 슬롯 2.
    expect(assignGeneral(s, u3!, "p-g3", content)).toEqual({ ok: false, error: "generalSlots" });
    // 이미 장군이 붙은 부대의 장군을 바꾸거나, 다른 부대로 옮기는 것은 수가 늘지 않는다.
    expect(assignGeneral(s, u1!, "p-g3", content).ok).toBe(true);
    expect(assignGeneral(s, u3!, "p-g1", content).ok).toBe(true);
    // 흉마귀는 슬롯 3.
    expect(assignGeneral(atRank(s, "fiend", content), u3!, "p-g3", content).ok).toBe(true);
  });

  it("동시 정찰: 잔불·흉마귀는 1, 악마는 2", () => {
    const scout = (s: GameState, id: string) =>
      applyDecision(s, { kind: "scout", kingdomId: id, mode: "scout" }, content);
    const one = must(scout(newGame(4, content), "edel"));
    expect(scout(one, "bern")).toEqual({ ok: false, error: "scoutBusy" });
    const fiend = must(scout(at("fiend", 4), "edel"));
    expect(scout(fiend, "bern")).toEqual({ ok: false, error: "scoutBusy" });
    const two = must(scout(must(scout(at("demon", 4), "edel")), "bern"));
    expect(two.pendingScouts).toHaveLength(2);
    expect(scout(two, "kron")).toEqual({ ok: false, error: "scoutBusy" });
  });

  it("병영 등급 상한: 잔불·흉마귀 2, 악마 3", () => {
    expect(barracksCap(newGame(1, content), content)).toBe(2);
    expect(barracksCap(at("fiend"), content)).toBe(2);
    expect(barracksCap(at("demon"), content)).toBe(3);
  });
});

describe("등급 오라 (rankBonus)", () => {
  it("플레이어 부대만 시작 사기가 등급 보정만큼 오른다", () => {
    const ember = newGame(6, content);
    const go = (s: GameState) => arrive(must(declare(s, { kind: "dungeon", id: "kronCanal" })));
    const base = startExpeditionBattle(go(ember), content);
    for (const rank of ["fiend", "demon"] as const) {
      const bonus = content.campaign.levels.ranks.find((r) => r.id === rank)!.moraleBonus;
      const s = startExpeditionBattle(go(atRank(ember, rank, content)), content);
      for (const u of s.units) {
        const b = base.units.find((x) => x.id === u.id)!;
        expect(u.morale - b.morale).toBe(u.side === "a" ? bonus : 0);
      }
    }
  });

  it("예비대에도 같은 보정이 붙는다", () => {
    const u = { id: "x", troop: "shield" as const, cell: "F1" as const, ability: 50, cohesion: 20 };
    const army = withRankBonus({ units: [u], reserves: [{ ...u, id: "r" }] }, 3);
    expect(army.units[0]!.rankBonus).toBe(3);
    expect(army.reserves![0]!.rankBonus).toBe(3);
    expect(withRankBonus({ units: [u] }, 0).units[0]!.rankBonus).toBeUndefined();
  });

  it("잔불은 보정 0이라 전투 입력이 바뀌지 않는다", () => {
    const s = arrive(must(declare(newGame(6, content), { kind: "dungeon", id: "ruinedWatch" })));
    const session = startExpeditionBattle(s, content);
    expect(session.input.a.units.every((u) => u.rankBonus === undefined)).toBe(true);
  });
});

/** 3단계 T34: 등급 상승 의식의 「새로 열린 것」과 본부의 경험 막대. */
describe("새로 열린 것과 경험 막대 (작업 지시서 T34)", () => {
  const r = (id: RankId) => content.campaign.levels.ranks.find((x) => x.id === id)!;

  it("잔불 → 흉마귀: 왕국 원정과 바뀐 수치", () => {
    const list = rankUnlocks("ember", "fiend", "ember", content);
    expect(list[0]).toEqual({ kind: "kingdomWar" });
    expect(list).toContainEqual({
      kind: "generalSlots",
      from: r("ember").generalSlots,
      to: r("fiend").generalSlots,
    });
    expect(list.some((u) => u.kind === "siege")).toBe(false);
    // 같은 수치는 넣지 않는다.
    expect(list.some((u) => u.kind === "scouts")).toBe(r("ember").scouts !== r("fiend").scouts);
  });

  it("흉마귀 → 악마: 중견국 선포, 공성과 점령", () => {
    const list = rankUnlocks("fiend", "demon", "ember", content);
    expect(list.slice(0, 2)).toEqual([{ kind: "kingdomSize", size: "middle" }, { kind: "siege" }]);
    expect(list.some((u) => u.kind === "kingdomWar")).toBe(false);
    expect(list).toContainEqual({
      kind: "barracksCap",
      from: r("fiend").barracksCap,
      to: r("demon").barracksCap,
    });
  });

  it("두 등급을 한 번에 넘으면 둘 다 열린다", () => {
    const kinds = rankUnlocks("ember", "demon", "ember", content).map((u) => u.kind);
    expect(kinds.slice(0, 3)).toEqual(["kingdomWar", "kingdomSize", "siege"]);
    expect(rankUnlocks("demon", "demon", "ember", content)).toEqual([]);
  });

  it("악마 → 상급 악마: 2개 전선과 가혹 징수, 동시 전쟁 숫자 줄은 없다(5단계 T52)", () => {
    const list = rankUnlocks("demon", "archdemon", "ember", content);
    expect(list.slice(0, 2)).toEqual([{ kind: "twoFronts" }, { kind: "harshTax" }]);
    expect(list.some((u) => u.kind === "wars")).toBe(false);
    // 강국은 대악마부터라 여기서는 열리지 않는다.
    expect(list.some((u) => u.kind === "kingdomSize")).toBe(false);
    for (const kind of ["generalSlots", "scouts", "barracksCap", "moraleBonus"] as const) {
      expect(list).toContainEqual({ kind, from: r("demon")[kind], to: r("archdemon")[kind] });
    }
  });

  it("상급 악마 → 대악마 → 마왕: 강국 선포, 그다음 셋째 전선(T105)", () => {
    const great = rankUnlocks("archdemon", "greatDemon", "ember", content);
    expect(great[0]).toEqual({ kind: "kingdomSize", size: "major" });
    expect(great.some((u) => u.kind === "wars" || u.kind === "scouts")).toBe(false);
    const king = rankUnlocks("greatDemon", "overlord", "ember", content);
    expect(king).toContainEqual({ kind: "wars", from: 2, to: 3 });
    expect(king).toContainEqual({ kind: "scouts", from: 3, to: 4 });
    expect(king.some((u) => u.kind === "kingdomSize" || u.kind === "barracksCap")).toBe(false);
    // 여러 등급을 한 번에 넘어도 빠지는 것이 없다.
    const jump = rankUnlocks("demon", "overlord", "ember", content);
    for (const u of [
      { kind: "kingdomSize", size: "major" },
      { kind: "twoFronts" },
      { kind: "harshTax" },
      { kind: "wars", from: 1, to: 3 },
    ])
      expect(jump).toContainEqual(u);
  });

  it("경험 막대: 레벨 구간 안의 경험과 필요량", () => {
    const s = atRank(newGame(1, content), "fiend", content);
    const l = content.campaign.levels;
    expect(xpProgress(s, content)).toEqual({
      into: 0,
      need: l.xpBase + l.xpPerLevel * r("fiend").level,
    });
    s.lord.xp += 25;
    expect(xpProgress(s, content).into).toBe(25);
  });
});
