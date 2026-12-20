import type { Content } from "@content/schema";
import { finishBattle, isFinished, stepRound } from "@engine/battle/simulate";
import type { BattleResult, BattleSession } from "@engine/battle/types";
import { assignGeneral } from "@game/barracks";
import {
  advanceWeek,
  battleExpedition,
  declareExpedition,
  resolveExpeditionBattle,
  setExpeditionFormation,
  startExpeditionBattle,
} from "@game/expedition";
import { assignFormation } from "@game/formation";
import { activeGenerals } from "@game/generals";
import { currentLevel } from "@game/intel";
import { bestAgainstSnapshot, counterTactic, tacticFormation } from "@game/intelPolicy";
import type { Result } from "@game/result";
import { applyDecision } from "@game/season";
import type { GameState, TacticId } from "@game/types";
import { unitAbility } from "@game/units";
import { startVanguardBattle } from "@game/vanguard";

/** 첫해를 사람처럼 진행하는 측정 도구들(opening-lab, gap-lab)이 함께 쓰는 손. 게임 규칙이 아니다. */

/** 자동 진행의 기본 전술(autoplay.ts)과 같다. */
const DEFAULT_TACTIC = "bulwark";

/** best: 확인 정찰 사진에 맞추고, 사진이 없으면 자주 쓰는 전술에 맞선다. */
export type Plan = "fixed" | "counter" | "photo" | "best";

export function must<T>(r: Result<T>): T {
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

export function run(session: BattleSession): BattleResult {
  while (!isFinished(session)) stepRound(session);
  return finishBattle(session);
}

export function toBattle(state: GameState, content: Content): GameState {
  let next = state;
  for (let i = 0; i < 30 && battleExpedition(next) === undefined; i += 1) {
    next = must(advanceWeek(next, "continue", content));
  }
  return next;
}

/** 본거지 편성 그대로 던전을 친다. 이기고 지고와 관계없이 돌아올 때까지. */
export function dungeon(state: GameState, id: string, content: Content) {
  const f = state.player.formation;
  const cells = Object.values(f.cells) as string[];
  let next = must(declareExpedition(state, { kind: "dungeon", id }, cells, f.reserves, content));
  next = toBattle(next, content);
  const result = run(startExpeditionBattle(next, content, { recordEvents: false }));
  next = must(resolveExpeditionBattle(next, result, content));
  for (let i = 0; i < 30 && next.expeditions.some((e) => e.phase !== "done"); i += 1) {
    next = must(advanceWeek(next, "continue", content));
  }
  return { state: next, result };
}

/** 놀고 있는 장군을 출전 부대 중 능력이 높은 부대에 배속한다. */
export function assignGenerals(state: GameState, content: Content): GameState {
  let next = state;
  const fielded = new Set(Object.values(state.player.formation.cells));
  const free = state.player.units
    .filter((u) => fielded.has(u.id) && u.generalId === undefined)
    .sort((a, b) => unitAbility(b, content) - unitAbility(a, content) || a.id.localeCompare(b.id));
  for (const g of activeGenerals(state.player.generals)) {
    if (state.player.units.some((u) => u.generalId === g.id)) continue;
    const u = free.shift();
    if (u === undefined) break;
    const r = assignGeneral(next, u.id, g.id, content);
    if (r.ok) next = r.state;
  }
  return next;
}

/** 왕국에 원정해 그 방식대로 배치를 마친, 전투 직전의 상태. */
export function marchKingdom(
  state: GameState,
  id: string,
  plan: Plan,
  content: Content,
): GameState {
  let s = state;
  const f = s.player.formation;
  const cells = Object.values(f.cells) as string[];
  if (plan === "counter" && currentLevel(s, id) < 2) {
    s = must(applyDecision(s, { kind: "scout", kingdomId: id, mode: "scout" }, content));
  }
  s = must(declareExpedition(s, { kind: "kingdom", id }, cells, f.reserves, content));
  s = toBattle(s, content);
  let tactic = tacticFormation(s, DEFAULT_TACTIC, content);
  if (plan === "counter" || plan === "best") {
    const t = counterTactic(s, id);
    if (t !== undefined) tactic = tacticFormation(s, t, content);
  }
  if (plan === "photo" || plan === "best") {
    const c = advanceWeek(s, "confirmScout", content);
    if (c.ok) s = c.state;
    const r = s.intel[id];
    if (r !== undefined && r.takenLevel >= 3 && r.snapshot.level === 3) {
      tactic = bestAgainstSnapshot(s, r.snapshot, content).formation;
    }
  }
  return must(setExpeditionFormation(s, tactic.cells, tactic.reserves, content));
}

/** 지금 군대로 이웃 왕국을 친다고 가정한다. 사본에서 등급만 흉마귀로 둔다. 실제 판은 그대로다. */
export function tryKingdom(state: GameState, id: string, plan: Plan, content: Content): boolean {
  const s = structuredClone(state);
  if (s.lord.rank === "ember") s.lord.rank = "fiend";
  s.decisionsLeft = 3;
  const ready = marchKingdom(s, id, plan, content);
  return run(startExpeditionBattle(ready, content, { recordEvents: false })).winner === "a";
}

/** 그 전술(home은 본거지 편성 그대로)로 선발대전을 연다. */
export function vanguardWith(state: GameState, tactic: TacticId | "home", content: Content) {
  const s = structuredClone(state);
  if (tactic !== "home") s.player.formation = assignFormation(s.player.units, tactic, content);
  return startVanguardBattle(s, content, { recordEvents: false });
}
