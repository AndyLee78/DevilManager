import type { Content } from "@content/schema";
import { finishBattle, isFinished, stepRound } from "@engine/battle/simulate";
import {
  advanceWeek,
  classifyTactic,
  declareExpedition,
  foughtThisSeason,
  resolveExpeditionBattle,
  setExpeditionFormation,
  shortestPath,
  startExpeditionBattle,
  type ExpeditionTarget,
} from "./expedition";
import { assignGeneral } from "./barracks";
import { conquer } from "./conquest";
import { currentLevel, powerGauge } from "./intel";
import { bestAgainstSnapshot, counterTactic, tacticFormation } from "./intelPolicy";
import { activeGenerals } from "./generals";
import { frontierOpen } from "./levels";
import type { Result } from "./result";
import { isAdjacent } from "./territory";
import {
  defaultRebellionFormation,
  resolveRebellion,
  setRebellionFormation,
  startRebellionBattle,
} from "./vassal";
import { applyDecision, endSeason } from "./season";
import type { Clock, FormationState, GameState, TacticId } from "./types";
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
 */
export type AutoPolicy = "idle" | "scoutWeakest" | "dungeon" | "blind" | "grade2" | "grade3";
export const AUTO_POLICIES: readonly AutoPolicy[] = [
  "idle",
  "scoutWeakest",
  "dungeon",
  "blind",
  "grade2",
  "grade3",
];
export const INTEL_POLICIES = [
  "blind",
  "grade2",
  "grade3",
] as const satisfies readonly AutoPolicy[];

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
}

export interface AutoSeasonSummary {
  /** 진행한 계절. */
  clock: Clock;
  /** 계절을 마친 뒤 공물. */
  tribute: number;
  avgAbility: number;
  avgCohesion: number;
  battles: AutoBattle[];
  /** 원정을 냈지만 싸우지 않고 돌아온 대상. */
  retreats: string[];
  kingdoms: { id: string; power: number; units: number }[];
}

export interface AutoRunResult {
  state: GameState;
  seasons: AutoSeasonSummary[];
}

function sameSeason(a: Clock, b: Clock): boolean {
  return a.year === b.year && a.season === b.season;
}

function orElse(r: Result<GameState>, fallback: GameState): GameState {
  return r.ok ? r.state : fallback;
}

/** 리포트로 아는 전력이 가장 낮은 왕국. 리포트가 없는 왕국은 맨 뒤, 같으면 콘텐츠 순서. */
function weakestKingdom(state: GameState, content: Content): string | undefined {
  const candidates = content.kingdoms
    .map((k) => k.id)
    .filter((id) => !foughtThisSeason(state, id) && isAdjacent(state, id, content));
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
  const ids = content.kingdoms.map((k) => k.id).filter((id) => isAdjacent(state, id, content));
  return ids[(seasonIndex(state.clock) + offset) % ids.length]!;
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
    if (taken.has(g.id)) continue;
    const unit = free.shift();
    if (unit === undefined) break;
    next = orElse(assignGeneral(next, unit.id, g.id, content), next);
  }
  return next;
}

/** 계절 첫머리의 결정. */
function decide(state: GameState, policy: AutoPolicy, content: Content): GameState {
  if (policy === "idle") return state;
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

/** 도착했을 때: 싸울지, 어떤 배치로 싸울지. */
function atArrival(
  state: GameState,
  policy: AutoPolicy,
  content: Content,
): { state: GameState; fight: boolean; basis?: FormationBasis } {
  const exp = state.expedition!;
  if (exp.targetKind === "dungeon") return { state, fight: true };
  if (policy === "scoutWeakest") {
    return { state, fight: currentLevel(state, exp.targetId) >= FIGHT_LEVEL };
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
export function fightRebellions(state: GameState, content: Content): GameState {
  let next = state;
  while (next.rebellions.length > 0) {
    const id = next.rebellions[0]!.kingdomId;
    const tactic = classifyTactic(next.player.formation, content);
    const set = setRebellionFormation(
      next,
      defaultRebellionFormation(next, id, tactic, content).cells,
    );
    if (!set.ok) break;
    const session = startRebellionBattle(set.state, content, { recordEvents: false });
    while (!isFinished(session)) stepRound(session);
    const r = resolveRebellion(set.state, finishBattle(session), content);
    if (!r.ok) break;
    next = r.state;
  }
  return next;
}

/** 원정을 끝까지 진행한다. 도착하면 싸우거나 회군한다. */
function runExpedition(
  state: GameState,
  policy: AutoPolicy,
  content: Content,
  out: { battles: AutoBattle[]; retreats: string[] },
): GameState {
  let next = state;
  // 원정 한 번은 유한한 주수로 끝난다. 거부가 되풀이되면 멈추도록 한 주씩만 나아간다.
  while (next.expedition !== null && next.expedition.phase !== "done") {
    // 원정이 계절을 넘기다 반란이 나면 주둔 전투부터(T33).
    if (next.rebellions.length > 0) {
      next = fightRebellions(next, content);
      continue;
    }
    const exp = next.expedition;
    if (exp.phase === "battle" && exp.result === undefined) {
      const arrival = atArrival(next, policy, content);
      next = arrival.state;
      if (arrival.fight) {
        const session = startExpeditionBattle(next, content, { recordEvents: false });
        while (!isFinished(session)) stepRound(session);
        const result = finishBattle(session);
        const r = resolveExpeditionBattle(next, result, content);
        if (!r.ok) break;
        next = r.state;
        out.battles.push({
          targetId: exp.targetId,
          won: result.winner === "a",
          ...(arrival.basis === undefined ? {} : { basis: arrival.basis }),
        });
        continue;
      }
      out.retreats.push(exp.targetId);
      const r = advanceWeek(next, "retreat", content);
      if (!r.ok) break;
      next = r.state;
      continue;
    }
    // 공성(3단계 T31): 자동 진행은 배상받고 회군한다. 공성 방침은 세월 넘기기 확장(T35)에서 더한다.
    // 그래도 점령 선택에 이르면 멸망을 고른다(TODO T35: 「멸망 위주」「속국 위주」 방침).
    if (exp.phase === "conquest") {
      const r = conquer(next, "ruin", content);
      if (!r.ok) break;
      next = r.state;
      continue;
    }
    if (exp.phase === "siege") {
      const r = advanceWeek(next, "retreat", content);
      if (!r.ok) break;
      next = r.state;
      continue;
    }
    const r = advanceWeek(next, "continue", content);
    if (!r.ok) break;
    next = r.state;
  }
  return next;
}

function summarize(
  clock: Clock,
  state: GameState,
  out: { battles: AutoBattle[]; retreats: string[] },
  content: Content,
): AutoSeasonSummary {
  const units = state.player.units;
  const n = Math.max(1, units.length);
  return {
    clock,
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
  };
}

/** 한 계절을 진행한다. 원정이 계절을 넘기면 그 경계가 계절의 끝이다. */
export function autoSeason(
  state: GameState,
  policy: AutoPolicy,
  content: Content,
): { state: GameState; summary: AutoSeasonSummary } {
  const clock = { ...state.clock };
  const out = { battles: [] as AutoBattle[], retreats: [] as string[] };
  // 지난 계절 끝에 난 반란의 주둔 전투를 먼저 치른다(T33).
  let next = fightRebellions(state, content);
  // 이전 계절에서 넘어온 원정이 있으면 먼저 마친다.
  next = runExpedition(next, policy, content, out);
  if (sameSeason(next.clock, clock)) {
    next = decide(next, policy, content);
    next = runExpedition(next, policy, content, out);
  }
  if (sameSeason(next.clock, clock)) {
    next = endSeason(next, content);
  }
  return { state: next, summary: summarize(clock, next, out, content) };
}

export function autoRun(
  state: GameState,
  seasons: number,
  policy: AutoPolicy,
  content: Content,
): AutoRunResult {
  let next = state;
  const list: AutoSeasonSummary[] = [];
  for (let i = 0; i < seasons; i++) {
    const r = autoSeason(next, policy, content);
    next = r.state;
    list.push(r.summary);
  }
  return { state: next, seasons: list };
}
