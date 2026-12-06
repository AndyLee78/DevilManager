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
  UnitInput,
} from "@engine/battle/types";
import { createRng } from "@engine/rng";
import { expeditionMembers } from "./expeditionRoster";
import { assignFormation, TACTIC_IDS, unitAptitude } from "./formation";
import { arriveScouts, confirmScout, expeditionDecay, fieldSighting } from "./intel";
import { applyGeneralDeaths, rollAwakenings, tickAdaptation } from "./generals";
import { assignPortraits } from "./portraits";
import { dungeonDef, isAdjacent, isTerritory, mapNodeOf, remnantKingdom } from "./territory";
import { garrisonOf, refillFormation, suppressRemnant } from "./vassal";
import { interruptCourtship } from "./courtship";
import { familyAuras, startMoraleBonus } from "./family";
import { addNews } from "./news";
import { kingdomContext, onDeclared, weeklyShift } from "./kingdomAi";
import {
  canSiege,
  canWar,
  currentRank,
  frontierOpen,
  gainXp,
  kingdomSizeOpen,
  withRankBonus,
} from "./levels";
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
 * 모든 함수는 입력 상태를 바꾸지 않고 새 상태를 돌려준다.
 */

/** 출전 부대 수. 구조 상수다. */
const SORTIE = 11;
/** 연대 눈금의 끝. 구조 상수다. */
const COHESION_MAX = 100;
/** battleHistory 보관 수(데이터 명세 8.4). */
const HISTORY_KEEP = 10;
const HOME = "home";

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

/** 본거지에서 대상까지 주수가 가장 짧은 경로(노드 id 목록, 양 끝 포함). */
export function shortestPath(
  targetId: string,
  content: Content,
): { path: string[]; weeks: number } | undefined {
  const dist = new Map<string, number>([[HOME, 0]]);
  const prev = new Map<string, string>();
  const open = new Set<string>([HOME]);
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
  if (weeks === undefined || targetId === HOME) return undefined;
  const path = [targetId];
  while (path[0] !== HOME) path.unshift(prev.get(path[0]!)!);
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

function isOpen(state: GameState): boolean {
  return state.expedition !== null && state.expedition.phase !== "done";
}

/** 공성을 기다리는가(야전 승리 다음 주가 되었고 아직 치르지 않음). */
export function siegePending(exp: Expedition | null): boolean {
  return (
    exp !== null && exp.phase === "siege" && exp.weeksLeftInPhase <= 0 && exp.result === undefined
  );
}

/** 전투(야전 또는 공성)를 기다리는가. 배치와 전투 시작은 이때만 된다. */
export function battlePending(exp: Expedition | null): boolean {
  return (
    exp !== null && ((exp.phase === "battle" && exp.result === undefined) || siegePending(exp))
  );
}

/** 큰 결정 「원정」. 출전 11개 부대와 예비대를 정한다. */
export function declareExpedition(
  state: GameState,
  target: ExpeditionTarget,
  unitIds: readonly string[],
  reserveIds: readonly string[],
  content: Content,
): Result<GameState> {
  if (isOpen(state)) return fail("expeditionBusy");
  if (state.decisionsLeft <= 0) return fail("noDecisionsLeft");
  // 반란 주둔 전투(T33)를 먼저 치른다.
  if (state.rebellions.length > 0) return fail("rebellionPending");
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
  // 등급 제한(3단계 T28): 잔불은 왕국에 원정하지 못하고, 변방 던전은 흉마귀부터 닫힌다.
  if (target.kind === "kingdom" && !canWar(state, content)) return fail("rankNoWar");
  if (target.kind === "kingdom" && !kingdomSizeOpen(state, target.id, content)) {
    return fail("rankTooLowForSize");
  }
  // 영지는 원정 대상이 아니고, 본거지나 영지와 길로 이어진 왕국만 칠 수 있다(기획서 10.3절, T32).
  if (target.kind === "kingdom" && isTerritory(state, target.id)) return fail("ownTerritory");
  if (target.kind === "kingdom" && !isAdjacent(state, target.id, content)) {
    return fail("notAdjacent");
  }
  if (
    target.kind === "dungeon" &&
    dungeonDef(target.id, content)?.kind === "frontier" &&
    !frontierOpen(state, content)
  ) {
    return fail("dungeonClosed");
  }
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
  const route = shortestPath(mapNodeOf(target.id), content);
  if (route === undefined) return fail("noRoute");

  const next = clone(state);
  next.expedition = {
    targetKind: target.kind,
    targetId: target.id,
    units: [...unitIds],
    reserves: [...reserveIds],
    phase: "gather",
    weeksLeftInPhase: 1,
    path: route.path,
    crossedSeason: false,
    weeksOut: 0,
  };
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
 * 유지비, 대상 왕국 weeklyShift, 리포트 낡음, 정찰 도착을 처리하고 시계를 한 주 넘긴다.
 * 12주를 채우면 원정 도중에 endSeason을 부른다.
 */
function passWeek(state: GameState, content: Content): GameState {
  const exp = state.expedition!;
  exp.weeksOut += 1;
  const perUnitWeek = content.campaign.economy.expeditionPerUnitWeek;
  addLedger(state, "expedition.upkeep", -perUnitWeek * exp.units.length);
  for (const id of expeditionMembers(exp)) {
    state.awayWeeks[id] = (state.awayWeeks[id] ?? 0) + 1;
  }
  const rng = createRng(state.rngState);
  if (exp.targetKind === "kingdom") {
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
  tickAdaptation(state, 1, new Set(expeditionMembers(exp)), content);
  state.clock = { ...state.clock, week: state.clock.week + 1 };
  return state;
}

/** 회군에 걸리는 주 수: 지금까지 간 만큼 돌아온다. */
function marchedWeeks(exp: Expedition, content: Content): number {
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
 * 원정을 한 주 진행한다.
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
): Result<GameState> {
  if (!isOpen(state)) return fail("noExpedition");
  // 반란 주둔 전투(T33)를 먼저 치른다. 원정이 계절을 넘길 때 생길 수 있다.
  if (state.rebellions.length > 0) return fail("rebellionPending");
  let next = clone(state);
  const exp = next.expedition!;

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

  if (choice === "confirmScout") {
    if (exp.phase === "siege") return fail("siegeNoScout");
    if (exp.phase !== "battle") return fail("notArrived");
    if (exp.targetKind !== "kingdom") return fail("confirmNotKingdom");
    // 한 주를 쓰고 그 주 끝에 사진을 찍는다. 그래야 같은 주의 원정 낡음(3주마다)을 맞지 않는다.
    // 공물은 정찰비와 그 주 유지비를 함께 낼 수 있어야 한다(Q-011: 모자라면 거부).
    const weekUpkeep = content.campaign.economy.expeditionPerUnitWeek * exp.units.length;
    if (next.tribute < content.campaign.intel.confirm.cost + weekUpkeep) {
      return fail("notEnoughTribute");
    }
    next.expedition!.phase = "confirm";
    next = passWeek(next, content);
    next.expedition!.phase = "battle";
    const scouted = confirmScout(next, exp.targetId, content);
    if (!scouted.ok) return scouted;
    return ok(scouted.state);
  }

  if (exp.phase === "battle" || siegePending(exp)) return fail("battlePending");

  next = passWeek(next, content);
  const e = next.expedition!;
  e.weeksLeftInPhase -= 1;
  if (e.weeksLeftInPhase <= 0) {
    if (e.phase === "gather") {
      e.phase = "march";
      e.weeksLeftInPhase = pathWeeks(e.path, content);
    } else if (e.phase === "march") {
      e.phase = "battle";
      e.weeksLeftInPhase = 0;
    } else if (e.phase === "return") {
      e.phase = "done";
      e.weeksLeftInPhase = 0;
      // 공성 편성은 야전에서 이탈한 부대가 빠져 있다. 돌아오면 빈 칸을 다시 채우고,
      // 남은 이탈 부대는 예비대 상한까지 예비대로 돌린다.
      refillFormation(next, content);
      const f = next.player.formation;
      const placed = new Set([...Object.values(f.cells), ...f.reserves]);
      for (const id of e.siege?.playerOut ?? []) {
        if (f.reserves.length >= content.balance.substitution.maxReserves) break;
        if (!placed.has(id) && garrisonOf(next, id) === undefined) f.reserves.push(id);
      }
    }
  }
  return ok(next);
}

/** 장군 8능력과 통솔을 그대로 넘긴다(데이터 명세 9.1). ability는 표시용 장군 능력이다. */
function generalInput(
  unit: UnitState,
  generals: readonly GeneralState[],
  content: Content,
): GeneralInput | undefined {
  const g = generals.find((x) => x.id === unit.generalId);
  return g === undefined
    ? undefined
    : {
        id: g.id,
        ability: generalAbility(g, content),
        stats: g.stats,
        naturalRow: g.naturalRow,
        lead: g.lead,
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
 * 플레이어 편성과 원정의 출전·예비 목록을 함께 바꾼다(전투 뒤 연대가 이 목록을 따른다).
 */
export function setExpeditionFormation(
  state: GameState,
  cells: Partial<Record<CellId, string>>,
  reserves: readonly string[],
  content: Content,
): Result<GameState> {
  const exp = state.expedition;
  if (exp === null || !battlePending(exp)) {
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
  next.player.formation = { cells: { ...cells }, reserves: [...reserves] };
  const e = next.expedition!;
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
  opts: { recordEvents?: boolean } = {},
): BattleSession {
  const exp = state.expedition;
  if (exp === null || !battlePending(exp)) {
    throw new Error("no expedition waiting for battle");
  }
  // 등급 오라(3단계 T28): 플레이어 부대만 시작 사기 보정을 받는다.
  const a = withRankBonus(
    armyFrom(
      state.player.units,
      state.player.generals,
      state.player.formation,
      new Set(exp.units),
      exp.reserves,
      content,
    ),
    startMoraleBonus(state, currentRank(state, content).moraleBonus, content),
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
    const rng = createRng(state.rngState).fork(`siege:${c.year}.${c.season}.${c.week}`);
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
  const rng = createRng(state.rngState).fork(`battle:${c.year}.${c.season}.${c.week}`);
  // 세월 넘기기(T23)는 이벤트를 기록하지 않는다. 결과는 같다.
  return startBattle(
    opts.recordEvents === false ? { a, b, recordEvents: false } : { a, b },
    content,
    rng,
  );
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
    if (delta !== 0) {
      unit.cohesion = Math.min(COHESION_MAX, Math.max(0, unit.cohesion + delta));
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
  for (const [cell, id] of Object.entries(state.player.formation.cells) as [CellId, string][]) {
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
function prepareSiege(state: GameState, result: BattleResult, content: Content): void {
  const exp = state.expedition!;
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
  state.player.formation = formation;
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
 * TODO(Q-012): 패주한 왕국 부대의 충원 비율(KingdomCtx.routed)은 기획이 정해질 때까지 반영하지 않는다.
 * 장군 사망과 각성은 3단계 T29부터 반영한다.
 */
export function resolveExpeditionBattle(
  state: GameState,
  result: BattleResult,
  content: Content,
): Result<GameState> {
  const exp0 = state.expedition;
  if (exp0 === null || !battlePending(exp0)) {
    return fail("noBattle");
  }
  const next = clone(state);
  const exp = next.expedition!;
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
    if (won && !siege) {
      const def = content.kingdoms.find((d) => d.id === exp.targetId)!;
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

  // 장군 사망(3단계 T29): 엔진이 굴린 diedRoll대로. 그 부대 연대 −30.
  applyGeneralDeaths(
    next,
    result.fallenGenerals,
    exp.targetKind === "kingdom" ? exp.targetId : undefined,
    content,
    side,
  );
  // 각성: 플레이어가 패주로 지지 않았을 때만(Q-016). 게임 rng에서 갈라 쓰고 게임 rng는 그대로다.
  if (won || !routed) {
    const c = next.clock;
    rollAwakenings(
      next,
      before,
      content,
      createRng(next.rngState).fork(
        `${siege ? "awakenSiege" : "awaken"}:${c.year}.${c.season}.${c.week}`,
      ),
    );
    assignPortraits(next, content);
  }

  if (!siege) {
    next.battleHistory.push({
      kingdomId: exp.targetId,
      tactic: classifyTactic(next.player.formation, content),
      won,
      when: { ...next.clock },
    });
    next.battleHistory = next.battleHistory.slice(-HISTORY_KEEP);
  }

  if (toSiege) {
    prepareSiege(next, result, content);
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
