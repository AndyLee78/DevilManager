import { chronicle, chronicleBattle, chronicleFirstWins, syncChronicle } from "./chronicle";
import type { Content } from "@content/schema";
import { startBattle } from "@engine/battle/simulate";
import type { BattleResult, BattleSession, CellId } from "@engine/battle/types";
import { createRng, type Rng } from "@engine/rng";
import { applyAftermath, armyFrom, classifyTactic } from "./expedition";
import { applyGeneralDeaths, loyaltyFromWin } from "./generals";
import { delegationMult } from "./staffCore";
import { awayOnExpedition } from "./expeditionRoster";
import { assignFormation, unitAptitude } from "./formation";
import { GAUGE_MAX, unitsGauge } from "./intel";
import { familyAuras, plannedEventKingdoms, startMoraleBonus } from "./family";
import { canHarshTax, currentRank, withRankBonus } from "./levels";
import { homeBattleError } from "./homeBattle";
import { settlePowers, withPowers, type BattleOpts } from "./powers";
import { withRelics } from "./relics";
import { fail, ok, type Result } from "./result";
import { remnantId, taxRates } from "./territory";
import { hostageRebelMult } from "./hostageEffects";
import type { FormationState, GameState, TacticId, UnitState } from "./types";
import { unitPower } from "./units";
import { earnTraditions, shiftedCohesion, withTraditions } from "./traditions";
import { armedUnits } from "./workshop";

/**
 * 속국: 주둔, 불만, 반란, 잔당(3단계 T33). 기획서 18.1절 「주둔」, 19장, 19.1절.
 *
 * 계절 끝(endSeason) 순서: 왕국 AI 다음에 `settleUnrest`(불만 판정 → 반란 판정 → 반란 전파).
 * 주둔 없는 속국의 반란은 그 자리에서 독립, 주둔이 있으면 `rebellions`에 쌓여 주둔 전투를 기다린다.
 * 잔당은 해마다 봄(`rollRemnants`).
 */

const SORTIE = 11;

/** 그 부대가 주둔한 속국 id. 주둔이 아니면 undefined. */
export function garrisonOf(state: GameState, unitId: string): string | undefined {
  for (const [id, t] of Object.entries(state.territories)) {
    if (t.garrison.includes(unitId)) return id;
  }
  return undefined;
}

/** 모든 주둔 부대 id. */
export function garrisonedUnits(state: GameState): Set<string> {
  return new Set(Object.values(state.territories).flatMap((t) => t.garrison));
}

/**
 * 플레이어 편성에서 주둔 부대를 빼고, 빈 칸을 남은 부대(편성 밖, 주둔·원정 아님)로 채운다.
 * 빈 칸은 이번에 빠진 칸, 그다음 지금 편성의 전술(classifyTactic) 칸 중 비어 있는 칸을
 * 전술 순서대로 본다. 앞서 주둔으로 비어 있던 칸도 주둔을 풀면 다시 찬다. 모두 합쳐 11칸까지.
 * 칸마다 적성이 가장 높은 부대, 같으면 연대가 높은 부대. state를 직접 바꾼다.
 * 공성 편성(이탈 부대가 빠져 11칸이 안 될 수 있다)으로 돌아온 원정 뒤에도 쓴다(expedition.ts).
 */
export function refillFormation(state: GameState, content: Content): void {
  const out = garrisonedUnits(state);
  const f = state.player.formation;
  const cells: Partial<Record<CellId, string>> = {};
  const empty: CellId[] = [];
  for (const [cell, id] of Object.entries(f.cells) as [CellId, string][]) {
    if (out.has(id)) empty.push(cell);
    else cells[cell] = id;
  }
  for (const slot of content.tactics[classifyTactic(f, content)]) {
    const cell = slot.cell as CellId;
    if (cells[cell] === undefined && !empty.includes(cell)) empty.push(cell);
  }
  empty.splice(Math.max(0, SORTIE - Object.keys(cells).length));
  const reserves = f.reserves.filter((id) => !out.has(id));
  const placed = new Set([...Object.values(cells), ...reserves]);
  const bench = state.player.units.filter(
    (u) => !placed.has(u.id) && !out.has(u.id) && !awayOnExpedition(state, u.id),
  );
  // 예비대에서 먼저, 그다음 편성 밖 부대로.
  const byId = new Map(state.player.units.map((u) => [u.id, u]));
  const pool: UnitState[] = [...reserves.map((id) => byId.get(id)!), ...bench];
  for (const cell of empty) {
    let best: UnitState | undefined;
    for (const u of pool) {
      if (best === undefined) {
        best = u;
        continue;
      }
      const d = unitAptitude(u, cell, content) - unitAptitude(best, cell, content);
      if (d > 0 || (d === 0 && u.cohesion > best.cohesion)) best = u;
    }
    if (best === undefined) break;
    cells[cell] = best.id;
    pool.splice(pool.indexOf(best), 1);
  }
  const fielded = new Set(Object.values(cells));
  state.player.formation = { cells, reserves: reserves.filter((id) => !fielded.has(id)) };
}

/**
 * 속국의 주둔 부대를 정한다(계절 방침, 큰 결정이 아니다). 0~maxGarrison개.
 * 원정 중인 부대나 다른 속국에 주둔한 부대는 안 된다. 주둔 부대는 훈련 방침이 풀리고
 * 출전 편성에서 빠진다(빈 칸은 남은 부대로 채운다).
 */
export function setGarrison(
  state: GameState,
  kingdomId: string,
  unitIds: readonly string[],
  content: Content,
): Result<GameState> {
  const waiting = homeBattleError(state);
  if (waiting !== undefined) return fail(waiting);
  const t = state.territories[kingdomId];
  if (t === undefined || t.status !== "vassal") return fail("notVassal");
  if (unitIds.length > content.campaign.conquest.maxGarrison) return fail("garrisonFull");
  if (new Set(unitIds).size !== unitIds.length) return fail("duplicateUnit");
  const owned = new Set(state.player.units.map((u) => u.id));
  for (const id of unitIds) {
    if (!owned.has(id)) return fail("unknownUnit");
    if (awayOnExpedition(state, id)) return fail("unitAway");
    const where = garrisonOf(state, id);
    if (where !== undefined && where !== kingdomId) return fail("garrisoned");
  }
  const next = structuredClone(state);
  next.territories[kingdomId]!.garrison = [...unitIds];
  for (const u of next.player.units) if (unitIds.includes(u.id)) u.drill = null;
  refillFormation(next, content);
  return ok(next);
}

/**
 * 속국 세율을 정한다(5단계 T52 가혹 징수, 기획서 19장 표·20장). 계절 방침이라 큰 결정을 쓰지 않는다.
 * 고를 수 있는 값은 기본 세율(conquest.vassalTax)과 harshTax.rates뿐이고, 기본보다 높은 값은
 * harshTax.rank부터다. 기본 아래로 내리는 선택은 기획서에 없다.
 */
export function setVassalTax(
  state: GameState,
  kingdomId: string,
  rate: number,
  content: Content,
): Result<GameState> {
  const waiting = homeBattleError(state);
  if (waiting !== undefined) return fail(waiting);
  const t = state.territories[kingdomId];
  if (t === undefined || t.status !== "vassal") return fail("notVassal");
  const { base, harsh } = taxRates(t, content);
  if (rate !== base && !harsh.includes(rate)) return fail("badTaxRate");
  if (rate > base && !canHarshTax(state, content)) return fail("rankTooLowForHarshTax");
  const next = structuredClone(state);
  next.territories[kingdomId]!.tax = rate;
  return ok(next);
}

/** 속국의 지금 세율. 기록이 없으면 기본 세율이다. */
export function vassalTaxRate(state: GameState, kingdomId: string, content: Content): number {
  const t = state.territories[kingdomId];
  return t?.tax ?? taxRates(t, content).base;
}

export type UnrestFactor =
  "base" | "noGarrison" | "garrisonStronger" | "veteranArmy" | "harshTax" | "familyEvent";

/**
 * 이번 계절 끝 불만 요인(기획서 19장 표의 3단계 항목). 화면도 이 목록을 보인다.
 * events: 이번 계절 공동 행사의 정치 효과를 받는 나라(family.ts의 settleFamily, 전망은 plannedEventKingdoms).
 */
export function unrestFactors(
  state: GameState,
  kingdomId: string,
  content: Content,
  events: readonly string[] = [],
): { kind: UnrestFactor; amount: number }[] {
  const u = content.campaign.unrest;
  const t = state.territories[kingdomId]!;
  const kingdom = state.kingdoms[kingdomId]!;
  const out: { kind: UnrestFactor; amount: number }[] = [
    // 괴뢰 왕조는 우리 사람이 왕이라 덜 쌓인다(T149).
    {
      kind: "base",
      amount: t.king === undefined ? u.base : content.campaign.conquest.puppet.unrest,
    },
  ];
  if (t.garrison.length === 0) {
    out.push({ kind: "noGarrison", amount: u.noGarrison });
  } else if (garrisonGauge(state, kingdomId, content) > kingdomGauge(state, kingdomId, content)) {
    out.push({ kind: "garrisonStronger", amount: u.garrisonStronger });
  }
  if (kingdom.units.some((x) => x.cohesion >= u.veteranArmyThreshold)) {
    out.push({ kind: "veteranArmy", amount: u.veteranArmy });
  }
  // 가혹 징수(5단계 T52): 기본 세율보다 높게 둔 계절마다.
  if (vassalTaxRate(state, kingdomId, content) > taxRates(t, content).base) {
    out.push({ kind: "harshTax", amount: content.campaign.conquest.harshTax.unrest });
  }
  // 가문의 공동 행사(2026-12-07 개정, 기획서 15.4절): 그 나라 출신에게 행사가 열린 계절.
  if (events.includes(kingdomId)) {
    out.push({ kind: "familyEvent", amount: content.campaign.family.event.unrest });
  }
  // 위임한 총독의 효율(5단계 T57): 불만을 줄이는 요인에 곱한다.
  const gov = delegationMult(state, "governor", content);
  if (gov !== 1) {
    for (const f of out) if (f.amount < 0) f.amount *= gov;
  }
  return out;
}

/** 주둔 부대로 계산한 전력 눈금(11.2절). */
export function garrisonGauge(state: GameState, kingdomId: string, content: Content): number {
  const ids = new Set(state.territories[kingdomId]?.garrison ?? []);
  return unitsGauge(
    state.player.units.filter((u) => ids.has(u.id)),
    content,
  );
}

/** 왕조 군대(출전 편성)의 전력 눈금. */
export function kingdomGauge(state: GameState, kingdomId: string, content: Content): number {
  const k = state.kingdoms[kingdomId]!;
  const byId = new Map(k.units.map((u) => [u.id, u]));
  return unitsGauge(
    Object.values(k.formation.cells).map((id) => byId.get(id!)!),
    content,
  );
}

/** 반란 확률(19.1절): 불만이 문턱 이상이면 (불만 − offset)%. */
/** 반란 확률(기획서 19.1절). mult는 볼모 배율(T40). */
export function rebelChance(unrest: number, content: Content, mult = 1): number {
  const u = content.campaign.unrest;
  if (unrest < u.rebelThreshold) return 0;
  return Math.max(0, Math.min(1, (unrest - u.rebelOffset) / 100)) * mult;
}

/**
 * 영지 화면(T34)의 전망: 이번 계절 끝 불만 요인, 판정 때의 불만, 그때의 반란 확률.
 * 다른 속국의 반란이 번지는 몫(+spreadToNeighbors)은 미리 알 수 없어 넣지 않는다.
 */
export function unrestOutlook(
  state: GameState,
  kingdomId: string,
  content: Content,
): {
  factors: { kind: UnrestFactor; amount: number }[];
  now: number;
  next: number;
  chance: number;
} {
  const factors = unrestFactors(state, kingdomId, content, plannedEventKingdoms(state));
  const now = state.territories[kingdomId]?.unrest ?? 0;
  const next = clampUnrest(now + factors.reduce((a, f) => a + f.amount, 0));
  return {
    factors,
    now,
    next,
    chance: rebelChance(next, content, hostageRebelMult(state, kingdomId, content)),
  };
}

/** 주둔을 고르는 화면의 한 줄(Q-052): 부대와 그 부대만 두었을 때의 전력 눈금. */
export interface GarrisonChoice {
  unit: UnitState;
  gauge: number;
  /** 원정 중이거나 다른 속국에 주둔해 고를 수 없다. */
  blocked: boolean;
}

/** 주둔으로 고를 부대. 전력이 센 부대가 먼저다. */
export function garrisonChoices(
  state: GameState,
  kingdomId: string,
  content: Content,
): GarrisonChoice[] {
  return state.player.units
    .map((unit) => {
      const where = garrisonOf(state, unit.id);
      return {
        unit,
        gauge: unitsGauge([unit], content),
        blocked: awayOnExpedition(state, unit.id) || (where !== undefined && where !== kingdomId),
      };
    })
    .sort((a, b) => unitPower(b.unit, content) - unitPower(a.unit, content));
}

/**
 * 고르는 중인 주둔의 미리 보기(Q-052). 판정과 같은 식으로 계산하고 상태는 바꾸지 않는다.
 * capped: 왕조군이 눈금의 끝이라 어떤 부대로도 넘지 못한다.
 */
export function garrisonPreview(
  state: GameState,
  kingdomId: string,
  unitIds: readonly string[],
  content: Content,
): {
  garrison: number;
  kingdom: number;
  verdict: "none" | "stronger" | "weaker" | "capped";
  now: number;
  next: number;
} {
  const trial: GameState = {
    ...state,
    territories: {
      ...state.territories,
      [kingdomId]: { ...state.territories[kingdomId]!, garrison: [...unitIds] },
    },
  };
  const garrison = garrisonGauge(trial, kingdomId, content);
  const kingdom = kingdomGauge(trial, kingdomId, content);
  const { now, next } = unrestOutlook(trial, kingdomId, content);
  const verdict =
    unitIds.length === 0
      ? "none"
      : garrison > kingdom
        ? "stronger"
        : kingdom >= GAUGE_MAX
          ? "capped"
          : "weaker";
  return { garrison, kingdom, verdict, now, next };
}

function clampUnrest(v: number): number {
  return Math.max(0, Math.min(100, v));
}

/** 길 하나로 이어진 속국 id들. */
function neighborVassals(state: GameState, kingdomId: string, content: Content): string[] {
  const ids = new Set<string>();
  for (const e of content.map.edges) {
    const other = e.a === kingdomId ? e.b : e.b === kingdomId ? e.a : undefined;
    if (other !== undefined && state.territories[other]?.status === "vassal") ids.add(other);
  }
  return [...ids].sort();
}

/**
 * 계절 끝 불만·반란 판정. state를 직접 바꾼다. 속국마다 게임 rng에서 갈라 쓰고 게임 rng는 그대로다.
 * 1. 속국마다 불만 요인을 더하고 0~100으로 자른다.
 * 2. 속국마다 반란 판정. 반란이 나면 주둔이 없으면 바로 독립, 있으면 주둔 전투를 기다린다.
 * 3. 반란이 난 속국마다 인접 속국 불만 +5(반란은 번진다). 다시 0~100으로 자른다.
 * 돌려주는 값은 반란이 난 속국 id(왕국 id 순서).
 */
export function settleUnrest(
  state: GameState,
  content: Content,
  events: readonly string[] = [],
): string[] {
  const vassals = Object.keys(state.territories)
    .filter((id) => state.territories[id]!.status === "vassal")
    .sort();
  for (const id of vassals) {
    const t = state.territories[id]!;
    const sum = unrestFactors(state, id, content, events).reduce((a, f) => a + f.amount, 0);
    t.unrest = clampUnrest((t.unrest ?? 0) + sum);
  }
  const c = state.clock;
  const base = createRng(state.rngState).fork(`rebel:${c.year}.${c.season}`);
  const rebels = vassals.filter((id) =>
    rollRebel(
      base.fork(id),
      state.territories[id]!.unrest ?? 0,
      content,
      hostageRebelMult(state, id, content),
    ),
  );
  for (const id of rebels) {
    for (const n of neighborVassals(state, id, content)) {
      const t = state.territories[n]!;
      t.unrest = clampUnrest((t.unrest ?? 0) + content.campaign.unrest.spreadToNeighbors);
    }
  }
  for (const id of rebels) {
    if (state.territories[id]!.garrison.length === 0) independence(state, id, content);
    else state.rebellions.push({ kingdomId: id, formation: null });
  }
  return rebels;
}

function rollRebel(rng: Rng, unrest: number, content: Content, mult: number): boolean {
  const p = rebelChance(unrest, content, mult);
  return p > 0 && rng.chance(p);
}

/**
 * 속국이 독립국으로 돌아간다(19.1절 4번). state를 직접 바꾼다.
 * 주둔 부대는 연대 −5를 받고 본거지로 돌아온다. 정보 등급은 2로 떨어진다. 다시 점령하면 멸망만.
 */
export function independence(state: GameState, kingdomId: string, content: Content): void {
  const t = state.territories[kingdomId]!;
  const back = new Set(t.garrison);
  for (const u of state.player.units) {
    if (back.has(u.id)) {
      u.cohesion = shiftedCohesion(u, content.campaign.unrest.lostGarrisonCoh, content);
    }
  }
  delete state.territories[kingdomId];
  chronicle(state, "independence", { place: kingdomId });
  state.kingdoms[kingdomId]!.betrayed = true;
  const report = state.intel[kingdomId];
  if (report !== undefined) report.level = Math.min(report.level, 2) as typeof report.level;
}

/** 지금 치를 주둔 전투(맨 앞의 반란). */
export function currentRebellion(state: GameState) {
  return state.rebellions[0];
}

/** 주둔 전투의 기본 배치: 주둔 부대로 플레이어가 마지막에 쓴 전술의 편성 규칙을 돌린다. 예비대는 없다. */
export function defaultRebellionFormation(
  state: GameState,
  kingdomId: string,
  tactic: TacticId,
  content: Content,
): FormationState {
  const ids = new Set(state.territories[kingdomId]?.garrison ?? []);
  const f = assignFormation(
    state.player.units.filter((u) => ids.has(u.id)),
    tactic,
    content,
    { allowShort: true },
  );
  return { cells: f.cells, reserves: [] };
}

/** 주둔 전투 배치를 정한다. 주둔 부대 전부가 칸에 선다. 교체는 없다(19.1절 2번). */
export function setRebellionFormation(
  state: GameState,
  cells: Partial<Record<CellId, string>>,
): Result<GameState> {
  const r = currentRebellion(state);
  if (r === undefined) return fail("noRebellion");
  const garrison = state.territories[r.kingdomId]?.garrison ?? [];
  const fielded = Object.values(cells).filter((id): id is string => id !== undefined);
  if (fielded.length !== Math.min(SORTIE, garrison.length)) return fail("sortieCount");
  if (new Set(fielded).size !== fielded.length) return fail("duplicateUnit");
  if (!fielded.every((id) => garrison.includes(id))) return fail("unknownUnit");
  for (const cell of Object.keys(cells)) {
    if (!/^[FMB][1-7]$/.test(cell)) return fail("badCell");
  }
  const next = structuredClone(state);
  next.rebellions[0]!.formation = { cells: { ...cells }, reserves: [] };
  return ok(next);
}

/** 반란군이 왕조 군대 편성에서 차지하는 몫(Q-023 (5), T51). 불만에 비례한다. */
export function rebelShare(unrest: number, content: Content): number {
  const { unrest: u, share: s } = content.campaign.unrest.rebelArmy;
  const t = Math.min(1, Math.max(0, (unrest - u[0]) / (u[1] - u[0])));
  return s[0] + (s[1] - s[0]) * t;
}

/**
 * 반란군 편성(Q-023 (5), T51): 왕조 군대의 지금 편성에서 출전·예비대를 각각 몫만큼(올림, 출전은 최소 1)
 * 남긴다. 남는 쪽은 연대가 높은 부대부터(같으면 id 순). 칸은 원래 자리 그대로라 빈칸이 생긴다.
 */
export function rebelFormation(
  state: GameState,
  kingdomId: string,
  content: Content,
): FormationState {
  const k = state.kingdoms[kingdomId]!;
  const share = rebelShare(state.territories[kingdomId]?.unrest ?? 0, content);
  const coh = new Map(k.units.map((u) => [u.id, u.cohesion]));
  const order = (a: string, b: string) =>
    (coh.get(b) ?? 0) - (coh.get(a) ?? 0) || a.localeCompare(b);
  const fielded = (Object.entries(k.formation.cells) as [CellId, string | undefined][]).filter(
    (e): e is [CellId, string] => e[1] !== undefined,
  );
  const keep = new Set(
    fielded
      .map(([, id]) => id)
      .sort(order)
      .slice(0, Math.max(1, Math.ceil(fielded.length * share))),
  );
  const reserves = [...k.formation.reserves]
    .sort(order)
    .slice(0, Math.ceil(k.formation.reserves.length * share));
  return {
    cells: Object.fromEntries(fielded.filter(([, id]) => keep.has(id))),
    reserves,
  };
}

/**
 * 주둔 전투를 시작한다. 플레이어(주둔 부대)가 a, 반란군(왕조 군대 편성 중 불만에 비례한 몫, T51)이 b.
 * 성벽 보정은 없다(성은 반란군의 것이다). 전투 rng는 `rebellion:{year}.{season}:{왕국}`.
 */
export function startRebellionBattle(
  state: GameState,
  content: Content,
  opts: BattleOpts = {},
): BattleSession {
  const r = currentRebellion(state);
  if (r === undefined || r.formation === null) throw new Error("no rebellion formation");
  const a = withPowers(
    withRelics(
      withTraditions(
        withRankBonus(
          armyFrom(
            armedUnits(state, content),
            state.player.generals,
            r.formation,
            undefined,
            [],
            content,
          ),
          startMoraleBonus(state, currentRank(state, content).moraleBonus, content),
        ),
        state,
        { kingdomId: r.kingdomId },
        content,
      ),
      state,
      content,
    ),
    state,
    content,
    opts,
  );
  const k = state.kingdoms[r.kingdomId]!;
  const rebels = rebelFormation(state, r.kingdomId, content);
  const b = armyFrom(k.units, k.generals, rebels, undefined, rebels.reserves, content);
  const c = state.clock;
  const rng = createRng(state.rngState).fork(`rebellion:${c.year}.${c.season}:${r.kingdomId}`);
  return startBattle(
    opts.recordEvents === false ? { a, b, recordEvents: false } : { a, b },
    content,
    rng,
  );
}

/**
 * 주둔 전투 결과(19.1절 3·4번).
 * - 먼저 다른 전투와 같은 7장 뒤처리(Q-021 (2) B, T51): 양쪽 출전 부대의 승패 연대(패주 −5),
 *   반란군 예비대의 승리 연대, 장군 사망. 각성은 없다.
 * - 승리: 반란 진압. 불만 −30, 반란군 부대 전부 연대 −10. 위협도는 그대로.
 * - 패배: 독립(주둔 부대 연대 −5, 정보 등급 2, 다시 점령하면 멸망만).
 */
export function resolveRebellion(
  state: GameState,
  result: BattleResult,
  content: Content,
): Result<GameState> {
  const r = currentRebellion(state);
  if (r === undefined || r.formation === null) return fail("noRebellion");
  const next = structuredClone(state);
  next.rebellions.shift();
  const u = content.campaign.unrest;
  const won = result.winner === "a";
  const routed = result.reason === "rout";
  const garrison = new Set(
    Object.values(r.formation.cells).filter((id): id is string => id !== undefined),
  );
  applyAftermath(
    next.player.units,
    garrison,
    new Set(),
    won,
    routed,
    content,
    familyAuras(state, content).command,
  );
  if (won) loyaltyFromWin(next, garrison, content);
  chronicleBattle(next, state, won ? "rebellionWon" : "rebellionLost", r.kingdomId, garrison);
  if (won) chronicleFirstWins(next, garrison, r.kingdomId);
  const rebels = rebelFormation(state, r.kingdomId, content);
  applyAftermath(
    next.kingdoms[r.kingdomId]!.units,
    new Set(Object.values(rebels.cells).filter((id): id is string => id !== undefined)),
    new Set(rebels.reserves),
    !won,
    routed,
    content,
  );
  applyGeneralDeaths(next, result.fallenGenerals, r.kingdomId, content, "a");
  settlePowers(next, result, { side: "a" }, content);
  earnTraditions(next, result, { side: "a", place: r.kingdomId, kingdomId: r.kingdomId }, content);
  if (won) {
    const t = next.territories[r.kingdomId]!;
    t.unrest = clampUnrest((t.unrest ?? 0) + u.suppressedUnrest);
    for (const x of next.kingdoms[r.kingdomId]!.units) {
      x.cohesion = Math.max(0, x.cohesion + u.suppressedRebelCoh);
    }
  } else {
    independence(next, r.kingdomId, content);
  }
  syncChronicle(next);
  return ok(next);
}

/**
 * 해마다 봄: 잔당이 없는 멸망 영지마다 0.5%로 잔당이 일어난다(19.1절 「잔당」). state를 직접 바꾼다.
 * 영지마다 게임 rng에서 `remnant:{year}:{왕국}`으로 갈라 쓴다.
 */
export function rollRemnants(state: GameState, content: Content): string[] {
  const born: string[] = [];
  const p = content.campaign.unrest.remnantYearly;
  for (const id of Object.keys(state.territories).sort()) {
    const t = state.territories[id]!;
    if (t.status !== "ruined" || t.remnantDungeonId !== undefined) continue;
    const rng = createRng(state.rngState).fork(`remnant:${state.clock.year}:${id}`);
    if (!rng.chance(p)) continue;
    spawnRemnant(state, id);
    born.push(id);
  }
  return born;
}

/** 그 멸망 영지에 잔당 던전을 만든다. */
export function spawnRemnant(state: GameState, kingdomId: string): void {
  const dungeonId = remnantId(kingdomId);
  state.territories[kingdomId]!.remnantDungeonId = dungeonId;
  state.dungeons[dungeonId] = { id: dungeonId, lastRewardAt: null };
}

/** 잔당 진압: 잔당 던전을 지우고 그 영지의 수입을 되돌린다. */
export function suppressRemnant(state: GameState, dungeonId: string): void {
  for (const t of Object.values(state.territories)) {
    if (t.remnantDungeonId === dungeonId) delete t.remnantDungeonId;
  }
  delete state.dungeons[dungeonId];
}
