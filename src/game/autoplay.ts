import type { Content } from "@content/schema";
import { finishBattle, isFinished, stepRound } from "@engine/battle/simulate";
import {
  advanceWeek,
  declareExpedition,
  foughtThisSeason,
  resolveExpeditionBattle,
  shortestPath,
  startExpeditionBattle,
  type ExpeditionTarget,
} from "./expedition";
import { currentLevel, powerGauge } from "./intel";
import type { Result } from "./result";
import { applyDecision, endSeason } from "./season";
import type { Clock, GameState } from "./types";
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
 */
export type AutoPolicy = "idle" | "scoutWeakest" | "dungeon";
export const AUTO_POLICIES: readonly AutoPolicy[] = ["idle", "scoutWeakest", "dungeon"];

/** scoutWeakest가 싸우기로 하는 최소 등급. */
const FIGHT_LEVEL = 2;

export interface AutoBattle {
  targetId: string;
  won: boolean;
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
  const candidates = content.kingdoms.map((k) => k.id).filter((id) => !foughtThisSeason(state, id));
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

function nearestDungeon(content: Content): string | undefined {
  let best: string | undefined;
  let bestWeeks = Infinity;
  for (const d of content.dungeons) {
    if (d.reward.tribute <= 0) continue;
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

/** 계절 첫머리의 결정. */
function decide(state: GameState, policy: AutoPolicy, content: Content): GameState {
  if (policy === "idle") return state;
  if (policy === "dungeon") {
    const id = nearestDungeon(content);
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
    const exp = next.expedition;
    if (exp.phase === "battle" && exp.result === undefined) {
      const fight =
        exp.targetKind === "dungeon" ||
        policy !== "scoutWeakest" ||
        currentLevel(next, exp.targetId) >= FIGHT_LEVEL;
      if (fight) {
        const session = startExpeditionBattle(next, content, { recordEvents: false });
        while (!isFinished(session)) stepRound(session);
        const result = finishBattle(session);
        const r = resolveExpeditionBattle(next, result, content);
        if (!r.ok) break;
        next = r.state;
        out.battles.push({ targetId: exp.targetId, won: result.winner === "a" });
        continue;
      }
      out.retreats.push(exp.targetId);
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
  let next = state;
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
