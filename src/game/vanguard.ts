import type { Content } from "@content/schema";
import { startBattle } from "@engine/battle/simulate";
import type { ArmyInput, BattleResult, BattleSession, CellId } from "@engine/battle/types";
import { createRng } from "@engine/rng";
import { chronicleFirstWins } from "./chronicle";
import { applyAftermath, armyFrom } from "./expedition";
import { openExpeditions } from "./expeditionRoster";
import { startMoraleBonus } from "./family";
import { currentRank, gainXp, withRankBonus } from "./levels";
import { addNews } from "./news";
import { prologuePending } from "./prologue";
import { fail, ok, type Result } from "./result";
import type { Clock, GameState, NewsItem } from "./types";
import { withRelics } from "./relics";
import { armedUnits } from "./workshop";

/**
 * 이웃 왕국의 선발대(T75, Q-042, 기획서 15.6절). 첫 30분에 한 번 있는 이야기 야전이다.
 * - 첫해 여름 첫머리에 나타나고 그 계절이 끝나면 물러간다. 싸우지 않아도 된다.
 * - 본거지 편성 그대로 원정 없이 싸운다. 큰 결정을 쓰지 않는다.
 * - 상대는 왕국의 실제 군대가 아니라 고정 편성(campaign.vanguard.army)이다. 그 왕국이 자주 쓰는
 *   전술의 칸에 선다. 왕국의 군대, 전쟁 기록, 위협도는 바뀌지 않는다.
 * - 이기면 변방 던전과 같은 경험과 공물. 지면 아무것도 잃지 않고 그 계절 안에 다시 싸울 수 있다.
 */

/** 나타나는 계절: 첫해 여름(구조 상수). */
const OPEN_SEASON = 1;
/** 출전 부대 수(구조 상수, 기획서 6장). */
const SORTIE = 11;

/** 선발대가 변경에 와 있는가. */
export function vanguardPending(state: GameState): boolean {
  return state.vanguard !== undefined;
}

/** 지금 선발대와 싸울 수 없는 까닭. 싸울 수 있으면 undefined. */
export function vanguardError(state: GameState): string | undefined {
  if (!vanguardPending(state) || prologuePending(state)) return "noVanguard";
  if (state.rebellions.length > 0) return "rebellionPending";
  if (openExpeditions(state).length > 0) return "expeditionBusy";
  if (state.player.units.length < SORTIE) return "sortieCount";
  return undefined;
}

/** 선발대(진영 b). */
export function vanguardArmy(content: Content): ArmyInput {
  const v = content.campaign.vanguard;
  return {
    units: v.army.units.map((u) => ({
      id: `vanguard:${u.cell}`,
      troop: u.troop,
      cell: u.cell as CellId,
      ability: u.ability,
      cohesion: u.cohesion,
    })),
  };
}

/** 선발대전 배치를 정한다(플레이어 편성이 된다). */
export function setVanguardFormation(
  state: GameState,
  cells: Partial<Record<CellId, string>>,
  reserves: readonly string[],
  content: Content,
): Result<GameState> {
  const blocked = vanguardError(state);
  if (blocked !== undefined) return fail(blocked);
  const fielded = Object.values(cells).filter((id): id is string => id !== undefined);
  if (fielded.length !== SORTIE) return fail("sortieCount");
  if (reserves.length > content.balance.substitution.maxReserves) return fail("reserveCount");
  const all = [...fielded, ...reserves];
  if (new Set(all).size !== all.length) return fail("duplicateUnit");
  const owned = new Set(state.player.units.map((u) => u.id));
  if (!all.every((id) => owned.has(id))) return fail("unknownUnit");
  for (const cell of Object.keys(cells)) {
    if (!/^[FMB][1-7]$/.test(cell)) return fail("badCell");
  }
  const next = structuredClone(state);
  next.player.formation = { cells: { ...cells }, reserves: [...reserves] };
  return ok(next);
}

/** 지금 편성으로 선발대전을 연다. 진 횟수마다 다른 무작위를 쓴다. */
export function startVanguardBattle(
  state: GameState,
  content: Content,
  opts: { recordEvents?: boolean } = {},
): BattleSession {
  if (state.vanguard === undefined) throw new Error("no vanguard waiting");
  const f = state.player.formation;
  const a = withRelics(
    withRankBonus(
      armyFrom(
        armedUnits(state, content),
        state.player.generals,
        f,
        undefined,
        f.reserves,
        content,
      ),
      startMoraleBonus(state, currentRank(state, content).moraleBonus, content),
    ),
    state,
    content,
  );
  const c = state.clock;
  const rng = createRng(state.rngState).fork(`vanguard:${c.year}:${state.vanguard.attempts}`);
  const b = vanguardArmy(content);
  return startBattle(
    opts.recordEvents === false ? { a, b, recordEvents: false } : { a, b },
    content,
    rng,
  );
}

function story(key: "arrive" | "won" | "leave", clock: Clock, content: Content): NewsItem {
  return {
    id: `news-${clock.year}-${clock.season}-vanguard-${key}`,
    when: { ...clock },
    kind: "war",
    textKey: `news.war.vanguard.${key}`,
    params: { kingdom: content.campaign.vanguard.kingdom },
    confirmed: true,
    wrong: false,
  };
}

/** 결과를 반영한다. 지면 진 횟수만 는다(부대의 연대도 그대로다). */
export function resolveVanguard(
  state: GameState,
  result: BattleResult,
  content: Content,
): Result<GameState> {
  if (state.vanguard === undefined) return fail("noVanguard");
  const next = structuredClone(state);
  if (result.winner !== "a") {
    next.vanguard = { attempts: state.vanguard.attempts + 1 };
    return ok(next);
  }
  const f = next.player.formation;
  const sortie = new Set(Object.values(f.cells).filter((id): id is string => id !== undefined));
  applyAftermath(next.player.units, sortie, new Set(f.reserves), true, false, content);
  const reward = content.campaign.vanguard.reward.tribute;
  next.tribute += reward;
  next.log.push({ when: { ...next.clock }, kind: "reward.vanguard", amount: reward });
  gainXp(next, content.campaign.xp.frontierDungeon);
  chronicleFirstWins(next, sortie);
  delete next.vanguard;
  addNews(next, [story("won", next.clock, content)], next.clock);
  return ok(next);
}

/**
 * 새 계절 첫머리(endSeason, 시계를 넘긴 뒤). state를 직접 바꾼다. 난수를 쓰지 않는다.
 * 지난 계절의 선발대는 물러가고, 첫해 여름이면 새로 나타난다(탈환전을 이긴 잔불에게만).
 */
export function turnVanguard(state: GameState, content: Content): void {
  const c = state.clock;
  if (state.vanguard !== undefined) {
    delete state.vanguard;
    addNews(state, [story("leave", c, content)], c);
  }
  if (c.year !== content.campaign.start.year || c.season !== OPEN_SEASON) return;
  if (prologuePending(state) || state.lord.rank !== "ember") return;
  state.vanguard = { attempts: 0 };
  addNews(state, [story("arrive", c, content)], c);
}
