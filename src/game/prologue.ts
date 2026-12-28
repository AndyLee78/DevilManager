import { chronicle, chronicleFirstWins } from "./chronicle";
import type { Content } from "@content/schema";
import { finishBattle, isFinished, startBattle, stepRound } from "@engine/battle/simulate";
import type {
  ArmyInput,
  BattleResult,
  BattleSession,
  CellId,
  StatBlock,
  StatId,
} from "@engine/battle/types";
import { createRng, type Rng } from "@engine/rng";
import { lordTrait } from "./birth";
import { applyAftermath, armyFrom } from "./expedition";
import { startMoraleBonus } from "./family";
import { currentRank, gainXp, withRankBonus } from "./levels";
import { personName } from "./names";
import { addNews } from "./news";
import { assignPortraits } from "./portraits";
import { fail, ok, type Result } from "./result";
import { nameBookOf, traitStats } from "./royals";
import type { FamilyMember, GameState, RoyalProfile, TraitId } from "./types";
import { armedUnits } from "./workshop";

/**
 * 본거지 탈환전과 첫 볼모(4단계 T49, 기획서 15.5절, 캠페인 도입 3절).
 * - 새 게임은 state.prologue를 갖고 시작한다. 탈환전은 원정 없이 배치에서 바로 싸운다.
 * - 상대는 성채 수비대(campaign.prologue.army, 던전과 같은 고정 편성). 지면 다시 도전한다.
 *   이기면 변방 던전 1곳과 같은 경험과 공물을 받는다. 영지·수입·위협도는 없다.
 * - 이기면 성주의 딸이 볼모로 가문에 든다: 성년(princessAge), 시작 친밀은 볼모 구간, 원한.
 *   혈통 특성은 군주 출신의 특성과 다른 셋 중 하나(+ 개인 변이), 능력은 약소국 구간, 오라 하나.
 *   출신 왕국이 없어 kingdomId는 KEEP_ID(「성채」)다. 볼모 효과(불만·위협도·반란·정보 등급)는 없다.
 */

/** 탈환 공주의 출신(데이터 명세 10장). 왕국 id와 겹치지 않는다. */
export const KEEP_ID = "keep";

/** 출전 부대 수(구조 상수, 기획서 6장). */
const SORTIE = 11;
const STATS: readonly StatId[] = ["hp", "def", "thr", "atk", "crit", "mind", "spd", "sup"];

type Cells = Partial<Record<CellId, string>>;

function pick<T>(rng: Rng, items: readonly T[]): T {
  const item = items[rng.int(0, items.length - 1)];
  if (item === undefined) throw new Error("pick from empty list");
  return item;
}

export function prologuePending(state: GameState): boolean {
  return state.prologue !== undefined;
}

/** 탈환전에 세울 부대 수: 11, 부대가 모자라면 가진 만큼. */
export function prologueFieldSize(state: GameState): number {
  return Math.min(SORTIE, state.player.units.length);
}

function keepUnitId(cell: string): string {
  return `${KEEP_ID}:${cell}`;
}

/** 성채 수비대(진영 b). */
export function keepArmy(content: Content): ArmyInput {
  const army = content.campaign.prologue.army;
  return {
    units: army.units.map((u) => ({
      id: keepUnitId(u.cell),
      troop: u.troop,
      cell: u.cell as CellId,
      ability: u.ability,
      cohesion: u.cohesion,
    })),
    bossUnitId: keepUnitId(army.bossCell),
  };
}

/** 탈환전 배치를 정한다(플레이어 편성이 된다). */
export function setPrologueFormation(
  state: GameState,
  cells: Cells,
  reserves: readonly string[],
  content: Content,
): Result<GameState> {
  if (!prologuePending(state)) return fail("noPrologue");
  const fielded = Object.values(cells).filter((id): id is string => id !== undefined);
  if (fielded.length !== prologueFieldSize(state)) return fail("sortieCount");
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

/** 지금 편성으로 탈환전을 연다. 진 횟수마다 다른 무작위를 쓴다. */
export function startPrologueBattle(
  state: GameState,
  content: Content,
  opts: { recordEvents?: boolean } = {},
): BattleSession {
  if (state.prologue === undefined) throw new Error("no prologue waiting");
  const f = state.player.formation;
  const a = withRankBonus(
    armyFrom(armedUnits(state, content), state.player.generals, f, undefined, f.reserves, content),
    startMoraleBonus(state, currentRank(state, content).moraleBonus, content),
  );
  const rng = createRng(state.rngState).fork(`prologue:${state.prologue.attempts}`);
  const b = keepArmy(content);
  return startBattle(
    opts.recordEvents === false ? { a, b, recordEvents: false } : { a, b },
    content,
    rng,
  );
}

/**
 * 탈환 공주의 신상. 혈통 특성은 군주 출신의 특성과 다른 셋 중 하나. 개인 변이(variantChance)는
 * 그 둘과 다른 특성 하나(출신과 같은 특성의 길은 구애로 연다, 15.5절). 이름은 그 특성 혈족의 문화.
 */
export function keepProfile(state: GameState, content: Content, rng: Rng): RoyalProfile {
  const r = content.campaign.royals;
  const all = content.campaign.lineages.map((l) => l.trait);
  const lord = lordTrait(state, content);
  const own = pick(
    rng,
    all.filter((t) => t !== lord),
  );
  const traits: TraitId[] = [own];
  if (rng.chance(r.variantChance)) {
    traits.push(
      pick(
        rng,
        all.filter((t) => t !== lord && t !== own),
      ),
    );
  }
  const culture = content.campaign.lineages.find((l) => l.trait === own)!.culture;
  const name = personName(content, nameBookOf(state), rng, culture, "f");
  const aura = pick(rng, r.auras);
  const [lo, hi] = r.mainAbility.minor;
  const ability = rng.int(lo, hi);
  const off = content.balance.unit.offStatMult;
  const mains = new Set(traitStats(own, content));
  const stats = Object.fromEntries(
    STATS.map((s) => [s, mains.has(s) ? ability : ability * off]),
  ) as StatBlock;
  return { name, traits, aura, stats, lead: ability * off, neg: ability * off };
}

/** 탈환 공주. 볼모의 결과(시작 친밀, 원한)만 따른다. */
export function keepPrincess(state: GameState, content: Content, rng: Rng): FamilyMember {
  const [lo, hi] = content.campaign.prologue.princessAge;
  const h = content.campaign.hostage;
  return {
    id: `${KEEP_ID}-r1`,
    kingdomId: KEEP_ID,
    age: rng.int(lo, hi),
    profile: keepProfile(state, content, rng),
    affinity: rng.int(h.affinity[0], h.affinity[1]),
    joinedBy: "hostage",
    grudge: true,
    joinedAt: { ...state.clock },
  };
}

/**
 * 탈환전 결과를 반영한다. 연대는 던전 전투와 같다(7.2절).
 * - 지면: 진 횟수 +1. 다시 도전한다.
 * - 이기면: 변방 던전 경험과 공물, 탈환 공주가 가문에 든다. prologue를 지운다. 소식 한 줄.
 */
export function resolvePrologue(
  state: GameState,
  result: BattleResult,
  content: Content,
): Result<GameState> {
  if (state.prologue === undefined) return fail("noPrologue");
  const next = structuredClone(state);
  const won = result.winner === "a";
  const f = next.player.formation;
  const sortie = new Set(Object.values(f.cells).filter((id): id is string => id !== undefined));
  applyAftermath(
    next.player.units,
    sortie,
    new Set(f.reserves),
    won,
    result.reason === "rout",
    content,
  );
  if (!won) {
    next.prologue = { attempts: state.prologue.attempts + 1 };
    return ok(next);
  }
  const reward = content.campaign.prologue.reward.tribute;
  next.tribute += reward;
  next.log.push({ when: { ...next.clock }, kind: "reward.dungeon", amount: reward });
  gainXp(next, content.campaign.xp.frontierDungeon);
  const princess = keepPrincess(next, content, createRng(next.rngState).fork("prologue:princess"));
  chronicle(next, "reclaimed");
  chronicleFirstWins(next, sortie);
  next.family.push(princess);
  assignPortraits(next, content);
  delete next.prologue;
  const c = next.clock;
  addNews(
    next,
    [
      {
        id: `news-${c.year}-${c.season}-keepHostage-${princess.id}`,
        when: { ...c },
        kind: "person",
        textKey: "news.person.keepHostage",
        params: { name: princess.profile.name },
        confirmed: true,
        wrong: false,
      },
    ],
    c,
  );
  return ok(next);
}

/** 개발 도구와 측정용: 지금 편성으로 이길 때까지(최대 tries번) 싸운다. 이기지 못하면 그대로. */
export function autoPrologue(state: GameState, content: Content, tries: number): GameState {
  let next = state;
  for (let i = 0; i < tries && prologuePending(next); i += 1) {
    const session = startPrologueBattle(next, content, { recordEvents: false });
    const r = resolvePrologue(next, runToEnd(session), content);
    if (!r.ok) break;
    next = r.state;
  }
  return next;
}

/**
 * 개발 도구 세월 넘기기 앞(5단계 판정에서 찾음): 탈환전이 남았으면 autoPrologue로 치르고,
 * tries번 안에 이기지 못하면 탈환 없이 시작한다(world-lab의 공주 없는 판과 같다).
 * 탈환전 표시가 남으면 화면이 탭을 「개발」만 보이기 때문이다. 자동 진행 자체는 탈환전을 다루지 않는다.
 */
export function settlePrologue(state: GameState, content: Content, tries: number): GameState {
  if (!prologuePending(state)) return state;
  const next = autoPrologue(state, content, tries);
  if (!prologuePending(next)) return next;
  const skipped = structuredClone(next);
  delete skipped.prologue;
  return skipped;
}

/** 엔진 세션을 끝까지 돌린다. */
function runToEnd(session: BattleSession): BattleResult {
  while (!isFinished(session)) stepRound(session);
  return finishBattle(session);
}
