import { bloodCandidates, rollBloodTrial } from "./bloodline";
import { isTrial, trialLock } from "./trial";
import { chronicleBattle, chronicleFirstWins, syncChronicle } from "./chronicle";
import type { Content, DungeonDef } from "@content/schema";
import { startBattle } from "@engine/battle/simulate";
import type {
  ArmyInput,
  BattleInput,
  BattleResult,
  BattleSession,
  CellId,
  GeneralInput,
  SiegeOptions,
  Side,
  TroopId,
  UnitInput,
} from "@engine/battle/types";
import { createRng } from "@engine/rng";
import {
  awayOnExpedition,
  battleExpedition,
  battlePending,
  expeditionMembers,
  openExpeditions,
  siegePending,
} from "./expeditionRoster";
import { assignFormation, TACTIC_IDS, unitAptitude } from "./formation";
import { arriveScouts, confirmScout, expeditionDecay, fieldSighting } from "./intel";
import {
  applyGeneralDeaths,
  isSlacking,
  loyaltyFromWin,
  rollAwakenings,
  tickAdaptation,
} from "./generals";
import { assignPortraits } from "./portraits";
import {
  dungeonDef,
  isAdjacent,
  isAllied,
  isOccupied,
  isTerritory,
  mapNodeOf,
  remnantKingdom,
} from "./territory";
import { garrisonOf, refillFormation, suppressRemnant } from "./vassal";
import { interruptCourtship } from "./courtship";
import { markCouncil } from "./council";
import { familyAuras, startMoraleBonus } from "./family";
import { finaleBlocked } from "./finale";
import { addNews, frontierClosedNews } from "./news";
import { kingdomContext, onDeclared, weeklyShift } from "./kingdomAi";
import {
  canSiege,
  canWar,
  currentRank,
  frontLimit,
  frontierOpen,
  gainXp,
  kingdomSizeOpen,
  withRankBonus,
} from "./levels";
import { homeBattleError } from "./homeBattle";
import { settlePowers, withPowers, type BattleOpts } from "./powers";
import { withRelics } from "./relics";
import { fail, ok, type Result } from "./result";
import { endSeason } from "./season";
import type {
  Clock,
  Expedition,
  FormationState,
  GameState,
  GeneralState,
  LedgerKind,
  TacticId,
  UnitState,
} from "./types";
import { generalAbility, unitAbility } from "./units";

/**
 * 원정(2단계 T19). 기획서 4.3절, 7.2절, 13.4.1절, 14장.
 *
 * 흐름: 선포 → 집결 1주 → 이동(길의 주수) → 도착(battle) → [확인 정찰 1주] → 야전 → 회군 → done.
 * 3단계 T31: 악마 등급부터 왕국 야전에서 이기면 siege가 붙는다.
 *   야전 승리 → siege(1주: 공성 / 배상받고 회군) → 공성 → 이기면 conquest(점령 선택, T32), 지면 회군.
 * 5단계 T52 「2개 전선」: 원정은 목록(state.expeditions, 선포 순서)이고 동시에 등급의 동시 전쟁 수까지 연다.
 *   한 주는 모든 원정에 함께 흐르고, 원정마다 선포 순서대로 처리한다. 전투와 점령 선택은 선포 순서가
 *   앞선 원정부터 하나씩 치르고, 남은 것이 있으면 주가 넘어가지 않는다.
 * 모든 함수는 입력 상태를 바꾸지 않고 새 상태를 돌려준다.
 */

/** 출전 부대 수. 구조 상수다. */
const SORTIE = 11;
/** 연대 눈금의 끝. 구조 상수다. */
const COHESION_MAX = 100;
/** battleHistory 보관 수(데이터 명세 8.4). */
const HISTORY_KEEP = 10;
const HOME = "home";

import { earnTraditions, shiftedCohesion, withTraditions, type Foe } from "./traditions";
import { armedUnits } from "./workshop";

export {
  battleExpedition,
  battlePending,
  conquestExpedition,
  siegePending,
} from "./expeditionRoster";

export type WeekChoice = "continue" | "confirmScout" | "retreat";

export interface ExpeditionTarget {
  kind: "kingdom" | "dungeon";
  id: string;
}

function clone(state: GameState): GameState {
  return structuredClone(state);
}

function seasonIndex(c: Clock): number {
  return c.year * 4 + c.season;
}

/** 본거지(또는 from)에서 대상까지 주수가 가장 짧은 경로(노드 id 목록, 양 끝 포함). */
export function shortestPath(
  targetId: string,
  content: Content,
  from: string = HOME,
): { path: string[]; weeks: number } | undefined {
  const dist = new Map<string, number>([[from, 0]]);
  const prev = new Map<string, string>();
  const open = new Set<string>([from]);
  const done = new Set<string>();
  while (open.size > 0) {
    let cur = [...open][0]!;
    for (const n of open) if (dist.get(n)! < dist.get(cur)!) cur = n;
    open.delete(cur);
    done.add(cur);
    if (cur === targetId) break;
    for (const e of content.map.edges) {
      const other = e.a === cur ? e.b : e.b === cur ? e.a : undefined;
      if (other === undefined || done.has(other)) continue;
      const d = dist.get(cur)! + e.weeks;
      if (d < (dist.get(other) ?? Infinity)) {
        dist.set(other, d);
        prev.set(other, cur);
        open.add(other);
      }
    }
  }
  const weeks = dist.get(targetId);
  if (weeks === undefined || targetId === from) return undefined;
  const path = [targetId];
  while (path[0] !== from) path.unshift(prev.get(path[0]!)!);
  return { path, weeks };
}

/** 경로의 주수. */
export function pathWeeks(path: readonly string[], content: Content): number {
  let total = 0;
  for (let i = 1; i < path.length; i += 1) {
    const a = path[i - 1]!;
    const b = path[i]!;
    const edge = content.map.edges.find(
      (e) => (e.a === a && e.b === b) || (e.a === b && e.b === a),
    );
    total += edge?.weeks ?? 0;
  }
  return total;
}

/** 이번 계절에 그 왕국과 야전을 치렀는가(같은 계절 재원정 금지, 기획서 4.3절). */
export function foughtThisSeason(state: GameState, kingdomId: string): boolean {
  const now = seasonIndex(state.clock);
  return state.battleHistory.some((b) => b.kingdomId === kingdomId && seasonIndex(b.when) === now);
}

/**
 * 원정마다 갈라 쓰는 rng 이름의 꼬리. 같은 주에 전투가 둘이면 이름이 겹치지 않게 한다.
 * 끝나지 않은 원정 중 첫째는 꼬리가 없다(원정 하나일 때의 이름 그대로).
 */
export function expeditionTag(state: GameState, exp: Expedition): string {
  return openExpeditions(state)[0] === exp ? "" : `:${exp.targetId}`;
}

/**
 * 선포할 때의 원정 편성. 출전 부대가 모두 본거지 편성의 칸에 있으면 그 칸 그대로(본거지 편성으로 나감),
 * 아니면 지금 본거지 편성의 전술로 새로 짠다.
 */
function declaredFormation(
  state: GameState,
  unitIds: readonly string[],
  reserveIds: readonly string[],
  content: Content,
): { formation: FormationState; home: boolean } {
  const sortie = new Set(unitIds);
  const cells: Partial<Record<CellId, string>> = {};
  for (const [cell, id] of Object.entries(state.player.formation.cells) as [CellId, string][]) {
    if (sortie.has(id)) cells[cell] = id;
  }
  if (Object.keys(cells).length === sortie.size) {
    return { formation: { cells, reserves: [...reserveIds] }, home: true };
  }
  const units = state.player.units.filter((u) => sortie.has(u.id));
  const built = assignFormation(units, classifyTactic(state.player.formation, content), content);
  return { formation: { cells: built.cells, reserves: [...reserveIds] }, home: false };
}

/**
 * 원정 선포 화면이 내보낼 부대(5단계 T52). 본거지 출전 편성이 11칸 다 차 있고 그 부대가 모두 본거지에
 * 있으면 그 편성 그대로(예비대 포함). 아니면(첫 원정이 본거지 편성을 데리고 나갔으면) 원정·주둔이 아닌
 * 부대 중 능력이 높은 11개(같으면 연대, 그다음 id 순)를 출전으로, 다음 부대를 예비대 상한까지.
 * 11개가 안 되면 undefined.
 */
export function defaultSortie(
  state: GameState,
  content: Content,
): { units: string[]; reserves: string[] } | undefined {
  const free = (id: string) => !awayOnExpedition(state, id) && garrisonOf(state, id) === undefined;
  const f = state.player.formation;
  const fielded = Object.values(f.cells).filter((id): id is string => id !== undefined);
  if (fielded.length === SORTIE && fielded.every(free)) {
    return { units: fielded, reserves: f.reserves.filter(free) };
  }
  const pool = state.player.units
    .filter((u) => free(u.id))
    .sort(
      (a, b) =>
        unitAbility(b, content) - unitAbility(a, content) ||
        b.cohesion - a.cohesion ||
        (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
    );
  if (pool.length < SORTIE) return undefined;
  return {
    units: pool.slice(0, SORTIE).map((u) => u.id),
    reserves: pool
      .slice(SORTIE, SORTIE + content.balance.substitution.maxReserves)
      .map((u) => u.id),
  };
}

/**
 * 큰 결정 「원정」. 출전 11개 부대와 예비대를 정한다.
 * 5단계 T52: 끝나지 않은 원정이 등급의 동시 전쟁 수(frontLimit)만큼 있으면 거부(expeditionBusy).
 * 같은 대상에 두 원정은 거부(sameKingdomTwice), 다른 원정에 나간 부대도 거부(unitAway).
 */
export function declareExpedition(
  state: GameState,
  target: ExpeditionTarget,
  unitIds: readonly string[],
  reserveIds: readonly string[],
  content: Content,
): Result<GameState> {
  const open = openExpeditions(state);
  if (open.length >= frontLimit(state, content)) return fail("expeditionBusy");
  if (state.decisionsLeft <= 0) return fail("noDecisionsLeft");
  // 반란 주둔 전투(T33)를 먼저 치른다.
  const waiting = homeBattleError(state);
  if (waiting !== undefined) return fail(waiting);
  // 잔당 던전(T33)은 지도 노드가 아니라 그 영지의 노드에 붙는다.
  const remnantOf = target.kind === "dungeon" ? remnantKingdom(target.id) : undefined;
  const node = content.map.nodes.find((n) => n.id === target.id);
  if (remnantOf === undefined && (node === undefined || node.kind !== target.kind)) {
    return fail("unknownTarget");
  }
  if (target.kind === "kingdom" && state.kingdoms[target.id] === undefined) {
    return fail("unknownTarget");
  }
  if (target.kind === "dungeon" && state.dungeons[target.id] === undefined) {
    return fail("unknownTarget");
  }
  // 같은 대상에 두 전선을 열지 않는다(5단계 T52). 던전도 같다.
  if (open.some((e) => e.targetId === target.id)) return fail("sameKingdomTwice");
  // 등급 제한(3단계 T28): 잔불은 왕국에 원정하지 못하고, 변방 던전은 왕국을 처음 이기면 닫힌다(T172).
  if (target.kind === "kingdom" && !canWar(state, content)) return fail("rankNoWar");
  if (target.kind === "kingdom" && !kingdomSizeOpen(state, target.id, content)) {
    return fail("rankTooLowForSize");
  }
  // 영지는 원정 대상이 아니고, 본거지나 영지와 길로 이어진 왕국만 칠 수 있다(기획서 10.3절, T32).
  if (target.kind === "kingdom" && isTerritory(state, target.id)) return fail("ownTerritory");
  // 연합군에 빼앗긴 땅은 쥐고 있는 나라를 쳐서 되찾는다(T114).
  if (target.kind === "kingdom" && isOccupied(state, target.id)) return fail("occupiedLand");
  // 동맹국은 동맹을 깨야 칠 수 있다(T148).
  if (target.kind === "kingdom" && isAllied(state, target.id)) return fail("alliedKingdom");
  if (target.kind === "kingdom" && !isAdjacent(state, target.id, content)) {
    return fail("notAdjacent");
  }
  // 마왕이 되기 전에는 마지막 왕국을 칠 수 없다(기획서 21장, T107).
  if (target.kind === "kingdom" && finaleBlocked(state, target.id, content)) {
    return fail("finaleRankTooLow");
  }
  if (
    target.kind === "dungeon" &&
    dungeonDef(target.id, content)?.kind === "frontier" &&
    !frontierOpen(state)
  ) {
    return fail("dungeonClosed");
  }
  const trial = target.kind === "dungeon" ? trialLock(state, target.id, content) : undefined;
  if (trial !== undefined) return fail(trial);
  if (target.kind === "kingdom" && foughtThisSeason(state, target.id)) {
    return fail("sameSeasonKingdom");
  }
  const all = [...unitIds, ...reserveIds];
  if (unitIds.length !== SORTIE) return fail("sortieCount");
  if (reserveIds.length > content.balance.substitution.maxReserves) return fail("reserveCount");
  if (new Set(all).size !== all.length) return fail("duplicateUnit");
  const owned = new Set(state.player.units.map((u) => u.id));
  if (!all.every((id) => owned.has(id))) return fail("unknownUnit");
  // 주둔 부대는 원정에 나가지 못한다(기획서 18.1절 「주둔」, T33).
  if (all.some((id) => garrisonOf(state, id) !== undefined)) return fail("garrisoned");
  // 한 부대는 한 원정에만(5단계 T52).
  if (all.some((id) => awayOnExpedition(state, id))) return fail("unitAway");
  const route = shortestPath(mapNodeOf(target.id), content);
  if (route === undefined) return fail("noRoute");

  const next = clone(state);
  // 끝난 원정의 결과는 새 원정을 내면 지운다(원정 하나일 때 새 원정이 덮어쓰던 것과 같다).
  next.expeditions = next.expeditions.filter((e) => e.phase !== "done");
  next.expeditions.push({
    targetKind: target.kind,
    targetId: target.id,
    units: [...unitIds],
    reserves: [...reserveIds],
    phase: "gather",
    weeksLeftInPhase: 1,
    path: route.path,
    crossedSeason: false,
    weeksOut: 0,
    ...declaredFormation(state, unitIds, reserveIds, content),
  });
  next.decisionsLeft -= 1;
  if (target.kind === "kingdom") {
    const rng = createRng(next.rngState);
    next.kingdoms[target.id] = onDeclared(
      next.kingdoms[target.id]!,
      kingdomContext(next, target.id, content),
      content,
      rng,
    );
    next.rngState = rng.getState();
    // 그 왕국과의 구애는 원정을 선포하면 끝난다(기획서 15.3절, T39).
    addNews(next, interruptCourtship(next, target.id), next.clock);
  }
  return ok(next);
}

function addLedger(state: GameState, kind: LedgerKind, amount: number) {
  if (amount === 0) return;
  state.log.push({ when: { ...state.clock }, kind, amount });
  state.tribute += amount;
}

/**
 * 원정 중의 한 주. state를 직접 바꾼다.
 * 끝나지 않은 원정마다(선포 순서) 유지비, 대상 왕국 weeklyShift, 리포트 낡음을 처리하고,
 * 정찰 도착을 처리한 뒤 시계를 한 주 넘긴다. 12주를 채우면 원정 도중에 endSeason을 부른다.
 */
function passWeek(state: GameState, content: Content): GameState {
  const open = openExpeditions(state);
  const perUnitWeek = content.campaign.economy.expeditionPerUnitWeek;
  for (const exp of open) {
    exp.weeksOut += 1;
    addLedger(state, "expedition.upkeep", -perUnitWeek * exp.units.length);
    for (const id of expeditionMembers(exp)) {
      state.awayWeeks[id] = (state.awayWeeks[id] ?? 0) + 1;
    }
  }
  const rng = createRng(state.rngState);
  for (const exp of open) {
    if (exp.targetKind !== "kingdom") continue;
    state.kingdoms[exp.targetId] = weeklyShift(state.kingdoms[exp.targetId]!, content, rng);
    expeditionDecay(state, exp.targetId, exp.weeksOut, content);
  }
  arriveScouts(state, state.clock.week, content, rng);
  state.rngState = rng.getState();

  if (state.clock.week + 1 >= content.campaign.season.weeks) {
    // 계절의 마지막 주는 endSeason이 남은 주로 센다(적응 포함).
    return endSeason(state, content);
  }
  // 장군 적응(3단계 T29): 이 주에 원정에 나간 부대는 합동 훈련을 받지 않는다.
  tickAdaptation(state, 1, new Set(open.flatMap(expeditionMembers)), content);
  state.clock = { ...state.clock, week: state.clock.week + 1 };
  return state;
}

/** 주가 흐른 뒤 원정 하나의 단계를 한 주 진행한다. state를 직접 바꾼다. */
function tickPhase(state: GameState, e: Expedition, content: Content): void {
  e.weeksLeftInPhase -= 1;
  if (e.weeksLeftInPhase > 0) return;
  if (e.phase === "gather") {
    e.phase = "march";
    e.weeksLeftInPhase = pathWeeks(e.path, content);
  } else if (e.phase === "march") {
    e.phase = "battle";
    e.weeksLeftInPhase = 0;
  } else if (e.phase === "return") {
    e.phase = "done";
    e.weeksLeftInPhase = 0;
    arriveHome(state, e, content);
  }
}

/**
 * 원정이 본거지에 돌아왔다. 본거지 편성으로 나간 원정이면 이 원정의 편성(배치 화면·공성에서 바꾼 것)이
 * 본거지 출전 편성이 된다. 공성 편성은 야전에서 이탈한 부대가 빠져 있으므로 빈 칸을 다시 채우고,
 * 남은 이탈 부대는 예비대 상한까지 예비대로 돌린다.
 */
function arriveHome(state: GameState, e: Expedition, content: Content): void {
  if (e.home) state.player.formation = structuredClone(e.formation);
  refillFormation(state, content);
  const f = state.player.formation;
  const placed = new Set([...Object.values(f.cells), ...f.reserves]);
  for (const id of e.siege?.playerOut ?? []) {
    if (f.reserves.length >= content.balance.substitution.maxReserves) break;
    if (!placed.has(id) && garrisonOf(state, id) === undefined && !awayOnExpedition(state, id)) {
      f.reserves.push(id);
    }
  }
}

/** 회군에 걸리는 주 수: 지금까지 간 만큼 돌아온다. */
export function marchedWeeks(exp: Expedition, content: Content): number {
  const total = pathWeeks(exp.path, content);
  switch (exp.phase) {
    case "gather":
      return 0;
    case "march":
      return total - exp.weeksLeftInPhase;
    default:
      return total;
  }
}

export function startReturn(exp: Expedition, weeks: number) {
  exp.phase = weeks > 0 ? "return" : "done";
  exp.weeksLeftInPhase = weeks;
}

/**
 * 원정을 한 주 진행한다. 고른 원정(targetId, 없으면 끝나지 않은 원정 중 첫째)에 choice를 쓰고,
 * 주가 흐르면 다른 원정도 함께 한 주 나아간다(5단계 T52). 다른 원정이 전투나 점령 선택을 기다리면
 * 주가 흐르지 않는다(battlePending, conquestPending).
 * - continue: 집결·이동·회군을 한 주 진행한다. 도착(battle)한 뒤에는 쓸 수 없다(전투를 치른다).
 * - confirmScout: 도착한 뒤, 대상 왕국에 1주 확인 정찰. 던전에는 쓸 수 없다.
 * - retreat: 전투 전이면 지금까지 간 만큼 돌아온다. 집결 중이면 바로 끝난다.
 *   공성 전(siege)이면 배상받고 회군한다. 흉마귀의 야전 승리와 같다(T31).
 * 공성 전에는 확인 정찰을 할 수 없다(siegeNoScout). 야전에서 본 목록이 리포트에 남아 있다.
 */
export function advanceWeek(
  state: GameState,
  choice: WeekChoice,
  content: Content,
  targetId?: string,
): Result<GameState> {
  const open0 = openExpeditions(state);
  const idx = targetId === undefined ? 0 : open0.findIndex((e) => e.targetId === targetId);
  if (open0.length === 0 || idx < 0) return fail("noExpedition");
  // 반란 주둔 전투(T33)를 먼저 치른다. 원정이 계절을 넘길 때 생길 수 있다.
  const waiting = homeBattleError(state);
  if (waiting !== undefined) return fail(waiting);
  let next = clone(state);
  const exp = openExpeditions(next)[idx]!;
  const others = openExpeditions(next).filter((e) => e !== exp);

  if (choice === "retreat" && exp.phase === "siege") {
    // 배상받고 회군: 흉마귀의 야전 승리와 같다. 경험은 야전에서 이미 받았다.
    const def = content.kingdoms.find((d) => d.id === exp.targetId)!;
    addLedger(next, "reward.kingdom", def.production);
    exp.reparation = def.production;
    exp.result = { won: true, reason: exp.siege!.field.reason };
  }
  // 공성에서 이기면 반드시 멸망이나 속국을 고른다(기획서 18장). 회군은 conquer가 시작한다.
  if (exp.phase === "conquest") return fail("conquestPending");
  if (choice === "retreat" && exp.phase !== "return") {
    startReturn(exp, marchedWeeks(exp, content));
    if (exp.phase === "done") return ok(next);
  }
  // 주가 흐르려면 다른 원정의 전투와 점령 선택이 끝나 있어야 한다.
  if (others.some((e) => e.phase === "conquest")) return fail("conquestPending");
  if (others.some((e) => battlePending(e))) return fail("battlePending");

  if (choice === "confirmScout") {
    if (exp.phase === "siege") return fail("siegeNoScout");
    if (exp.phase !== "battle") return fail("notArrived");
    if (exp.targetKind !== "kingdom") return fail("confirmNotKingdom");
    // 한 주를 쓰고 그 주 끝에 사진을 찍는다. 그래야 같은 주의 원정 낡음(3주마다)을 맞지 않는다.
    // 공물은 정찰비와 그 주 유지비(모든 원정)를 함께 낼 수 있어야 한다(Q-011: 모자라면 거부).
    const perUnitWeek = content.campaign.economy.expeditionPerUnitWeek;
    const weekUpkeep = openExpeditions(next).reduce((a, e) => a + perUnitWeek * e.units.length, 0);
    if (next.tribute < content.campaign.intel.confirm.cost + weekUpkeep) {
      return fail("notEnoughTribute");
    }
    exp.phase = "confirm";
    const order = openExpeditions(next).map((e) => e.targetId);
    next = passWeek(next, content);
    for (const id of order) {
      const e = findOpen(next, id);
      if (e === undefined) continue;
      if (id === exp.targetId) e.phase = "battle";
      else tickPhase(next, e, content);
    }
    const scouted = confirmScout(next, exp.targetId, content);
    if (!scouted.ok) return scouted;
    return ok(scouted.state);
  }

  if (exp.phase === "battle" || siegePending(exp)) return fail("battlePending");

  const order = openExpeditions(next).map((e) => e.targetId);
  next = passWeek(next, content);
  for (const id of order) {
    const e = findOpen(next, id);
    if (e !== undefined) tickPhase(next, e, content);
  }
  return ok(next);
}

/** 그 대상의 끝나지 않은 원정. passWeek가 endSeason으로 상태를 새로 만들므로 대상으로 다시 찾는다. */
function findOpen(state: GameState, targetId: string): Expedition | undefined {
  return openExpeditions(state).find((e) => e.targetId === targetId);
}

/** 장군 8능력과 통솔을 그대로 넘긴다(데이터 명세 9.1). ability는 표시용 장군 능력이다. */
function generalInput(
  unit: UnitState,
  generals: readonly GeneralState[],
  content: Content,
): GeneralInput | undefined {
  const g = generals.find((x) => x.id === unit.generalId);
  // 태업하는 장군(T143)은 없는 것과 같다.
  return g === undefined || isSlacking(g, content)
    ? undefined
    : {
        id: g.id,
        ability: generalAbility(g, content),
        stats: g.stats,
        naturalRow: g.naturalRow,
        lead: g.lead,
        ...(g.bloodTrait === undefined ? {} : { bloodTrait: g.bloodTrait }),
        // 적응 중에는 통솔 보정이 없다(기획서 7.1절).
        ...(g.adaptWeeksLeft > 0 ? { adapting: true } : {}),
      };
}

function unitInput(
  unit: UnitState,
  cell: CellId,
  generals: readonly GeneralState[],
  content: Content,
): UnitInput {
  const general = generalInput(unit, generals, content);
  return {
    id: unit.id,
    troop: unit.troop,
    cell,
    ability: unitAbility(unit, content),
    stats: { ...unit.stats },
    cohesion: unit.cohesion,
    ...(general === undefined ? {} : { general }),
  };
}

/** 예비대는 칸이 없으므로 자리표 칸을 둔다. 교체 때 엔진이 들어갈 칸으로 덮어쓴다. */
function reserveInput(
  unit: UnitState,
  generals: readonly GeneralState[],
  content: Content,
): UnitInput {
  return unitInput(unit, "B4", generals, content);
}

/** 플레이어·왕국 편성을 전투 입력으로 바꾼다. 정보 실험(T24)이 후보 배치를 시뮬레이션할 때도 쓴다. */
export function armyFrom(
  units: readonly UnitState[],
  generals: readonly GeneralState[],
  formation: FormationState,
  only: ReadonlySet<string> | undefined,
  reserveIds: readonly string[],
  content: Content,
): ArmyInput {
  const byId = new Map(units.map((u) => [u.id, u]));
  const placed: UnitInput[] = [];
  for (const [cell, id] of Object.entries(formation.cells) as [CellId, string][]) {
    const unit = byId.get(id);
    if (unit === undefined || (only !== undefined && !only.has(id))) continue;
    placed.push(unitInput(unit, cell, generals, content));
  }
  const reserves = reserveIds
    .map((id) => byId.get(id))
    .filter((u): u is UnitState => u !== undefined)
    .map((u) => reserveInput(u, generals, content));
  return { units: placed, reserves };
}

function dungeonUnitId(dungeonId: string, cell: CellId): string {
  return `${dungeonId}:${cell}`;
}

/**
 * 배치 화면의 결과를 받아들인다(2단계 T22). 도착해 전투를 기다릴 때만 된다.
 * 칸 11개와 예비대는 모두 이 원정에 나온 부대(출전 + 예비) 안에서 고른다.
 * 원정 편성과 출전·예비 목록을 함께 바꾼다(전투 뒤 연대가 이 목록을 따른다).
 * 원정이 둘이면 전투를 기다리는 원정 중 선포 순서가 앞선 것(battleExpedition)이다.
 */
export function setExpeditionFormation(
  state: GameState,
  cells: Partial<Record<CellId, string>>,
  reserves: readonly string[],
  content: Content,
): Result<GameState> {
  const exp = battleExpedition(state);
  if (exp === undefined) {
    return fail("notArrived");
  }
  const fielded = Object.values(cells).filter((id): id is string => id !== undefined);
  // 공성(T31)은 야전에서 이탈한 부대가 빠져 11개가 안 될 수 있다. 남은 부대로 채울 수 있는 만큼 선다.
  const need =
    exp.phase === "siege" ? Math.min(SORTIE, exp.units.length + exp.reserves.length) : SORTIE;
  if (fielded.length !== need) return fail("sortieCount");
  if (reserves.length > content.balance.substitution.maxReserves) return fail("reserveCount");
  const all = [...fielded, ...reserves];
  if (new Set(all).size !== all.length) return fail("duplicateUnit");
  const pool = new Set([...exp.units, ...exp.reserves]);
  if (!all.every((id) => pool.has(id))) return fail("unknownUnit");
  for (const cell of Object.keys(cells)) {
    if (!/^[FMB][1-7]$/.test(cell)) return fail("badCell");
  }

  const next = clone(state);
  const e = battleExpedition(next)!;
  e.formation = { cells: { ...cells }, reserves: [...reserves] };
  e.units = fielded;
  e.reserves = [...reserves];
  return ok(next);
}

/** 던전 종류별 클리어 경험(데이터 명세 9.3 xp). */
function dungeonXp(kind: DungeonDef["kind"], content: Content): number {
  const xp = content.campaign.xp;
  return kind === "frontier"
    ? xp.frontierDungeon
    : kind === "remnant"
      ? xp.remnantDungeon
      : kind === "trial"
        ? xp.trialDungeon
        : xp.supplyDungeon;
}

/** 왕국 규모와 문화로 공성 입력을 만든다(기획서 13.4.1, 데이터 명세 9.2·9.3 siege). */
export function siegeOptions(kingdomId: string, content: Content): SiegeOptions {
  const def = content.kingdoms.find((d) => d.id === kingdomId);
  if (def === undefined) throw new Error(`unknown kingdom ${kingdomId}`);
  const s = content.campaign.siege;
  // 문화 보정은 가진 문화 중 가장 큰 것 하나(Q-018).
  const bonus = Math.max(0, ...def.cultures.map((c) => s.wallCultureBonus[c] ?? 0));
  return {
    gateHp: s.gateHp[def.size],
    wall: def.wall + bonus,
    defenderThrMult: s.defenderThrMult,
    gateDamageRatio: s.gateDamageRatio,
  };
}

/** 이 전투에서 플레이어가 선 진영. 공성은 수비가 a이므로 플레이어가 b다. */
export function playerSide(exp: Expedition): Side {
  return exp.phase === "siege" ? "b" : "a";
}

/**
 * 도착한 원정의 전투를 연다. 플레이어는 지금의 편성, 적은 왕국의 실제 편성이다(리포트가 아니다).
 * 공성(T31)이면 왕국이 수비(a), 플레이어가 공격(b)이고, 왕국 편성은 야전 뒤에 다시 짠 것이다.
 */
export function startExpeditionBattle(
  state: GameState,
  content: Content,
  opts: BattleOpts = {},
): BattleSession {
  const exp = battleExpedition(state);
  if (exp === undefined) {
    throw new Error("no expedition waiting for battle");
  }
  const tag = expeditionTag(state, exp);
  // 등급 오라(3단계 T28): 플레이어 부대만 시작 사기 보정을 받는다.
  const a = withPowers(
    withRelics(
      withTraditions(
        withRankBonus(
          armyFrom(
            armedUnits(state, content),
            state.player.generals,
            exp.formation,
            new Set(exp.units),
            exp.reserves,
            content,
          ),
          startMoraleBonus(state, currentRank(state, content).moraleBonus, content),
        ),
        state,
        expeditionFoe(exp),
        content,
      ),
      state,
      content,
    ),
    state,
    content,
    opts,
  );
  const c = state.clock;
  if (exp.phase === "siege") {
    const k = state.kingdoms[exp.targetId]!;
    const defender = armyFrom(
      k.units,
      k.generals,
      k.formation,
      undefined,
      k.formation.reserves,
      content,
    );
    const input: BattleInput = { a: defender, b: a, siege: siegeOptions(exp.targetId, content) };
    const rng = createRng(state.rngState).fork(`siege:${c.year}.${c.season}.${c.week}${tag}`);
    return startBattle(
      opts.recordEvents === false ? { ...input, recordEvents: false } : input,
      content,
      rng,
    );
  }
  let b: ArmyInput;
  if (exp.targetKind === "kingdom") {
    const k = state.kingdoms[exp.targetId]!;
    b = armyFrom(k.units, k.generals, k.formation, undefined, k.formation.reserves, content);
  } else {
    const def = dungeonDef(exp.targetId, content)!;
    b = {
      units: def.army.units.map((u) => ({
        id: dungeonUnitId(def.id, u.cell as CellId),
        troop: u.troop,
        cell: u.cell as CellId,
        ability: u.ability,
        cohesion: u.cohesion,
      })),
      bossUnitId: dungeonUnitId(def.id, def.army.bossCell as CellId),
    };
  }
  const rng = createRng(state.rngState).fork(`battle:${c.year}.${c.season}.${c.week}${tag}`);
  // 세월 넘기기(T23)는 이벤트를 기록하지 않는다. 결과는 같다.
  return startBattle(
    opts.recordEvents === false ? { a, b, recordEvents: false } : { a, b },
    content,
    rng,
  );
}

/** 공성에 나올 수 있는 왕국 부대의 수. 야전에서 이탈한 부대는 빠진다. */
export function castleLeft(state: GameState, exp: Expedition): number {
  const out = new Set(exp.siege?.kingdomOut ?? []);
  return state.kingdoms[exp.targetId]?.units.filter((u) => !out.has(u.id)).length ?? 0;
}

/**
 * 성이 싸우지 않고 항복하는가(T156, Q-108). 공성에 나올 왕국 부대가 패주 기준 이하라 전투를 열자마자
 * 끝날 때다. 우리도 그만큼 적으면 정해진 결과가 아니므로 싸운다.
 */
export function willSurrender(state: GameState, exp: Expedition, content: Content): boolean {
  const limit = content.balance.outcome.routAtOrBelow;
  return (
    exp.phase === "siege" &&
    exp.result === undefined &&
    exp.units.length > limit &&
    castleLeft(state, exp) <= limit
  );
}

/** 항복을 받는다: 피해 없이 이긴 공성과 똑같이 처리하고 점령 선택으로 간다(T156). */
export function takeSurrender(state: GameState, content: Content): Result<GameState> {
  const exp = battleExpedition(state);
  if (exp === undefined || !willSurrender(state, exp, content)) return fail("noSurrender");
  const a = Object.values(state.kingdoms[exp.targetId]!.formation.cells);
  const b = [...exp.units];
  return resolveExpeditionBattle(
    state,
    {
      winner: "b",
      reason: "rout",
      endRound: 0,
      duels: [],
      survivors: { a: a.length, b: b.length },
      outUnits: { a: [], b: [] },
      fielded: { a: [...a], b },
      stood: { a: [...a], b },
      fallenGenerals: [],
      events: [],
    },
    content,
  );
}

/** 원정에서 싸우는 상대(부대 전통, T124). 던전은 왕국도 용사도 아니다. */
export function expeditionFoe(exp: Expedition): Foe {
  return exp.targetKind === "kingdom"
    ? { kingdomId: exp.targetId, siege: exp.phase === "siege" }
    : {};
}

/** 칸 배치가 가장 많이 겹치는 전술. 같으면 TACTIC_IDS 순서가 앞선 것. */
export function classifyTactic(formation: FormationState, content: Content): TacticId {
  const used = new Set(Object.keys(formation.cells));
  let best: TacticId = TACTIC_IDS[0]!;
  let bestScore = -1;
  for (const t of TACTIC_IDS) {
    const score = content.tactics[t].filter((slot) => used.has(slot.cell)).length;
    if (score > bestScore) {
      best = t;
      bestScore = score;
    }
  }
  return best;
}

/** 전투 뒤 연대(기획서 7.2절). 체력은 전투 사이에 모두 회복하므로 따로 두지 않는다. */
export function applyAftermath(
  units: UnitState[],
  sortie: ReadonlySet<string>,
  reserves: ReadonlySet<string>,
  won: boolean,
  routed: boolean,
  content: Content,
  winBonus = 0,
) {
  const m = content.campaign.battleAftermath;
  for (const unit of units) {
    let delta = 0;
    if (sortie.has(unit.id)) delta = won ? m.winCoh + winBonus : routed ? m.routCoh : m.lossCoh;
    else if (reserves.has(unit.id) && won) delta = m.reserveWinCoh;
    // 용병(T54)은 승리로 연대가 오르지 않는다. 패주로 내리는 것은 같다.
    if (delta > 0 && unit.mercenary !== undefined) delta = 0;
    if (delta !== 0) {
      unit.cohesion = Math.min(COHESION_MAX, shiftedCohesion(unit, delta, content));
    }
  }
}

/**
 * 야전 뒤 플레이어의 공성 편성: 이탈하지 않은 출전 부대는 그 칸에 그대로 두고,
 * 빈 칸은 예비대 중 그 칸 적성이 가장 높은 부대(같으면 연대 높은 부대)로 채운다(기획서 13.4.1).
 * 남은 부대는 예비대. 배치 화면에서 바꿀 수 있다.
 */
function siegeFormation(
  state: GameState,
  exp: Expedition,
  out: ReadonlySet<string>,
  content: Content,
): FormationState {
  const sortie = new Set(exp.units);
  const cells: Partial<Record<CellId, string>> = {};
  const empty: CellId[] = [];
  for (const [cell, id] of Object.entries(exp.formation.cells) as [CellId, string][]) {
    if (!sortie.has(id)) continue;
    if (out.has(id)) empty.push(cell);
    else cells[cell] = id;
  }
  const byId = new Map(state.player.units.map((u) => [u.id, u]));
  const bench = exp.reserves
    .filter((id) => !out.has(id))
    .map((id) => byId.get(id))
    .filter((u): u is UnitState => u !== undefined);
  for (const cell of empty) {
    let best: UnitState | undefined;
    for (const u of bench) {
      if (best === undefined) {
        best = u;
        continue;
      }
      const d = unitAptitude(u, cell, content) - unitAptitude(best, cell, content);
      if (d > 0 || (d === 0 && u.cohesion > best.cohesion)) best = u;
    }
    if (best === undefined) break;
    cells[cell] = best.id;
    bench.splice(bench.indexOf(best), 1);
  }
  return { cells, reserves: bench.map((u) => u.id) };
}

/**
 * 악마 등급의 왕국 야전 승리: 공성을 준비한다(T31). state를 직접 바꾼다.
 * - 야전에서 본 왕국 부대(칸에 선 부대와 들어와 이탈한 예비대)를 등급 2 리포트로 남긴다.
 * - 왕국은 이탈하지 않은 부대로 지난 전술의 편성 규칙을 다시 돌린다. 11개가 안 되면 칸을 비운다.
 * - 플레이어는 이탈한 부대를 빼고 예비대로 빈 칸을 채운다.
 */
function prepareSiege(
  state: GameState,
  exp: Expedition,
  result: BattleResult,
  content: Content,
): void {
  const k = state.kingdoms[exp.targetId]!;
  const kingdomOut = new Set(result.outUnits.b);
  const playerOut = new Set(result.outUnits.a);
  const seen = [...Object.values(k.formation.cells), ...result.outUnits.b].filter(
    (id): id is string => id !== undefined,
  );
  fieldSighting(state, exp.targetId, seen, content);
  k.formation = assignFormation(
    k.units.filter((u) => !kingdomOut.has(u.id)),
    k.lastTactic,
    content,
    { allowShort: true },
  );
  const formation = siegeFormation(state, exp, playerOut, content);
  exp.formation = formation;
  const members = new Set([...exp.units, ...exp.reserves]);
  exp.siege = {
    field: { won: true, reason: result.reason },
    playerOut: [...members].filter((id) => playerOut.has(id)),
    kingdomOut: [...kingdomOut],
  };
  exp.units = Object.values(formation.cells).filter((id): id is string => id !== undefined);
  exp.reserves = formation.reserves;
  exp.phase = "siege";
  exp.weeksLeftInPhase = 1;
}

/**
 * 전투 결과를 반영한다: 연대, 배상·던전 보상, 보급로 차단, battleHistory, 공성 준비, 회군 시작.
 * 야전은 플레이어가 진영 a, 공성은 진영 b다(T31).
 * - 야전 승리: 경험. 흉마귀는 배상받고 회군, 악마 이상은 공성 준비(배상은 공성을 포기할 때).
 * - 공성 승리: 점령 선택을 기다린다(conquest, T32). 공성 패배: 회군. battleHistory에는 야전만 남긴다.
 *
 * 야전에서 이탈한 왕국 부대는 충원 대기(KingdomState.routed)에 오른다(5단계 T55, Q-012).
 * 장군 사망과 각성은 3단계 T29부터 반영한다.
 */
export function resolveExpeditionBattle(
  state: GameState,
  result: BattleResult,
  content: Content,
): Result<GameState> {
  const exp0 = battleExpedition(state);
  if (exp0 === undefined) {
    return fail("noBattle");
  }
  const tag = expeditionTag(state, exp0);
  const next = clone(state);
  const exp = battleExpedition(next)!;
  const siege = exp.phase === "siege";
  const side = playerSide(exp);
  const won = result.winner === side;
  const routed = result.reason === "rout";
  // 각성 판정은 전투 전 연대로 한다(기획서 6.1절 「그 전투에서 연대 60 이상」).
  const fought = new Set([...exp.units, ...exp.reserves]);
  const before = state.player.units.filter((u) => fought.has(u.id));

  applyAftermath(
    next.player.units,
    new Set(exp.units),
    new Set(exp.reserves),
    won,
    routed,
    content,
    // 지휘 오라(4단계 T41): 출전 부대의 승리 연대 상승에 더한다.
    familyAuras(state, content).command,
  );
  // 이긴 전투에서 출전 부대를 이끈 장군의 충성(T54).
  if (won) loyaltyFromWin(next, exp.units, content);
  // 평의회 표시(T58): 중견국 야전 승리.
  if (won && exp.targetKind === "kingdom" && !siege) {
    const size = content.kingdoms.find((d) => d.id === exp.targetId)?.size;
    if (size === "middle") markCouncil(next, "middleWin");
  }

  // 시련 던전(T147): 이겼든 졌든 그해의 한 번을 썼다. 판정받을 장군은 싸우기 전에 정해진다.
  const trial = exp.targetKind === "dungeon" && isTrial(exp.targetId, content);
  if (trial) next.dungeons[exp.targetId]!.enteredAt = { ...next.clock };

  let toSiege = false;
  if (exp.targetKind === "kingdom") {
    const k = next.kingdoms[exp.targetId]!;
    applyAftermath(
      k.units,
      new Set(Object.values(k.formation.cells)),
      new Set(k.formation.reserves),
      !won,
      routed,
      content,
    );
    // 충원(T55, Q-012): 야전에서 이탈한 왕국 부대. 계절 끝 왕국 처리가 충원한다.
    if (!siege) {
      const out = result.outUnits[side === "a" ? "b" : "a"].filter(
        (id) => k.units.some((u) => u.id === id) && !(k.routed ?? []).includes(id),
      );
      if (out.length > 0) k.routed = [...(k.routed ?? []), ...out];
    }
    if (won && !siege) {
      const def = content.kingdoms.find((d) => d.id === exp.targetId)!;
      if (frontierOpen(state)) addNews(next, [frontierClosedNews(next.clock)], next.clock);
      gainXp(next, content.campaign.xp.fieldWin[def.size]);
      if (canSiege(next, content)) {
        toSiege = true;
      } else {
        addLedger(next, "reward.kingdom", def.production);
        exp.reparation = def.production;
      }
    }
  } else if (won) {
    const def = dungeonDef(exp.targetId, content)!;
    const dungeon = next.dungeons[exp.targetId]!;
    const rewarded =
      dungeon.lastRewardAt !== null &&
      seasonIndex(dungeon.lastRewardAt) === seasonIndex(next.clock);
    if (!rewarded) {
      addLedger(next, "reward.dungeon", def.reward.tribute);
      dungeon.lastRewardAt = { ...next.clock };
    }
    // 경험: 같은 계절에 다시 깨면 repeatDungeonMult만큼만(기획서 14장).
    gainXp(
      next,
      dungeonXp(def.kind, content) * (rewarded ? content.campaign.xp.repeatDungeonMult : 1),
    );
    // 보급로: 이번 계절 끝의 왕국 처리(= 다음 계절의 성장과 충원)를 반감한다.
    if (def.targetKingdom !== undefined && next.kingdoms[def.targetKingdom] !== undefined) {
      next.kingdoms[def.targetKingdom]!.supplyCutUntil = { ...next.clock };
    }
    // 잔당 진압(T33): 잔당 던전이 사라지고 그 영지의 수입이 돌아온다.
    if (def.kind === "remnant") suppressRemnant(next, exp.targetId);
  }

  // 연대기(T70): 왕국과의 전투와 부대의 첫 승리. 던전 전투는 첫 승리만.
  {
    const sortie = new Set(exp.units);
    if (exp.targetKind === "kingdom") {
      const kind = siege ? (won ? "siegeWon" : "siegeLost") : won ? "fieldWon" : "fieldLost";
      chronicleBattle(next, state, kind, exp.targetId, sortie);
    }
    if (won) chronicleFirstWins(next, sortie, exp.targetId);
  }

  // 장군 사망(3단계 T29): 엔진이 굴린 diedRoll대로. 그 부대 연대 −30.
  applyGeneralDeaths(
    next,
    result.fallenGenerals,
    exp.targetKind === "kingdom" ? exp.targetId : undefined,
    content,
    side,
  );
  settlePowers(next, result, { side, dungeon: exp.targetKind === "dungeon" }, content);
  earnTraditions(next, result, { side, place: exp.targetId, ...expeditionFoe(exp) }, content);
  // 각성: 플레이어가 패주로 지지 않았을 때만(Q-016). 게임 rng에서 갈라 쓰고 게임 rng는 그대로다.
  if (won || !routed) {
    const c = next.clock;
    rollAwakenings(
      next,
      before,
      content,
      createRng(next.rngState).fork(
        `${siege ? "awakenSiege" : "awaken"}:${c.year}.${c.season}.${c.week}${tag}`,
      ),
      trial ? content.campaign.trial.awakeningMult : 1,
    );
    assignPortraits(next, content);
  }
  if (trial && won) {
    const c = next.clock;
    const { news } = rollBloodTrial(
      next,
      bloodCandidates(state, exp.units, content),
      content,
      createRng(next.rngState).fork(`bloodTrial:${c.year}.${c.season}.${c.week}${tag}`),
    );
    addNews(next, news, c);
  }
  syncChronicle(next);

  if (!siege) {
    const troopOf = new Map(next.player.units.map((u) => [u.id, u.troop]));
    const shape: Partial<Record<CellId, TroopId>> = {};
    for (const [cell, id] of Object.entries(exp.formation.cells) as [CellId, string][]) {
      const troop = troopOf.get(id);
      if (troop !== undefined) shape[cell] = troop;
    }
    next.battleHistory.push({
      kingdomId: exp.targetId,
      tactic: classifyTactic(exp.formation, content),
      won,
      when: { ...next.clock },
      shape,
    });
    next.battleHistory = next.battleHistory.slice(-HISTORY_KEEP);
  }

  if (toSiege) {
    prepareSiege(next, exp, result, content);
    return ok(next);
  }
  exp.result = { won, reason: result.reason };
  if (siege && won) {
    exp.phase = "conquest";
    exp.weeksLeftInPhase = 0;
    return ok(next);
  }
  startReturn(exp, pathWeeks(exp.path, content));
  return ok(next);
}
