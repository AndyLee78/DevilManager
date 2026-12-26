import type { Content } from "@content/schema";
import { startBattle } from "@engine/battle/simulate";
import type { ArmyInput, BattleResult, BattleSession, CellId } from "@engine/battle/types";
import { createRng, type Rng } from "@engine/rng";
import { chronicle, chronicleBattle, chronicleFirstWins, syncChronicle } from "./chronicle";
import {
  applyAftermath,
  armyFrom,
  classifyTactic,
  marchedWeeks,
  shortestPath,
  siegeOptions,
  startReturn,
} from "./expedition";
import { awayOnExpedition, openExpeditions } from "./expeditionRoster";
import { familyAuras, startMoraleBonus } from "./family";
import { finaleOut, independentKingdoms } from "./finale";
import { assignFormation, pickTactic, unitAptitude } from "./formation";
import { applyGeneralDeaths, loyaltyFromWin } from "./generals";
import { invasionPending } from "./homeBattle";
import { currentLevel, openReport, unitPower } from "./intel";
import { kingdomContext, tacticWeights } from "./kingdomAi";
import { currentRank, withRankBonus } from "./levels";
import { addNews } from "./news";
import { fail, ok, type Result } from "./result";
import { holdings, isTerritory } from "./territory";
import type { CoalitionState, FormationState, GameState, IntelLevel, UnitState } from "./types";
import { garrisonOf, independence } from "./vassal";

/**
 * 연합군(T114, 기획서 21.1절, Q-053·Q-054).
 *
 * 봄에 판정해 선전포고하고, 가을이 끝나면 쳐들어와 겨울 첫머리에 방어전을 치른다. 노리는 것은 영지 하나이고
 * 본거지에는 오지 않는다. 군대는 가맹국의 진짜 부대라서 연대와 장군 사망이 그 나라에 남는다.
 * 무작위는 게임 rng에서 갈라 쓰고 게임 rng는 그대로 둔다. 연합이 없는 판의 흐름은 바뀌지 않는다.
 */

/** 출전 부대 수(구조 상수, 기획서 6장). */
const SORTIE = 11;
/** 독립국이 이만큼은 있어야 연합이다(구조 상수). */
const MIN_MEMBERS = 2;

// ── 결성과 해체 ──────────────────────────────────────────────

/** 그 나라의 땅(빼앗은 땅 포함)이 이 영지와 길 하나로 이어져 있는가. */
function touches(state: GameState, member: string, land: string, content: Content): boolean {
  const own = new Set(holdings(state, member));
  return content.map.edges.some(
    (e) => (e.a === land && own.has(e.b)) || (e.b === land && own.has(e.a)),
  );
}

/** 영지에 가까운 나라부터: 길로 바로 이어진 나라, 가는 주 수, id 순. */
function nearestFirst(
  state: GameState,
  ids: readonly string[],
  land: string,
  content: Content,
): string[] {
  const key = new Map(
    ids.map((id) => [
      id,
      {
        far: touches(state, id, land, content) ? 0 : 1,
        weeks: shortestPath(id, content, land)?.weeks ?? Infinity,
      },
    ]),
  );
  return [...ids].sort((a, b) => {
    const x = key.get(a)!;
    const y = key.get(b)!;
    return x.far - y.far || x.weeks - y.weeks || a.localeCompare(b);
  });
}

/** 이 나라들과 길로 이어진 내 영지, id 순. */
function reachableLands(state: GameState, ids: readonly string[], content: Content): string[] {
  return Object.keys(state.territories)
    .filter((land) => ids.some((id) => touches(state, id, land, content)))
    .sort();
}

function pick<T>(rng: Rng, items: readonly T[]): T {
  return items[rng.int(0, items.length - 1)]!;
}

/** 올봄 연합이 생길 확률. 생길 수 없는 해면 0. */
export function coalitionChance(state: GameState, content: Content): number {
  const t = content.campaign.threat.coalition;
  if (state.ending !== undefined || state.coalition !== undefined) return 0;
  if (state.lord.threat < t.at || finaleOut(state, content)) return 0;
  const free = independentKingdoms(state, content);
  if (free.length < MIN_MEMBERS || reachableLands(state, free, content).length === 0) return 0;
  return Math.min(1, Math.max(0, (state.lord.threat - t.base) * t.mult));
}

/** 선전포고. 전술은 앞장선 나라의 문화 성향에서 뽑는다(TODO(Q-057)). */
function declareWar(
  state: GameState,
  members: readonly string[],
  target: string,
  beaten: boolean,
  content: Content,
  rng: Rng,
): void {
  const order = nearestFirst(state, members, target, content);
  const lead = state.kingdoms[order[0]!]!;
  const weights = tacticWeights(lead, kingdomContext(state, lead.id, content), content);
  state.coalition = {
    members: order,
    target,
    phase: "declared",
    declaredAt: { ...state.clock },
    tactic: pickTactic(weights, rng),
    ...(beaten ? { beaten: true as const } : {}),
  };
  tell(state, "declared", { kingdom: target, other: lead.id, n: order.length });
}

function tell(state: GameState, key: string, params: Record<string, string | number>): void {
  const c = state.clock;
  addNews(
    state,
    [
      {
        id: `news-${c.year}-${c.season}-${c.week}-coalition-${key}`,
        when: { ...c },
        kind: "war",
        textKey: `news.war.coalition.${key}`,
        params,
        confirmed: true,
        wrong: false,
      },
    ],
    c,
  );
}

/** 연합이 깨진다. 남은 가맹국의 정보 등급이 1까지 열린다. state를 직접 바꾼다. */
function breakUp(state: GameState, content: Content): void {
  const c = state.coalition;
  if (c === undefined) return;
  delete state.coalition;
  const level = content.campaign.coalition.brokenIntel as IntelLevel;
  const rng = createRng(state.rngState).fork(`coalitionBroken:${state.clock.year}`);
  for (const id of c.members) {
    if (isTerritory(state, id) || currentLevel(state, id) >= level) continue;
    openReport(state, id, level, content, rng.fork(id));
  }
  tell(state, "broken", {});
}

/**
 * 해마다 봄, 위협도 정산 다음. state를 직접 바꾼다.
 * - 있던 연합: 한 번이라도 졌으면 breakChance로 깨진다. 안 깨지면 다시 선전포고한다. 지난해의 땅이 아직 내
 *   영지면 그곳을, 아니면 새로 골라 노린다. 이어진 영지가 없으면 깨진다.
 * - 없으면 coalitionChance로 결성한다. 노릴 영지를 먼저 고르고, 그곳에 가까운 독립국부터 부른다.
 * 연합이 깨진 봄에는 새로 결성하지 않는다.
 */
export function springCoalition(state: GameState, content: Content): void {
  const rule = content.campaign.coalition;
  const rng = createRng(state.rngState).fork(`coalition:${state.clock.year}`);
  const old = state.coalition;
  if (old !== undefined) {
    const lands = reachableLands(state, old.members, content);
    const broken = old.beaten === true && rng.chance(rule.breakChance);
    if (state.ending !== undefined || broken || lands.length === 0) {
      breakUp(state, content);
      return;
    }
    const target = lands.includes(old.target) ? old.target : pick(rng, lands);
    declareWar(state, old.members, target, old.beaten === true, content, rng);
    return;
  }
  const chance = coalitionChance(state, content);
  if (chance <= 0 || !rng.chance(chance)) return;
  const free = independentKingdoms(state, content);
  const target = pick(rng, reachableLands(state, free, content));
  const n = rng.int(rule.members[0], rule.members[1]);
  declareWar(
    state,
    nearestFirst(state, free, target, content).slice(0, n),
    target,
    false,
    content,
    rng,
  );
}

/** 점령한 나라가 연합에서 빠진다. 하나만 남으면 깨진다. state를 직접 바꾼다(conquer). */
export function leaveCoalition(state: GameState, kingdomId: string, content: Content): void {
  const c = state.coalition;
  if (c === undefined || !c.members.includes(kingdomId)) return;
  c.members = c.members.filter((id) => id !== kingdomId);
  if (c.members.length < MIN_MEMBERS) breakUp(state, content);
}

// ── 침공 ────────────────────────────────────────────────────

/** 겨울 첫머리: 연합군이 도착한다. 막을 부대가 하나도 없으면 싸우지 않고 잃는다. */
export function startInvasion(state: GameState, content: Content): void {
  const c = state.coalition;
  if (c === undefined || c.phase !== "declared" || !isTerritory(state, c.target)) return;
  c.phase = "invading";
  tell(state, "arrived", { kingdom: c.target });
  if (defenders(state).length > 0) return;
  c.phase = "fought";
  loseLand(state, content);
}

interface Muster {
  units: UnitState[];
  origin: Map<string, string>;
  formation: FormationState;
}

/** 가맹국의 지금 부대에서 전력이 센 11개를 편성하고, 다음으로 센 부대가 예비대다. */
export function coalitionMuster(state: GameState, c: CoalitionState, content: Content): Muster {
  const origin = new Map<string, string>();
  const all: { unit: UnitState; power: number }[] = [];
  for (const id of c.members) {
    for (const unit of state.kingdoms[id]!.units) {
      origin.set(unit.id, id);
      all.push({ unit, power: unitPower(unit, content) });
    }
  }
  all.sort((a, b) => b.power - a.power || a.unit.id.localeCompare(b.unit.id));
  const units = all.slice(0, SORTIE + content.balance.substitution.maxReserves).map((x) => x.unit);
  const { cells } = assignFormation(units.slice(0, SORTIE), c.tactic, content, {
    allowShort: true,
  });
  return { units, origin, formation: { cells, reserves: units.slice(SORTIE).map((u) => u.id) } };
}

/** 연합군의 전투 입력. 나라가 다른 이웃의 연대 커버는 foreignCover배다(기획서 21.1절, T113). */
export function coalitionArmy(state: GameState, c: CoalitionState, content: Content): ArmyInput {
  const m = coalitionMuster(state, c, content);
  const generals = c.members.flatMap((id) => state.kingdoms[id]!.generals);
  const army = armyFrom(m.units, generals, m.formation, undefined, m.formation.reserves, content);
  const flag = <T extends { id: string }>(u: T) => ({ ...u, origin: m.origin.get(u.id)! });
  return {
    units: army.units.map(flag),
    reserves: (army.reserves ?? []).map(flag),
    foreignCoverMult: content.campaign.coalition.foreignCover,
  };
}

// ── 방어 ────────────────────────────────────────────────────

/** 막으러 나올 수 있는 부대: 원정에 나갔거나 다른 영지에 주둔한 부대를 뺀 전부. */
export function defenders(state: GameState): UnitState[] {
  const target = state.coalition?.target;
  return state.player.units.filter((u) => {
    if (awayOnExpedition(state, u.id)) return false;
    const post = garrisonOf(state, u.id);
    return post === undefined || post === target;
  });
}

/**
 * 방어전의 기본 배치: 본거지 편성에서 나올 수 있는 부대는 그 자리에 두고, 빈 칸은 남은 부대 가운데 그 칸 적성이
 * 가장 높은 부대(같으면 연대가 높은 부대)로 채운다. 예비대는 본거지 예비대, 그 영지의 주둔, 나머지 순이다.
 */
export function defaultDefenseFormation(state: GameState, content: Content): FormationState {
  const free = new Map(defenders(state).map((u) => [u.id, u]));
  const f = state.player.formation;
  const need = Math.min(SORTIE, free.size);
  const cells: Partial<Record<CellId, string>> = {};
  const empty: CellId[] = [];
  for (const [cell, id] of Object.entries(f.cells) as [CellId, string][]) {
    if (free.delete(id)) cells[cell] = id;
    else empty.push(cell);
  }
  for (const slot of content.tactics[classifyTactic(f, content)]) {
    const cell = slot.cell as CellId;
    if (cells[cell] === undefined && !empty.includes(cell)) empty.push(cell);
  }
  const rank = (u: UnitState) =>
    f.reserves.includes(u.id) ? 0 : garrisonOf(state, u.id) !== undefined ? 1 : 2;
  const bench = [...free.values()].sort((a, b) => rank(a) - rank(b));
  for (const cell of empty) {
    if (Object.keys(cells).length >= need) break;
    const best = bench.reduce((p, q) => {
      const d = unitAptitude(q, cell, content) - unitAptitude(p, cell, content);
      return d > 0 || (d === 0 && q.cohesion > p.cohesion) ? q : p;
    });
    cells[cell] = best.id;
    bench.splice(bench.indexOf(best), 1);
  }
  return {
    cells,
    reserves: bench.slice(0, content.balance.substitution.maxReserves).map((u) => u.id),
  };
}

/** 방어전의 배치: 고른 것이 있으면 그것, 없으면 기본 배치. */
export function defenseFormation(state: GameState, content: Content): FormationState {
  return state.coalition?.formation ?? defaultDefenseFormation(state, content);
}

/** 방어전 배치를 정한다. 본거지 편성은 바꾸지 않는다. */
export function setDefenseFormation(
  state: GameState,
  cells: Partial<Record<CellId, string>>,
  reserves: readonly string[],
  content: Content,
): Result<GameState> {
  if (!invasionPending(state)) return fail("noInvasion");
  const pool = new Set(defenders(state).map((u) => u.id));
  const fielded = Object.values(cells).filter((id): id is string => id !== undefined);
  if (fielded.length !== Math.min(SORTIE, pool.size)) return fail("sortieCount");
  if (reserves.length > content.balance.substitution.maxReserves) return fail("reserveCount");
  const all = [...fielded, ...reserves];
  if (new Set(all).size !== all.length) return fail("duplicateUnit");
  if (!all.every((id) => pool.has(id))) return fail("unknownUnit");
  for (const cell of Object.keys(cells)) {
    if (!/^[FMB][1-7]$/.test(cell)) return fail("badCell");
  }
  const next = structuredClone(state);
  next.coalition!.formation = { cells: { ...cells }, reserves: [...reserves] };
  return ok(next);
}

/** 방어전을 연다. 플레이어가 수비 측(a)이고 성벽은 노리는 영지의 것이다. */
export function startDefenseBattle(
  state: GameState,
  content: Content,
  opts: { recordEvents?: boolean } = {},
): BattleSession {
  const c = state.coalition;
  if (c === undefined || !invasionPending(state)) throw new Error("no invasion waiting");
  const f = defenseFormation(state, content);
  const a = withRankBonus(
    armyFrom(state.player.units, state.player.generals, f, undefined, f.reserves, content),
    startMoraleBonus(state, currentRank(state, content).moraleBonus, content),
  );
  const input = {
    a,
    b: coalitionArmy(state, c, content),
    siege: siegeOptions(c.target, content),
  };
  const rng = createRng(state.rngState).fork(`coalitionBattle:${state.clock.year}:${c.target}`);
  return startBattle(
    opts.recordEvents === false ? { ...input, recordEvents: false } : input,
    content,
    rng,
  );
}

/**
 * 방어전의 결과. 양쪽 뒤처리는 다른 왕국전과 같고(7장: 연대, 충원 대기, 장군 사망), 주둔 전투처럼 각성은 없다.
 * - 이기면 연합이 한 번 진 것으로 남아 다음 봄부터 깨질 수 있다.
 * - 지면 땅을 잃는다(loseLand).
 */
export function resolveDefense(
  state: GameState,
  result: BattleResult,
  content: Content,
): Result<GameState> {
  const c0 = state.coalition;
  if (c0 === undefined || !invasionPending(state)) return fail("noInvasion");
  const f = defenseFormation(state, content);
  const foe = coalitionMuster(state, c0, content);
  const next = structuredClone(state);
  const c = next.coalition!;
  const won = result.winner === "a";
  const routed = result.reason === "rout";
  const fielded = (x: FormationState) =>
    new Set(Object.values(x.cells).filter((id): id is string => id !== undefined));
  const sortie = fielded(f);

  applyAftermath(
    next.player.units,
    sortie,
    new Set(f.reserves),
    won,
    routed,
    content,
    familyAuras(state, content).command,
  );
  if (won) loyaltyFromWin(next, sortie, content);
  chronicleBattle(next, state, won ? "coalitionWon" : "coalitionLost", c.target, sortie);
  if (won) chronicleFirstWins(next, sortie, c.target);

  const enemySortie = fielded(foe.formation);
  const enemyReserves = new Set(foe.formation.reserves);
  for (const id of c.members) {
    const k = next.kingdoms[id]!;
    applyAftermath(k.units, enemySortie, enemyReserves, !won, routed, content);
    const out = result.outUnits.b.filter(
      (u) => foe.origin.get(u) === id && !(k.routed ?? []).includes(u),
    );
    if (out.length > 0) k.routed = [...(k.routed ?? []), ...out];
    // 쓰러진 장군은 제 나라 명부에서만 지워진다. 우리 장군은 첫 번에 지워지고 다시 세지 않는다.
    applyGeneralDeaths(next, result.fallenGenerals, id, content, "a");
  }

  c.phase = "fought";
  delete c.formation;
  if (won) {
    c.beaten = true;
    tell(next, "won", { kingdom: c.target });
  } else {
    loseLand(next, content);
  }
  syncChronicle(next);
  return ok(next);
}

/**
 * 노리던 영지를 잃는다. state를 직접 바꾼다.
 * 속국은 독립한다(반란에서 진 것과 같다). 멸망 영지는 가장 가까운 가맹국의 땅이 되고, 그 나라를 점령하면 되찾는다.
 */
function loseLand(state: GameState, content: Content): void {
  const { target, members } = state.coalition!;
  const t = state.territories[target]!;
  if (t.status === "vassal") {
    independence(state, target, content);
    tell(state, "vassalLost", { kingdom: target });
    return;
  }
  const holder = nearestFirst(state, members, target, content)[0]!;
  if (t.remnantDungeonId !== undefined) {
    // 잔당은 새 주인의 일이다. 잔당을 치러 가던 원정은 돌아온다.
    for (const e of openExpeditions(state)) {
      if (e.targetId === t.remnantDungeonId && e.phase !== "return") {
        startReturn(e, marchedWeeks(e, content));
      }
    }
    delete state.dungeons[t.remnantDungeonId];
  }
  delete state.territories[target];
  state.occupied = { ...state.occupied, [target]: holder };
  chronicle(state, "landLost", { place: target });
  tell(state, "landLost", { kingdom: target, other: holder });
}

/** 점령한 나라가 쥐고 있던 옛 멸망 영지를 되찾는다. 위협도는 다시 오르지 않는다. state를 직접 바꾼다(conquer). */
export function regainLands(state: GameState, kingdomId: string): void {
  const lands = holdings(state, kingdomId).filter((id) => id !== kingdomId);
  for (const id of lands) {
    delete state.occupied![id];
    state.territories[id] = {
      kingdomId: id,
      status: "ruined",
      since: { ...state.clock },
      garrison: [],
      ...(state.kingdoms[id]?.betrayed === true ? { betrayed: true } : {}),
    };
    chronicle(state, "landRegained", { place: id });
  }
  if (state.occupied !== undefined && Object.keys(state.occupied).length === 0) {
    delete state.occupied;
  }
}
