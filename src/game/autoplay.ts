import type { Content } from "@content/schema";
import { finishBattle, isFinished, stepRound } from "@engine/battle/simulate";
import type { BattleSession, RoundOrders, Side } from "@engine/battle/types";
import { createRng } from "@engine/rng";
import type { CellId, StatId, TroopId } from "@engine/battle/types";
import {
  advanceWeek,
  classifyTactic,
  declareExpedition,
  foughtThisSeason,
  playerSide,
  resolveExpeditionBattle,
  setExpeditionFormation,
  shortestPath,
  siegePending,
  takeSurrender,
  startExpeditionBattle,
  type ExpeditionTarget,
} from "./expedition";
import { assignGeneral } from "./barracks";
import { takeBonus } from "./bonus";
import { bloodTrialTarget, houseDecide } from "./autoHouse";
import { effectiveAbility, NO_WORLD, worldDecide, type AutoWorldOptions } from "./autoWorld";
import {
  familyAfterBattle,
  familyChange,
  familyDecide,
  coupleTimeDecide,
  NO_FAMILY,
  type AutoFamilyOptions,
  type AutoFamilySeason,
} from "./autoFamily";
import { buildCost, buildError, foundUnit } from "./facilities";
import { deployView } from "./deployView";
import { assignFormation, unitAptitude } from "./formation";
import { recommendFormation } from "./recommendFormation";
import { conquer, conquestChoices, type ConquestChoice } from "./conquest";
import { finaleBlocked } from "./finale";
import { awayOnExpedition, battleExpedition, openExpeditions } from "./expeditionRoster";
import { currentLevel, powerGauge, unitsGauge } from "./intel";
import { bestAgainstSnapshot, bestDefense, counterTactic, tacticFormation } from "./intelPolicy";
import { activeGenerals, ageAllGenerals, canLead } from "./generals";
import { canSiege, canWar, frontierOpen, kingdomSizeOpen } from "./levels";
import type { Result } from "./result";
import { defendersAt } from "./defense";
import { homeBattleError } from "./homeBattle";
import type { BattleOpts } from "./powers";
import { defenders, resolveDefense, setDefenseFormation, startDefenseBattle } from "./coalition";
import { HEROES_ID } from "./heroParty";
import { COALITION_ID } from "./muster";
import { isAdjacent } from "./territory";
import { isTrial } from "./trial";
import {
  defaultRebellionFormation,
  garrisonGauge,
  garrisonOf,
  kingdomGauge,
  resolveRebellion,
  setGarrison,
  setRebellionFormation,
  startRebellionBattle,
} from "./vassal";
import { seasonSettleTotal } from "./forecast";
import { applyDecision, endSeason, setDrill } from "./season";
import { drillLimit } from "./facilities";
import { resolveHeroes, setHomeDefense, startHeroBattle } from "./heroes";
import type {
  Clock,
  FormationState,
  GameState,
  GeneralState,
  DrillPolicy,
  RankId,
  ReportL3,
  TacticId,
  TerritoryState,
  UnitState,
} from "./types";
import { unitAbility } from "./units";

/**
 * 세월 넘기기(2단계 T23, 개발 도구). 자동 방침으로 계절을 통째로 진행한다.
 * 전투는 이벤트를 기록하지 않고(recordEvents: false) 바로 끝까지 돌린다.
 * 화면에 보이지 않는 개발용 요약이라 왕국의 실제 상태(전력, 부대 수)를 담는다.
 */

/**
 * - idle: 아무 결정도 하지 않고 계절을 끝낸다(훈련만).
 * - scoutWeakest: 가장 약해 보이는 왕국에 정찰대를 보내고 같은 계절에 원정을 선포한다.
 *   도착했을 때 지금 믿을 등급이 2 이상이면 싸우고, 아니면 회군한다.
 * - dungeon: 본거지에서 가장 가까운, 공물 보상이 있는 던전에 원정한다.
 *
 * 정보 가치 측정(T24)의 세 방침. 셋 다 같은 순서(계절마다 왕국 목록을 차례로)로 왕국에 원정하고 늘 싸운다.
 * - blind: 정찰하지 않는다. 배치는 늘 방벽.
 * - grade2: 다음 계절에 칠 왕국에 미리 정찰대를 보낸다. 등급 2 이상 사진의 「자주 쓰는 전술」을
 *   이기는 기본 전술로 싸운다. 사진이 없으면 방벽.
 * - grade3: 도착하면 확인 정찰로 등급 3을 얻고, 보이는 배치에 대해 기본 전술 3개와 그 좌우 뒤집기 중
 *   모의 전투 승률이 가장 높은 배치로 싸운다. 발각되어 등급 3이 아니면 grade2처럼 고른다.
 *
 * 점령 방침(3단계 T35). 셋 다 잔당 던전이 있으면 먼저 진압하고, 왕국에 갈 수 없는 등급이면 던전에 간다.
 * 왕국은 이어진 왕국 중 리포트로 아는 전력이 가장 낮은 곳을 치고, 악마 등급이면 공성까지 간다.
 * - conquestRuin: 「멸망 위주」. 점령하면 늘 멸망.
 * - conquestVassal: 「속국 위주(주둔 2개)」. 속국으로 두고 계절마다 주둔을 2개로 채운다.
 * - vassalNeglect: 「속국 방치(주둔 0)」. 속국으로 두고 주둔을 두지 않는다.
 * 배신한 왕조는 속국으로 둘 수 없으니 멸망한다.
 */
export type AutoPolicy =
  | "idle"
  | "scoutWeakest"
  | "dungeon"
  | "blind"
  | "grade2"
  | "grade3"
  | "conquestRuin"
  | "conquestVassal"
  | "vassalNeglect";
export const AUTO_POLICIES: readonly AutoPolicy[] = [
  "idle",
  "scoutWeakest",
  "dungeon",
  "blind",
  "grade2",
  "grade3",
  "conquestRuin",
  "conquestVassal",
  "vassalNeglect",
];
export const CONQUEST_POLICIES = [
  "conquestRuin",
  "conquestVassal",
  "vassalNeglect",
] as const satisfies readonly AutoPolicy[];
type ConquestPolicy = (typeof CONQUEST_POLICIES)[number];

function isConquestPolicy(p: AutoPolicy): p is ConquestPolicy {
  return (CONQUEST_POLICIES as readonly AutoPolicy[]).includes(p);
}

/** 「속국 위주」 방침의 속국당 주둔 수. 개발 도구 방침의 정의다(작업 지시서 T35). */
const VASSAL_GARRISON = 2;
/** 출전 부대 수(구조 상수, 기획서 6장). */
const SORTIE = 11;
export const INTEL_POLICIES = [
  "blind",
  "grade2",
  "grade3",
] as const satisfies readonly AutoPolicy[];

/**
 * 점령 방침이 싸우는 방법(T106 측정). 게임 명령만 부르고 규칙은 바꾸지 않는다.
 * - fixed: 늘 방벽. 전력 눈금이 낮은 왕국만 친다(세월 넘기기의 기본).
 * - advice: 리포트를 보고 배치 화면의 추천 배치대로 선다. 확인 정찰은 하지 않는다.
 * - confirm: 확인 정찰 뒤, 보이는 배치에 모의 전투로 고른 모양을 추천 배치로 다듬는다.
 * attack: 이 왕국을 칠 것인가. 없으면 전력 눈금이 내 출전 전력보다 낮을 때만 친다.
 * train: weak는 능력이 낮은 부대부터(기본), potential은 능력 상한이 높고 아직 덜 자란 부대부터 훈련한다.
 */
export interface AutoWarOptions {
  formation: "fixed" | "advice" | "confirm";
  attack?: (state: GameState, kingdomId: string) => boolean;
  train?: "weak" | "potential";
  /**
   * 연합군 방어전을 formation과 같은 방법으로 치른다(T116 측정). 없으면 정찰 없이 본거지 편성으로 막는다.
   * - fixed: 정찰하지 않고 방벽. advice: 정찰대를 보내고 추천 배치. confirm: 정찰을 강행하고 보이는 배치에 맞춘다.
   * 셋 다 침공 직전의 가을에는 원정을 내지 않는다(계절 끝내기 창이 알리는 그대로).
   * 용사도 같다(T119). 추천 배치가 정찰로 안 칸을 비키고, 쳐들어오기 직전의 여름에 원정을 쉰다.
   */
  defend?: boolean;
  /** 방어전 배치를 마치고 싸우기 직전의 상태를 본다(측정용). 상태를 바꾸지 않는다. */
  onDefense?: (state: GameState) => void;
  /** 용사와의 방어전에서 같은 것(T119 측정). */
  onHeroes?: (state: GameState) => void;
  /**
   * 라운드마다 내릴 지시(T123 측정). 게임은 넘기지 않는다: 자동 진행은 교체도 권능도 쓰지 않는다(기획서 5.2절).
   */
  orders?: (session: BattleSession, side: Side) => RoundOrders;
  /** 싸우기 전에 「기만」으로 지울 결투를 고른다(T127 측정). 게임은 넘기지 않는다. */
  deceive?: (session: BattleSession, side: Side) => CellId | undefined;
}
export const NO_WAR: AutoWarOptions = { formation: "fixed" };

/** 전투를 연다. 여는 함수는 state를 바꾸지 않으므로 「기만」을 고르면 같은 전투를 다시 연다. */
function openBattle(
  start: (opts: BattleOpts) => BattleSession,
  side: Side,
  war: AutoWarOptions,
): BattleSession {
  const session = start({ recordEvents: false });
  const deceive = war.deceive?.(session, side);
  return deceive === undefined ? session : start({ recordEvents: false, deceive });
}

/** 전투를 끝까지 치른다. side는 플레이어의 진영이다. */
function playOut(session: BattleSession, side: Side, war: AutoWarOptions): void {
  while (!isFinished(session)) stepRound(session, war.orders?.(session, side));
}

/** 정보가 없을 때의 기본 배치. */
const DEFAULT_TACTIC: TacticId = "bulwark";

/** 배치를 무엇으로 골랐는가. 정보 가치 측정 표에 쓴다. */
export type FormationBasis = "fixed" | "usualTactic" | "snapshot";

/** scoutWeakest가 싸우기로 하는 최소 등급. */
const FIGHT_LEVEL = 2;

export interface AutoBattle {
  targetId: string;
  won: boolean;
  /** T24 방침만 채운다. */
  basis?: FormationBasis;
  /** 공성 전투만(T36). 야전 뒤 이탈하지 않고 남은 부대 수. 플레이어는 원정 부대, 왕국은 전 부대 기준. */
  siege?: { playerLeft: number; kingdomLeft: number };
  /** 싸우지 않고 항복을 받은 공성(T156). */
  surrendered?: true;
}

/** 주둔 전투 하나(5단계 T60 측정). unrest는 반란이 난 속국의 그때 불만. */
export interface AutoRebellionBattle {
  kingdomId: string;
  unrest: number;
  won: boolean;
}

/** 연합군 방어전 하나(T114). */
export interface AutoCoalitionBattle {
  target: string;
  members: string[];
  won: boolean;
}

/** 용사와의 방어전 하나(T117). */
export interface AutoHeroBattle {
  party: string;
  heroes: number;
  won: boolean;
}

/** 계절 끝 영지 하나. */
export interface AutoTerritory {
  id: string;
  status: TerritoryState["status"];
  unrest?: number;
  garrison: number;
  remnant: boolean;
}

/** 그 계절의 장군 명부 변화(T35). */
export interface AutoRoster {
  active: number;
  avgAge: number;
  /** 이번 계절에 새로 들어온 장군(투항, 각성). */
  joined: { name: string; origin: GeneralState["origin"] }[];
  /** 이번 계절에 은퇴한 장군. */
  retired: string[];
  /** 이번 계절에 전사한 장군. */
  died: string[];
}

export interface AutoSeasonSummary {
  /** 진행한 계절. */
  clock: Clock;
  /** 계절을 마친 뒤 군주(T35). */
  level: number;
  rank: RankId;
  threat: number;
  territories: AutoTerritory[];
  /** 이번 계절 끝에 반란이 난 속국(T35). */
  rebels: string[];
  roster: AutoRoster;
  /** 계절을 마친 뒤 공물. */
  tribute: number;
  avgAbility: number;
  avgCohesion: number;
  battles: AutoBattle[];
  /** 원정을 냈지만 싸우지 않고 돌아온 대상. */
  retreats: string[];
  kingdoms: { id: string; power: number; units: number }[];
  /** 가문 연대기(T47). */
  family: AutoFamilySeason;
  /** 이 계절에 치른 주둔 전투(T60). */
  rebellionBattles: AutoRebellionBattle[];
  /** 이 계절에 치른 연합군 방어전(T114). */
  coalitionBattles: AutoCoalitionBattle[];
  /** 이 계절에 치른 용사와의 방어전(T117). */
  heroBattles: AutoHeroBattle[];
}

export interface AutoRunResult {
  state: GameState;
  seasons: AutoSeasonSummary[];
  /** 등급이 오른 계절(T35). 그 계절 끝에 올랐다. */
  rankUps: { rank: RankId; clock: Clock }[];
}

/** 세월 넘기기 안에서 모으는 일. */
interface Tally {
  battles: AutoBattle[];
  rebellionBattles: AutoRebellionBattle[];
  coalitionBattles: AutoCoalitionBattle[];
  heroBattles: AutoHeroBattle[];
  retreats: string[];
  rebels: string[];
}

function sameSeason(a: Clock, b: Clock): boolean {
  return a.year === b.year && a.season === b.season;
}

/** 원정을 선포할 수 있는 왕국인가: 이어져 있고 규모가 지금 등급에서 열렸다(T50). */
function declarable(state: GameState, id: string, content: Content): boolean {
  return isAdjacent(state, id, content) && kingdomSizeOpen(state, id, content);
}

function orElse(r: Result<GameState>, fallback: GameState): GameState {
  return r.ok ? r.state : fallback;
}

/** 리포트로 아는 전력이 가장 낮은 왕국. 리포트가 없는 왕국은 맨 뒤, 같으면 콘텐츠 순서. */
function weakestKingdom(
  state: GameState,
  content: Content,
  attack: AutoWarOptions["attack"] = () => true,
): string | undefined {
  const candidates = content.kingdoms
    .map((k) => k.id)
    .filter(
      (id) =>
        !foughtThisSeason(state, id) &&
        !finaleBlocked(state, id, content) &&
        declarable(state, id, content) &&
        attack(state, id),
    );
  let best: string | undefined;
  let bestPower = Infinity;
  for (const id of candidates) {
    const power = state.intel[id]?.snapshot.powerGauge ?? Infinity;
    if (best === undefined || power < bestPower) {
      best = id;
      bestPower = power;
    }
  }
  return best;
}

function nearestDungeon(state: GameState, content: Content): string | undefined {
  let best: string | undefined;
  let bestWeeks = Infinity;
  const frontier = frontierOpen(state, content);
  for (const d of content.dungeons) {
    if (d.reward.tribute <= 0) continue;
    if (d.kind === "frontier" && !frontier) continue;
    const weeks = shortestPath(d.id, content)?.weeks ?? Infinity;
    if (weeks < bestWeeks) {
      best = d.id;
      bestWeeks = weeks;
    }
  }
  return best;
}

function declare(state: GameState, target: ExpeditionTarget, content: Content): GameState {
  return orElse(
    declareExpedition(
      state,
      target,
      Object.values(state.player.formation.cells) as string[],
      state.player.formation.reserves,
      content,
    ),
    state,
  );
}

function seasonIndex(c: Clock): number {
  return c.year * 4 + c.season;
}

/**
 * T24 방침의 원정 대상: 계절마다 원정할 수 있는 왕국 목록을 차례로 돈다. offset 1은 다음 계절의 대상.
 * 3단계 T32부터 본거지나 영지와 이어진 왕국만 칠 수 있다(기획서 10.3절, Q-020).
 */
function rotationTarget(state: GameState, content: Content, offset = 0): string {
  const ids = content.kingdoms.map((k) => k.id).filter((id) => declarable(state, id, content));
  return ids[(seasonIndex(state.clock) + offset) % ids.length]!;
}

/** 점령 방침의 왕국 대상: 이어진 독립 왕국 중 리포트로 아는 전력이 가장 낮은 곳. */
/** 지금 편성의 출전 부대 전력 눈금(리포트의 전력 눈금과 같은 식). */
function ownGauge(state: GameState, content: Content): number {
  const byId = new Map(state.player.units.map((u) => [u.id, u]));
  const fielded = Object.values(state.player.formation.cells)
    .map((id) => byId.get(id!))
    .filter((u): u is UnitState => u !== undefined);
  return unitsGauge(fielded, content);
}

/**
 * 왕국과 싸울 수 있으면 인접한 독립 왕국 중 리포트가 없거나 지금 믿을 등급이 FIGHT_LEVEL 아래인 곳 하나에
 * 정찰대를 보낸다. 리포트 전력 눈금이 낮은 곳부터(리포트 없음이 먼저), 같으면 id 순.
 */
function scoutStale(state: GameState, content: Content): GameState {
  if (!canWar(state, content)) return state;
  const id = content.kingdoms
    .map((k) => k.id)
    .filter(
      (k) =>
        state.territories[k] === undefined &&
        declarable(state, k, content) &&
        currentLevel(state, k) < FIGHT_LEVEL,
    )
    .sort(
      (a, b) =>
        (state.intel[a]?.snapshot.powerGauge ?? -1) - (state.intel[b]?.snapshot.powerGauge ?? -1) ||
        a.localeCompare(b),
    )[0];
  return id === undefined ? state : scout(state, id, content);
}

function conquestTarget(
  state: GameState,
  content: Content,
  war: AutoWarOptions,
): ExpeditionTarget | undefined {
  // 잔당이 있으면 먼저 진압한다(영지 수입이 반이다).
  const remnant = Object.values(state.territories)
    .map((t) => t.remnantDungeonId)
    .filter((id): id is string => id !== undefined)
    .sort()[0];
  if (remnant !== undefined) return { kind: "dungeon", id: remnant };
  // 리포트의 전력 눈금이 내 출전 전력 눈금보다 낮은 왕국만 친다(이길 만할 때만).
  if (canWar(state, content)) {
    const id = weakestKingdom(state, content, war.attack);
    if (war.attack !== undefined && id !== undefined) return { kind: "kingdom", id };
    const theirs = id === undefined ? undefined : state.intel[id]?.snapshot.powerGauge;
    if (id !== undefined && theirs !== undefined && theirs < ownGauge(state, content)) {
      return { kind: "kingdom", id };
    }
  }
  const d = nearestDungeon(state, content);
  return d === undefined ? undefined : { kind: "dungeon", id: d };
}

/**
 * 「속국 위주」: 주둔이 모자란 속국마다 남는 부대 중 표시 능력이 낮은 부대부터 채운다(출전 전력을 지키려고).
 * 「속국 방치」: 주둔을 비운다. 원정 중이면 손대지 않는다.
 */
function arrangeGarrisons(
  state: GameState,
  policy: ConquestPolicy,
  content: Content,
  garrison = VASSAL_GARRISON,
  guard?: AutoWorldOptions["guard"],
): GameState {
  let next = state;
  const want = policy === "vassalNeglect" ? 0 : garrison;
  for (const id of Object.keys(next.territories).sort()) {
    const t = next.territories[id]!;
    // 「멸망 위주」에는 괴뢰 왕조만 주둔이 필요하다(T150).
    if (policy === "conquestRuin" && t.king === undefined) continue;
    if (t.status === "vassal" && guard === "strong") {
      const theirs = kingdomGauge(next, id, content);
      if (garrisonGauge(next, id, content) > theirs) continue;
      const one = next.player.units
        .filter(
          (u) =>
            garrisonOf(next, u.id) === undefined &&
            !awayOnExpedition(next, u.id) &&
            unitsGauge([u], content) > theirs,
        )
        .sort(
          (a, b) =>
            effectiveAbility(a, content) - effectiveAbility(b, content) || a.id.localeCompare(b.id),
        )[0];
      if (one !== undefined) {
        next = orElse(setGarrison(next, id, [one.id], content), next);
        continue;
      }
    }
    if (t.status !== "vassal" || t.garrison.length === want) continue;
    let ids = t.garrison.slice(0, want);
    if (ids.length < want) {
      const free = next.player.units
        .filter((u) => garrisonOf(next, u.id) === undefined && !awayOnExpedition(next, u.id))
        .sort(
          (a, b) => unitAbility(a, content) - unitAbility(b, content) || a.id.localeCompare(b.id),
        );
      ids = [...ids, ...free.slice(0, want - ids.length).map((u) => u.id)];
    }
    next = orElse(setGarrison(next, id, ids, content), next);
  }
  return next;
}

/**
 * 「속국 위주」: 주둔으로 빠진 만큼 출전 11개가 모자라면 부대를 창설해 채운다(가장 많은 병종으로).
 * 병영이 가득 차면 병영을 짓는다(공사 중이 아닐 때). 새 부대는 편성 빈 칸에 들어간다.
 */
function fillSortie(state: GameState, content: Content): GameState {
  const free = (s: GameState) =>
    s.player.units.filter((u) => garrisonOf(s, u.id) === undefined && !awayOnExpedition(s, u.id))
      .length;
  if (free(state) >= SORTIE) return state;
  const counts = new Map<TroopId, number>();
  for (const u of state.player.units) counts.set(u.troop, (counts.get(u.troop) ?? 0) + 1);
  const troop = [...counts.entries()].sort(
    (a, b) => b[1] - a[1] || a[0].localeCompare(b[0]),
  )[0]![0];
  let next = state;
  while (free(next) < SORTIE) {
    const r = foundUnit(next, troop, content);
    if (!r.ok) break;
    next = r.state;
  }
  if (next !== state) next = fieldBench(next, content);
  if (free(next) < SORTIE && buildError(next, "barracks", content) === undefined) {
    next = orElse(applyDecision(next, { kind: "build", facility: "barracks" }, content), next);
  }
  return next;
}

/**
 * 편성이 11개보다 적으면 편성 밖 부대(주둔·원정·예비대 아님)를 빈 칸에 넣는다.
 * 매번 적성이 가장 높은 (칸, 부대) 짝부터. state를 바꾸지 않는다.
 */
function fieldBench(state: GameState, content: Content): GameState {
  const next = structuredClone(state);
  const f = next.player.formation;
  const placed = new Set([...Object.values(f.cells), ...f.reserves]);
  const bench = next.player.units.filter(
    (u) =>
      !placed.has(u.id) && garrisonOf(next, u.id) === undefined && !awayOnExpedition(next, u.id),
  );
  const empty = (["F", "M", "B"] as const).flatMap((row) =>
    [1, 2, 3, 4, 5, 6, 7]
      .map((lane) => `${row}${lane}` as CellId)
      .filter((c) => f.cells[c] === undefined),
  );
  while (Object.keys(f.cells).length < SORTIE && bench.length > 0 && empty.length > 0) {
    let best: [CellId, UnitState, number] | undefined;
    for (const c of empty) {
      for (const u of bench) {
        const apt = unitAptitude(u, c, content);
        if (best === undefined || apt > best[2]) best = [c, u, apt];
      }
    }
    const [c, u] = best!;
    f.cells[c] = u.id;
    empty.splice(empty.indexOf(c), 1);
    bench.splice(bench.indexOf(u), 1);
  }
  return next;
}

/** 훈련으로 더 자랄 것이 없는 부대: 능력이 상한이고 연대가 가득하다. */
function grown(unit: UnitState, content: Content): boolean {
  const cap = unit.foundStat + content.campaign.growth.capOverFound;
  return unitAbility(unit, content) >= cap - 1 && unit.cohesion >= 99;
}

/** 병종 주 능력과 가장 많이 겹치는 열 훈련. 같으면 전열, 중열, 후열 순. */
function drillFor(unit: UnitState, content: Content): DrillPolicy {
  const mains = new Set(content.troops.find((t) => t.id === unit.troop)!.mainStats);
  const options: [DrillPolicy, readonly StatId[]][] = [
    ["front", ["hp", "def", "thr"]],
    ["middle", ["mind", "sup"]],
    ["back", ["atk", "crit"]],
  ];
  let best = options[0]!;
  for (const o of options) {
    if (o[1].filter((x) => mains.has(x)).length > best[1].filter((x) => mains.has(x)).length) {
      best = o;
    }
  }
  return best[0];
}

/**
 * 점령 방침의 육성(T36 이후, 사람 플레이어 흉내):
 * - 훈련 방침은 주둔하지 않은 부대 중 표시 능력이 낮은 부대부터 훈련 한도만큼, 병종 주 능력에 맞는 열 훈련.
 * - 훈련 시설은 지을 수 있고, 지은 뒤 공물이 다음 계절 정산 적자를 버틸 만하면 짓는다.
 * 원정 중이 아닐 때만 부른다.
 */
export function trainArmy(
  state: GameState,
  content: Content,
  prefer: "weak" | "potential" = "weak",
): GameState {
  let next = state;
  const cost = buildCost(next, "training", content);
  const deficit = Math.max(0, -seasonSettleTotal(next, content));
  if (buildError(next, "training", content) === undefined && next.tribute - cost >= deficit) {
    next = orElse(applyDecision(next, { kind: "build", facility: "training" }, content), next);
  }
  const want = next.player.units
    .filter((u) => garrisonOf(next, u.id) === undefined)
    .filter((u) => prefer === "weak" || !grown(u, content))
    .sort(
      (a, b) =>
        (prefer === "weak" ? 0 : b.foundStat - a.foundStat) ||
        unitAbility(a, content) - unitAbility(b, content) ||
        a.id.localeCompare(b.id),
    )
    .slice(0, drillLimit(next, content));
  const keep = new Set(want.map((u) => u.id));
  for (const u of next.player.units) {
    if (u.drill !== null && !keep.has(u.id))
      next = orElse(setDrill(next, u.id, null, content), next);
  }
  for (const u of want) {
    const policy = drillFor(u, content);
    if (u.drill !== policy) next = orElse(setDrill(next, u.id, policy, content), next);
  }
  return next;
}

function conquestChoice(
  state: GameState,
  policy: ConquestPolicy,
  kingdomId: string,
  world: AutoWorldOptions,
): ConquestChoice {
  const choices = conquestChoices(state, kingdomId);
  if (world.house === "puppet" && choices.includes("puppet")) return "puppet";
  if (policy === "conquestRuin") return "ruin";
  return choices.includes("vassal") ? "vassal" : "ruin";
}

function scout(state: GameState, kingdomId: string, content: Content): GameState {
  return orElse(applyDecision(state, { kind: "scout", kingdomId, mode: "scout" }, content), state);
}

/**
 * T24 방침 공통: 놀고 있는 장군을 표시 능력이 높은 부대부터 배속한다(세 방침 모두 같게).
 * 원정 중이 아닐 때만 한다.
 */
function assignIdleGenerals(state: GameState, content: Content): GameState {
  let next = state;
  const taken = new Set(next.player.units.map((u) => u.generalId).filter((g) => g !== undefined));
  const free = next.player.units
    .filter((u) => u.generalId === undefined)
    .sort((a, b) => unitAbility(b, content) - unitAbility(a, content) || a.id.localeCompare(b.id));
  for (const g of activeGenerals(next.player.generals)) {
    if (taken.has(g.id) || !canLead(g, content)) continue;
    const unit = free.shift();
    if (unit === undefined) break;
    next = orElse(assignGeneral(next, unit.id, g.id, content), next);
  }
  return next;
}

/** 용사와 연합군이 오는 계절의 바로 앞(season.ts와 같은 구조 상수). */
const SUMMER = 1;
const AUTUMN = 2;

/** 소식을 들은 연합군이나 용사를 방법에 맞게 정찰한다. 들켜서 등급이 모자라면 다음 계절에 다시 보낸다. */
function scoutInvader(
  state: GameState,
  id: typeof COALITION_ID | typeof HEROES_ID,
  content: Content,
  war: AutoWarOptions,
): GameState {
  const c = id === COALITION_ID ? state.coalition : state.heroRaid;
  if (war.defend !== true || war.formation === "fixed" || c?.phase !== "declared") return state;
  const mode = war.formation === "confirm" ? "force" : "scout";
  const want = mode === "force" ? 3 : FIGHT_LEVEL;
  if ((c.report?.level ?? 0) >= want) return state;
  if (state.pendingScouts.some((p) => p.kingdomId === id)) return state;
  return orElse(applyDecision(state, { kind: "scout", kingdomId: id, mode }, content), state);
}

/** 방어전의 배치를 방법대로 정한다. 배치 화면이 아는 것만 쓴다. */
export function arrangeDefense(
  state: GameState,
  method: AutoWarOptions["formation"],
  content: Content,
): GameState {
  const set = (s: GameState, f: FormationState) =>
    orElse(setDefenseFormation(s, f.cells, f.reserves, content), s);
  const units = defenders(state);
  if (method === "fixed") {
    return set(state, assignFormation(units, DEFAULT_TACTIC, content, { allowShort: true }));
  }
  const report = state.coalition?.report;
  let next = state;
  const snap = report?.snapshot;
  if (
    method === "confirm" &&
    report !== undefined &&
    report.level >= 3 &&
    snap !== undefined &&
    "cells" in snap
  ) {
    next = set(next, bestDefense(next, snap as ReportL3, units, content).formation);
  }
  const view = deployView(next, content);
  if (view === undefined) return next;
  const r = recommendFormation(next, view, view.formation.cells, content);
  return r === undefined ? next : set(next, r.formation);
}

/** 계절 첫머리의 결정. */
function decide(
  state: GameState,
  policy: AutoPolicy,
  content: Content,
  world: AutoWorldOptions,
  war: AutoWarOptions,
): GameState {
  if (policy === "idle") return state;
  if (isConquestPolicy(policy)) {
    let next = assignIdleGenerals(state, content);
    next = scoutInvader(next, COALITION_ID, content, war);
    next = scoutInvader(next, HEROES_ID, content, war);
    next = arrangeGarrisons(next, policy, content, world.garrison, world.guard);
    if (policy === "conquestVassal") next = fillSortie(next, content);
    next = trainArmy(next, content, war.train);
    next = scoutStale(next, content);
    if (
      war.defend === true &&
      next.coalition?.phase === "declared" &&
      next.clock.season === AUTUMN
    ) {
      return next;
    }
    if (
      war.defend === true &&
      next.heroRaid?.phase === "declared" &&
      next.clock.season === SUMMER
    ) {
      return next;
    }
    const target = conquestTarget(next, content, war);
    return target === undefined ? next : declare(next, target, content);
  }
  if (policy === "blind" || policy === "grade2" || policy === "grade3") {
    state = assignIdleGenerals(state, content);
  }
  if (policy === "blind" || policy === "grade3") {
    return declare(state, { kind: "kingdom", id: rotationTarget(state, content) }, content);
  }
  if (policy === "grade2") {
    const next = scout(state, rotationTarget(state, content, 1), content);
    return declare(next, { kind: "kingdom", id: rotationTarget(next, content) }, content);
  }
  if (policy === "dungeon") {
    const id = nearestDungeon(state, content);
    return id === undefined ? state : declare(state, { kind: "dungeon", id }, content);
  }
  const id = weakestKingdom(state, content);
  if (id === undefined) return state;
  let next = state;
  if (currentLevel(next, id) < FIGHT_LEVEL) {
    next = orElse(
      applyDecision(next, { kind: "scout", kingdomId: id, mode: "scout" }, content),
      next,
    );
  }
  return declare(next, { kind: "kingdom", id }, content);
}

function withFormation(state: GameState, f: FormationState, content: Content): GameState {
  return orElse(setExpeditionFormation(state, f.cells, f.reserves, content), state);
}

/** 배치 화면의 추천 배치(T95)대로 선다. 지금 편성에서 시작한다. */
function recommended(state: GameState, content: Content): GameState {
  const view = deployView(state, content);
  if (view === undefined) return state;
  const r = recommendFormation(state, view, view.formation.cells, content);
  return r === undefined ? state : withFormation(state, r.formation, content);
}

/** 확인 정찰로 등급 3을 얻으면 모의 전투로 가장 나은 모양을 고르고, 추천 배치로 자리를 다듬는다. */
function confirmed(state: GameState, kingdomId: string, content: Content): GameState {
  const next = orElse(advanceWeek(state, "confirmScout", content), state);
  const snap = next.intel[kingdomId]?.snapshot;
  if (currentLevel(next, kingdomId) < 3 || snap === undefined || !("cells" in snap)) {
    return recommended(next, content);
  }
  const best = bestAgainstSnapshot(next, snap as ReportL3, content);
  return recommended(withFormation(next, best.formation, content), content);
}

/** 도착했을 때: 싸울지, 어떤 배치로 싸울지. */
function atArrival(
  state: GameState,
  policy: AutoPolicy,
  content: Content,
  war: AutoWarOptions,
): { state: GameState; fight: boolean; basis?: FormationBasis } {
  const exp = battleExpedition(state)!;
  if (exp.targetKind === "dungeon") {
    // 시련 던전은 혈통을 노리는 방침(T150)만 간다. 추천 배치로 선다.
    const planned = isTrial(exp.targetId, content) && war.formation !== "fixed";
    return { state: planned ? recommended(state, content) : state, fight: true };
  }
  if (policy === "scoutWeakest") {
    return { state, fight: currentLevel(state, exp.targetId) >= FIGHT_LEVEL };
  }
  if (isConquestPolicy(policy)) {
    if (war.formation === "advice") return { state: recommended(state, content), fight: true };
    if (war.formation === "confirm") {
      return { state: confirmed(state, exp.targetId, content), fight: true };
    }
    return {
      state: withFormation(state, tacticFormation(state, DEFAULT_TACTIC, content), content),
      fight: true,
    };
  }
  if (policy !== "blind" && policy !== "grade2" && policy !== "grade3") {
    return { state, fight: true };
  }
  let next = state;
  if (policy === "grade3") {
    next = orElse(advanceWeek(next, "confirmScout", content), next);
    const r = next.intel[exp.targetId];
    if (r !== undefined && r.takenLevel >= 3 && !r.detected && r.snapshot.level >= 3) {
      const snap = r.snapshot as Extract<typeof r.snapshot, { level: 3 }>;
      const best = bestAgainstSnapshot(next, snap, content);
      return {
        state: withFormation(next, best.formation, content),
        fight: true,
        basis: "snapshot",
      };
    }
  }
  if (policy !== "blind") {
    const tactic = counterTactic(next, exp.targetId);
    if (tactic !== undefined) {
      return {
        state: withFormation(next, tacticFormation(next, tactic, content), content),
        fight: true,
        basis: "usualTactic",
      };
    }
  }
  return {
    state: withFormation(next, tacticFormation(next, DEFAULT_TACTIC, content), content),
    fight: true,
    basis: "fixed",
  };
}

/**
 * 기다리는 주둔 전투를 모두 치른다(T33). 배치는 플레이어 편성의 전술 규칙으로 주둔 부대를 세운다.
 * 세월 넘기기는 자동 배치·자동 진행이다(작업 지시서 T33).
 */
export function fightRebellions(
  state: GameState,
  content: Content,
  out?: AutoRebellionBattle[],
  war: AutoWarOptions = NO_WAR,
): GameState {
  let next = state;
  while (next.rebellions.length > 0) {
    const id = next.rebellions[0]!.kingdomId;
    const unrest = next.territories[id]?.unrest ?? 0;
    const tactic = classifyTactic(next.player.formation, content);
    const set = setRebellionFormation(
      next,
      defaultRebellionFormation(next, id, tactic, content).cells,
    );
    if (!set.ok) break;
    const session = openBattle((o) => startRebellionBattle(set.state, content, o), "a", war);
    playOut(session, "a", war);
    const result = finishBattle(session);
    const r = resolveRebellion(set.state, result, content);
    if (!r.ok) break;
    out?.push({ kingdomId: id, unrest, won: result.winner === "a" });
    next = r.state;
  }
  return next;
}

/** 용사와의 방어전의 배치. 배치 화면이 아는 것만 쓴다. */
export function arrangeHome(
  state: GameState,
  method: AutoWarOptions["formation"],
  content: Content,
): GameState {
  const set = (f: FormationState) =>
    orElse(setHomeDefense(state, f.cells, f.reserves, content), state);
  if (method === "fixed") {
    return set(assignFormation(defendersAt(state), DEFAULT_TACTIC, content, { allowShort: true }));
  }
  const view = deployView(state, content);
  if (view === undefined) return state;
  const r = recommendFormation(state, view, view.formation.cells, content);
  return r === undefined ? state : set(r.formation);
}

/** 본거지에 온 용사를 막는다(T117). war.defend가 없으면 기본 배치로 막는다. */
function fightHeroes(
  state: GameState,
  content: Content,
  out: Tally,
  war: AutoWarOptions,
): GameState {
  const raid = state.heroRaid;
  if (raid === undefined || homeBattleError(state) !== "heroesPending") return state;
  const next = war.defend === true ? arrangeHome(state, war.formation, content) : state;
  war.onHeroes?.(next);
  const session = openBattle((o) => startHeroBattle(next, content, o), "a", war);
  playOut(session, "a", war);
  const result = finishBattle(session);
  const r = resolveHeroes(next, result, content);
  if (!r.ok) return next;
  out.heroBattles.push({
    party: raid.party,
    heroes: Object.keys(raid.cells).length,
    won: result.winner === "a",
  });
  return r.state;
}

/**
 * 기다리는 방어전을 모두 치른다: 반란의 주둔 전투, 연합군(T114), 용사(T117). 연합군은 war.defend가 없으면 기본
 * 배치로 막는다.
 */
function fightHomeBattles(
  state: GameState,
  content: Content,
  out: Tally,
  war: AutoWarOptions,
): GameState {
  let next = fightRebellions(state, content, out.rebellionBattles, war);
  const c = next.coalition;
  if (c === undefined || homeBattleError(next) !== "coalitionPending") {
    return fightHeroes(next, content, out, war);
  }
  if (war.defend === true) next = arrangeDefense(next, war.formation, content);
  war.onDefense?.(next);
  const session = openBattle((o) => startDefenseBattle(next, content, o), "a", war);
  playOut(session, "a", war);
  const result = finishBattle(session);
  const r = resolveDefense(next, result, content);
  if (!r.ok) return next;
  out.coalitionBattles.push({
    target: c.target,
    members: [...c.members],
    won: result.winner === "a",
  });
  return fightHeroes(r.state, content, out, war);
}

/** 원정을 끝까지 진행한다. 도착하면 싸우거나 회군한다. */
/** 받을 수 있는 덤을 모두 받는다(T153). 방침이 없으면 그대로다. */
function takeBonuses(state: GameState, world: AutoWorldOptions, content: Content): GameState {
  if (world.bonus === undefined) return state;
  let next = state;
  for (const kind of ["spoils", "relief"] as const) {
    const r = takeBonus(next, kind, content);
    if (r.ok) next = r.state;
  }
  return next;
}

function runExpedition(
  state: GameState,
  policy: AutoPolicy,
  content: Content,
  out: Tally,
  fam: AutoFamilyOptions,
  war: AutoWarOptions,
  world: AutoWorldOptions,
): GameState {
  let next = state;
  /** 한 주 나아간다. 계절을 넘기면 그 계절 끝의 반란을 센다. */
  const step = (r: Result<GameState>): boolean => {
    if (!r.ok) return false;
    out.rebels.push(...rebelsBetween(next, r.state));
    next = r.state;
    return true;
  };
  // 원정 한 번은 유한한 주수로 끝난다. 거부가 되풀이되면 멈추도록 한 주씩만 나아간다.
  // 세월 넘기기는 전선 하나만 쓴다(원정을 하나씩 낸다).
  while (openExpeditions(next).length > 0) {
    next = takeBonuses(next, world, content);
    // 원정이 계절을 넘기다 반란이 나거나 연합군이 오면 방어전부터(T33, T114).
    if (homeBattleError(next) !== undefined) {
      next = fightHomeBattles(next, content, out, war);
      continue;
    }
    const exp = openExpeditions(next)[0]!;
    if (exp.phase === "battle" && exp.result === undefined) {
      const arrival = atArrival(next, policy, content, war);
      next = arrival.state;
      if (arrival.fight) {
        const at = next;
        const session = openBattle(
          (o) => startExpeditionBattle(at, content, o),
          playerSide(exp),
          war,
        );
        playOut(session, playerSide(exp), war);
        const result = finishBattle(session);
        const r = resolveExpeditionBattle(next, result, content);
        if (!r.ok) break;
        next = familyAfterBattle(r.state, fam, content);
        out.battles.push({
          targetId: exp.targetId,
          won: result.winner === "a",
          ...(arrival.basis === undefined ? {} : { basis: arrival.basis }),
        });
        continue;
      }
      out.retreats.push(exp.targetId);
      if (!step(advanceWeek(next, "retreat", content))) break;
      continue;
    }
    // 점령 선택(T32): 점령 방침은 방침대로, 그 밖의 방침은 멸망을 고른다.
    if (exp.phase === "conquest") {
      const choice = isConquestPolicy(policy)
        ? conquestChoice(next, policy, exp.targetId, world)
        : "ruin";
      const r = conquer(next, choice, content);
      if (!r.ok) break;
      next = r.state;
      continue;
    }
    // 공성(T31): 점령 방침은 공성을 치르고, 그 밖의 방침은 배상받고 회군한다.
    if (exp.phase === "siege") {
      if (isConquestPolicy(policy) && canSiege(next, content)) {
        if (siegePending(exp)) {
          if (war.formation !== "fixed") next = recommended(next, content);
          const kingdomOut = new Set(exp.siege?.kingdomOut ?? []);
          const siege = {
            playerLeft: exp.units.length + exp.reserves.length,
            kingdomLeft: next.kingdoms[exp.targetId]!.units.filter((u) => !kingdomOut.has(u.id))
              .length,
          };
          const yielded = takeSurrender(next, content);
          if (yielded.ok) {
            next = yielded.state;
            out.battles.push({ targetId: exp.targetId, won: true, siege, surrendered: true });
            continue;
          }
          const at = next;
          const session = openBattle(
            (o) => startExpeditionBattle(at, content, o),
            playerSide(exp),
            war,
          );
          playOut(session, playerSide(exp), war);
          const result = finishBattle(session);
          const r = resolveExpeditionBattle(next, result, content);
          if (!r.ok) break;
          next = r.state;
          out.battles.push({
            targetId: exp.targetId,
            won: result.winner === playerSide(exp),
            siege,
          });
          continue;
        }
        if (!step(advanceWeek(next, "continue", content))) break;
        continue;
      }
      if (!step(advanceWeek(next, "retreat", content))) break;
      continue;
    }
    if (!step(advanceWeek(next, "continue", content))) break;
  }
  return takeBonuses(next, world, content);
}

/**
 * 계절 끝 반란(T33)을 센다: before의 속국 중 after에서 독립했거나(영지가 사라짐) 주둔 전투를 기다리는 곳.
 * 계절이 바뀌지 않았으면 빈 목록.
 */
function rebelsBetween(before: GameState, after: GameState): string[] {
  if (sameSeason(before.clock, after.clock)) return [];
  const waiting = new Set(after.rebellions.map((r) => r.kingdomId));
  return Object.values(before.territories)
    .filter((t) => t.status === "vassal")
    .map((t) => t.kingdomId)
    .filter((id) => after.territories[id] === undefined || waiting.has(id))
    .sort();
}

function rosterChange(before: GameState, after: GameState): AutoRoster {
  const was = new Map(before.player.generals.map((g) => [g.id, g]));
  const now = new Set(after.player.generals.map((g) => g.id));
  const active = activeGenerals(after.player.generals);
  return {
    active: active.length,
    avgAge: active.reduce((a, g) => a + g.age, 0) / Math.max(1, active.length),
    joined: after.player.generals
      .filter((g) => !was.has(g.id))
      .map((g) => ({ name: g.name, origin: g.origin })),
    retired: after.player.generals
      .filter((g) => g.retired && was.get(g.id)?.retired === false)
      .map((g) => g.name),
    died: before.player.generals.filter((g) => !now.has(g.id)).map((g) => g.name),
  };
}

function summarize(
  clock: Clock,
  start: GameState,
  state: GameState,
  out: Tally,
  content: Content,
): AutoSeasonSummary {
  const units = state.player.units;
  const n = Math.max(1, units.length);
  return {
    clock,
    level: state.lord.level,
    rank: state.lord.rank,
    threat: state.lord.threat,
    territories: Object.values(state.territories)
      .sort((a, b) => a.kingdomId.localeCompare(b.kingdomId))
      .map((t) => ({
        id: t.kingdomId,
        status: t.status,
        ...(t.unrest === undefined ? {} : { unrest: t.unrest }),
        garrison: t.garrison.length,
        remnant: t.remnantDungeonId !== undefined,
      })),
    rebels: out.rebels,
    roster: rosterChange(start, state),
    tribute: state.tribute,
    avgAbility: units.reduce((s, u) => s + unitAbility(u, content), 0) / n,
    avgCohesion: units.reduce((s, u) => s + u.cohesion, 0) / n,
    battles: out.battles,
    retreats: out.retreats,
    kingdoms: Object.keys(state.kingdoms)
      .sort()
      .map((id) => {
        const k = state.kingdoms[id]!;
        return { id, power: powerGauge(k, content), units: k.units.length };
      }),
    family: familyChange(start, state),
    rebellionBattles: out.rebellionBattles,
    coalitionBattles: out.coalitionBattles,
    heroBattles: out.heroBattles,
  };
}

/** 한 계절을 진행한다. 원정이 계절을 넘기면 그 경계가 계절의 끝이다. */
export function autoSeason(
  state: GameState,
  policy: AutoPolicy,
  content: Content,
  fam: AutoFamilyOptions = NO_FAMILY,
  world: AutoWorldOptions = NO_WORLD,
  war: AutoWarOptions = NO_WAR,
): { state: GameState; summary: AutoSeasonSummary } {
  const clock = { ...state.clock };
  const out: Tally = {
    battles: [],
    rebellionBattles: [],
    coalitionBattles: [],
    heroBattles: [],
    retreats: [],
    rebels: [],
  };
  // 지난 계절 끝에 난 반란의 주둔 전투와 연합군 방어전을 먼저 치른다(T33, T114).
  let next = fightHomeBattles(state, content, out, war);
  // 이전 계절에서 넘어온 원정이 있으면 먼저 마친다.
  next = runExpedition(next, policy, content, out, fam, war, world);
  if (sameSeason(next.clock, clock)) {
    next = houseDecide(next, world.house, content, war.attack, world.houseSpare);
    next = familyDecide(next, fam, content);
    // 월드 방침(T60): 평의회, 망명 장군, 성장. 기본값(NO_WORLD)이면 아무것도 하지 않는다.
    next = worldDecide(next, world, content);
    const trial = world.house === undefined ? undefined : bloodTrialTarget(next, content);
    if (trial !== undefined) {
      next = declare(next, { kind: "dungeon", id: trial }, content);
      next = runExpedition(next, policy, content, out, fam, war, world);
    }
  }
  if (sameSeason(next.clock, clock)) {
    next = decide(next, policy, content, world, war);
    next = runExpedition(next, policy, content, out, fam, war, world);
  }
  if (sameSeason(next.clock, clock)) {
    // 부부의 시간(2026-12-07 개정): 군사 결정과 원정 뒤 남은 결정으로. 원정이 계절을 넘기면 여기 오지 않는다.
    next = coupleTimeDecide(next, fam, content);
    const ended = endSeason(next, content);
    out.rebels.push(...rebelsBetween(next, ended));
    next = ended;
  }
  return { state: next, summary: summarize(clock, state, next, out, content) };
}

/**
 * seasons 계절을 진행한다. fam은 가문 자동 방침(T47), onSeason은 계절마다 진행률을 알린다(Web Worker).
 */
export function autoRun(
  state: GameState,
  seasons: number,
  policy: AutoPolicy,
  content: Content,
  fam: AutoFamilyOptions = NO_FAMILY,
  onSeason?: (done: number, total: number) => void,
  world: AutoWorldOptions = NO_WORLD,
): AutoRunResult {
  let next = state;
  const list: AutoSeasonSummary[] = [];
  const rankUps: AutoRunResult["rankUps"] = [];
  for (let i = 0; i < seasons; i++) {
    const r = autoSeason(next, policy, content, fam, world);
    if (r.state.lord.rank !== next.lord.rank) {
      rankUps.push({ rank: r.state.lord.rank, clock: r.summary.clock });
    }
    next = r.state;
    list.push(r.summary);
    onSeason?.(i + 1, seasons);
  }
  return { state: next, seasons: list, rankUps };
}

/**
 * 「장군만 늙히기」(T35, 개발 도구): 전투도 계절도 없이 플레이어와 왕국 장군을 years년 늙힌다.
 * 봄마다 하는 노화(능력 하락, 은퇴 판정)와 같다. 시계는 그대로이고, 판정은 게임 rng에서 갈라 쓴다.
 */
export function ageGeneralsOnly(
  state: GameState,
  years: number,
  content: Content,
): { state: GameState; retired: string[] } {
  const next = structuredClone(state);
  const base = createRng(next.rngState).fork(`ageOnly:${next.clock.year}.${next.clock.season}`);
  for (let i = 0; i < years; i++) ageAllGenerals(next, content, base.fork(`year:${i}`));
  const was = new Map(state.player.generals.map((g) => [g.id, g.retired]));
  return {
    state: next,
    retired: next.player.generals
      .filter((g) => g.retired && was.get(g.id) === false)
      .map((g) => g.name),
  };
}
