import type { Content } from "@content/schema";
import { startBattle } from "@engine/battle/simulate";
import type {
  ArmyInput,
  BattleResult,
  BattleSession,
  CellId,
  SiegeOptions,
} from "@engine/battle/types";
import { createRng } from "@engine/rng";
import { defaultDefense, defendersAt, defenseError } from "./defense";
import { applyAftermath, armyFrom } from "./expedition";
import { drillLimit } from "./facilities";
import { familyAuras, startMoraleBonus } from "./family";
import { finaleOut } from "./finale";
import { mirrorFormation } from "./formation";
import { heroMember } from "./heroParty";
import { applyGeneralDeaths, loyaltyFromWin } from "./generals";
import { heroesPending } from "./homeBattle";
import { currentRank, gainXp, withRankBonus } from "./levels";
import { addNews } from "./news";
import { KEEP_ID } from "./prologue";
import { sealPowers, settlePowers, withPowers, type BattleOpts } from "./powers";
import { takeRelic, withRelics } from "./relics";
import { fail, ok, type Result } from "./result";
import { staffMember } from "./staffCore";
import { easeThreat } from "./threat";
import type { FormationState, GameState, HeroRaidState, UnitState } from "./types";
import { chronicle, chronicleBattle, chronicleFirstWins, syncChronicle } from "./chronicle";
import { earnTraditions, withTraditions } from "./traditions";
import { armedUnits } from "./workshop";

/**
 * 용사 원정(T117, 기획서 21.2절, Q-055·Q-056).
 *
 * 봄에 판정하고 여름이 끝나면 본거지로 곧장 온다. 소식은 여름 첫머리에 오고, 첩보관이 있으면 봄에 온다.
 * 져도 게임 오버가 아니다. 용사에 대해 세이브에 남는 것은 쓰러진 사람의 id뿐이다(fallenHeroes). 능력은 데이터의
 * 고정 값이라 자라지 않고, 플레이어와의 지난 일을 기억하는 칸도 두지 않는다(기획서 21.2절의 특허 주의).
 * 무작위는 게임 rng에서 갈라 쓰고 게임 rng는 그대로 둔다.
 */

/** 소식이 첩보관 없이도 들리는 계절과 쳐들어오는 계절의 첫머리(구조 상수). */
const SUMMER = 1;
const AUTUMN = 2;

type HeroParty = Content["campaign"]["heroRaid"]["parties"][number];

// ── 판정과 소식 ──────────────────────────────────────────────

function living(state: GameState, party: HeroParty): string[] {
  const fallen = new Set(state.fallenHeroes ?? []);
  return party.members.map((m) => m.id).filter((id) => !fallen.has(id));
}

/** 올 수 있는 파티: 살아남은 용사가 파티의 가장 적은 인원은 되어야 한다. TODO(Q-063): 다 쓰러지면 더 오지 않는다. */
function readyParties(state: GameState, content: Content): HeroParty[] {
  const { parties, size } = content.campaign.heroRaid;
  return parties.filter((p) => living(state, p).length >= size[0]);
}

/**
 * 봄에 용사 원정이 떠날 확률. 올 수 없는 해면 0. 연합군이 있는 해에는 오지 않는다(연합을 먼저 판정한다).
 * 최종전 원정이 나가 있는 해에도 연합군처럼 오지 않는다.
 */
export function heroChance(state: GameState, content: Content, threat = state.lord.threat): number {
  const t = content.campaign.threat.hero;
  if (state.ending !== undefined || state.coalition !== undefined) return 0;
  if (state.heroRaid !== undefined || threat < t.at || finaleOut(state, content)) return 0;
  if (readyParties(state, content).length === 0) return 0;
  return Math.min(1, Math.max(0, (threat - t.base) * t.mult));
}

function tell(state: GameState, key: string): void {
  const c = state.clock;
  addNews(
    state,
    [
      {
        id: `news-${c.year}-${c.season}-${c.week}-heroes-${key}`,
        when: { ...c },
        kind: "war",
        textKey: `news.war.heroes.${key}`,
        params: {},
        confirmed: true,
        wrong: false,
      },
    ],
    c,
  );
}

/** 해마다 봄, 연합군 판정 다음. state를 직접 바꾼다. */
export function springHeroes(state: GameState, content: Content): void {
  const chance = heroChance(state, content);
  if (chance <= 0) return;
  const rng = createRng(state.rngState).fork(`heroes:${state.clock.year}`);
  if (!rng.chance(chance)) return;
  const { size, layouts } = content.campaign.heroRaid;
  const parties = readyParties(state, content);
  const party = parties[rng.int(0, parties.length - 1)]!;
  const come = living(state, party);
  const n = rng.int(size[0], Math.min(size[1], come.length));
  while (come.length > n) come.splice(rng.int(0, come.length - 1), 1);
  const layout = layouts[rng.int(0, layouts.length - 1)]!;
  const cells: Partial<Record<CellId, string>> = {};
  for (const m of party.members) {
    if (come.includes(m.id)) cells[layout[m.job] as CellId] = m.id;
  }
  const formation = { cells, reserves: [] };
  const knows = staffMember(state, "spy") !== undefined;
  state.heroRaid = {
    party: party.id,
    phase: knows ? "declared" : "hidden",
    cells: rng.chance(0.5) ? mirrorFormation(formation).cells : cells,
  };
  if (knows) tell(state, "declared");
}

/** 새 계절의 첫머리. 여름이면 소식이 들리고, 가을이면 도착한다. 막을 부대가 없으면 싸우지 않고 진다. */
export function turnHeroes(state: GameState, content: Content): void {
  const raid = state.heroRaid;
  if (raid === undefined) return;
  if (raid.phase === "hidden" && state.clock.season === SUMMER) {
    raid.phase = "declared";
    tell(state, "declared");
  }
  if (raid.phase === "invading" || state.clock.season !== AUTUMN) return;
  raid.phase = "invading";
  tell(state, "arrived");
  if (defendersAt(state).length > 0) return;
  delete state.heroRaid;
  loseFacility(state, content);
  sealPowers(state, content);
  chronicle(state, "heroesLost", { place: KEEP_ID });
}

// ── 전투 ────────────────────────────────────────────────────

/** 용사의 전투 입력. 부대가 아니라 한 사람씩이다(데이터 명세 9.2.1). */
export function heroArmy(raid: HeroRaidState, content: Content): ArmyInput {
  const h = content.campaign.heroRaid;
  return {
    units: (Object.entries(raid.cells) as [CellId, string][]).map(([cell, id]) => {
      const m = heroMember(id, content)!;
      return {
        id,
        troop: h.jobs[m.job],
        cell,
        ability: m.ability,
        cohesion: h.cohesion,
        duelDamageMult: h.duelDamage,
        hpMult: h.hpMult,
      };
    }),
    routAtOrBelow: h.routAtOrBelow,
  };
}

/** 본거지의 공성 입력(기획서 13.4.1). TODO(Q-062): 성문은 성벽을 쌓을수록 두꺼워진다. */
export function homeSiege(wall: number, content: Content): SiegeOptions {
  const { gate } = content.campaign.heroRaid;
  const { defenderThrMult, gateDamageRatio } = content.campaign.siege;
  return { gateHp: gate.base + wall * gate.perWall, wall, defenderThrMult, gateDamageRatio };
}

/** 본거지를 지키는 배치: 고른 것이 있으면 그것, 없으면 기본 배치. */
export function homeDefense(state: GameState, content: Content): FormationState {
  return state.heroRaid?.formation ?? defaultDefense(state, defendersAt(state), content);
}

/** 본거지를 지키는 배치를 정한다. 본거지 편성은 바꾸지 않는다. */
export function setHomeDefense(
  state: GameState,
  cells: Partial<Record<CellId, string>>,
  reserves: readonly string[],
  content: Content,
): Result<GameState> {
  if (!heroesPending(state)) return fail("noHeroes");
  const error = defenseError(cells, reserves, defendersAt(state), content);
  if (error !== undefined) return fail(error);
  const next = structuredClone(state);
  next.heroRaid!.formation = { cells: { ...cells }, reserves: [...reserves] };
  return ok(next);
}

/** 용사와의 방어전을 연다. 플레이어가 수비 측(a)이고 성벽은 본거지의 것이다. */
export function startHeroBattle(
  state: GameState,
  content: Content,
  opts: BattleOpts = {},
): BattleSession {
  const raid = state.heroRaid;
  if (raid === undefined || !heroesPending(state)) throw new Error("no heroes waiting");
  const f = homeDefense(state, content);
  const a = withPowers(
    withRelics(
      withTraditions(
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
        { heroes: true },
        content,
      ),
      state,
      content,
    ),
    state,
    content,
    opts,
  );
  const input = {
    a,
    b: heroArmy(raid, content),
    siege: homeSiege(state.player.facilities.wall, content),
  };
  return startBattle(
    opts.recordEvents === false ? { ...input, recordEvents: false } : input,
    content,
    createRng(state.rngState).fork(`heroBattle:${state.clock.year}`),
  );
}

/**
 * 결과. 우리 부대의 뒤처리는 연합군 방어전과 같다(연대, 장군 사망. 각성은 없다).
 * 전투에서 빠진 용사는 이기든 지든 다시 오지 않는다. 원정은 어느 쪽이든 끝난다.
 */
export function resolveHeroes(
  state: GameState,
  result: BattleResult,
  content: Content,
): Result<GameState> {
  if (!heroesPending(state)) return fail("noHeroes");
  const f = homeDefense(state, content);
  const next = structuredClone(state);
  const won = result.winner === "a";
  const sortie = new Set(Object.values(f.cells).filter((id): id is string => id !== undefined));
  applyAftermath(
    next.player.units,
    sortie,
    new Set(f.reserves),
    won,
    result.reason === "rout",
    content,
    familyAuras(state, content).command,
  );
  chronicleBattle(next, state, won ? "heroesWon" : "heroesLost", KEEP_ID, sortie);
  applyGeneralDeaths(next, result.fallenGenerals, undefined, content, "a");
  if (result.outUnits.b.length > 0) {
    next.fallenHeroes = [...(next.fallenHeroes ?? []), ...result.outUnits.b];
  }
  delete next.heroRaid;
  if (won) {
    const h = content.campaign.heroRaid;
    loyaltyFromWin(next, sortie, content);
    chronicleFirstWins(next, sortie, KEEP_ID);
    easeThreat(next, h.easeThreat, content);
    next.tribute += h.reward.tribute;
    next.log.push({ when: { ...next.clock }, kind: "reward.heroes", amount: h.reward.tribute });
    gainXp(next, content.campaign.xp.heroRepel);
    tell(next, "won");
    takeRelic(next, state.heroRaid!.party);
  } else {
    loseFacility(next, content);
    sealPowers(next, content);
  }
  settlePowers(next, result, { side: "a" }, content);
  earnTraditions(next, result, { side: "a", place: KEEP_ID, heroes: true }, content);
  syncChronicle(next);
  return ok(next);
}

/**
 * 진 값: 성벽, 훈련 시설, 병영 가운데 하나가 한 단계 무너진다. 새 게임의 시작 값보다 낮아지지 않고, 모두 시작
 * 값이면 무너질 것이 없다. 정원이 줄어도 부대는 그대로다. state를 직접 바꾼다.
 */
function loseFacility(state: GameState, content: Content): void {
  const now = state.player.facilities;
  const start = content.campaign.start.facilities;
  const kinds = (["wall", "training", "barracks"] as const).filter((k) => now[k] > start[k]);
  if (kinds.length === 0) {
    tell(state, "lost.none");
    return;
  }
  const rng = createRng(state.rngState).fork(`heroRuin:${state.clock.year}`);
  const kind = kinds[rng.int(0, kinds.length - 1)]!;
  now[kind] -= kind === "wall" ? content.campaign.facilities.wallStep : 1;
  if (kind === "training") trimDrills(state, content);
  tell(state, `lost.${kind}`);
}

/** 훈련 시설이 줄어 방침 수가 넘치면 명부의 뒤쪽 부대부터 방침을 거둔다. */
function trimDrills(state: GameState, content: Content): void {
  const drilled = state.player.units.filter((u: UnitState) => u.drill !== null);
  for (const u of drilled.slice(drillLimit(state, content))) u.drill = null;
}
