import type { Content } from "@content/schema";
import type { BattleResult } from "@engine/battle/types";
import { resolveDefense } from "./coalition";
import { resolveExpeditionBattle } from "./expedition";
import { heroesPending, invasionPending } from "./homeBattle";
import { resolveHeroes } from "./heroes";
import { prologuePending, resolvePrologue } from "./prologue";
import type { Result } from "./result";
import type { GameState, GeneralState, UnitState, ChronicleEvent } from "./types";
import { resolveVanguard, vanguardError } from "./vanguard";
import { resolveRebellion } from "./vassal";

/** 지금 치른 전투의 결과를 반영한다. 어느 전투인지는 상태가 정한다(탈환전, 반란, 연합군, 용사, 선발대, 원정). */
export function settleBattle(
  state: GameState,
  result: BattleResult,
  content: Content,
): Result<GameState> {
  if (prologuePending(state)) return resolvePrologue(state, result, content);
  if (state.rebellions.length > 0) return resolveRebellion(state, result, content);
  if (invasionPending(state)) return resolveDefense(state, result, content);
  if (heroesPending(state)) return resolveHeroes(state, result, content);
  if (vanguardError(state) === undefined) return resolveVanguard(state, result, content);
  return resolveExpeditionBattle(state, result, content);
}

/**
 * 이 결과를 반영하면 새로 생길 전통(T125). 결과 창은 반영하기 전에 뜨므로 같은 함수로 미리 해 보고,
 * 연대기에 새로 붙는 줄을 읽는다. 전통마다 한 줄에 부대가 모여 있다. 이름은 names에서 찾는다.
 */
export function traditionsToCome(
  state: GameState,
  result: BattleResult,
  content: Content,
): { event: ChronicleEvent; after: GameState }[] {
  const settled = settleBattle(state, result, content);
  if (!settled.ok) return [];
  const after = settled.state;
  const old = new Set(state.chronicle.events.map((e) => e.id));
  return after.chronicle.events
    .filter((e) => (e.kind === "tradition" || e.kind === "firstWin") && !old.has(e.id))
    .map((event) => ({ event, after }));
}

/**
 * 이 결과를 반영하면 잃을 우리 장군과 그 부대(T183). 탈환전과 선발대처럼 전사가 없는 전투에서는 비어 있다.
 */
export function generalsToLose(
  state: GameState,
  result: BattleResult,
  content: Content,
): { general: GeneralState; unit: UnitState }[] {
  if (!result.fallenGenerals.some((f) => f.diedRoll === true)) return [];
  const settled = settleBattle(state, result, content);
  if (!settled.ok) return [];
  const left = new Set(settled.state.player.generals.map((g) => g.id));
  const fallen = new Set(result.fallenGenerals.map((f) => f.generalId));
  return state.player.generals.flatMap((general) => {
    const unit = state.player.units.find((u) => u.generalId === general.id);
    return fallen.has(general.id) && !left.has(general.id) && unit !== undefined
      ? [{ general, unit }]
      : [];
  });
}
