import type { Content } from "@content/schema";
import type { CellId, TroopId } from "@engine/battle/types";
import { createRng, type Rng } from "@engine/rng";
import { TACTIC_IDS } from "./formation";
import { HEROES_ID, heroCamp } from "./heroParty";
import { kingdomContext, onDetected } from "./kingdomAi";
import { cultureWeights } from "./kingdomGen";
import { activeGenerals } from "./generals";
import { isAllied, isRuined } from "./territory";
import { hostageIntelFloor } from "./hostageEffects";
import { familyAuras } from "./family";
import { adultPrincesOf } from "./princes";
import { adultPrincesses, minorRoyals, royalAbility } from "./royals";
import { scoutLimit } from "./levels";
import { fail, ok, type Result } from "./result";
import type {
  Band,
  GameState,
  IntelLevel,
  IntelReport,
  KingdomState,
  ReportView,
  TacticId,
  Treasury,
  UnitState,
} from "./types";
import { COALITION_ID, coalitionMuster, musterGenerals } from "./muster";
import { generalAbility, unitPower } from "./units";

/**
 * 정찰과 리포트(2단계 T17). 기획서 11.1~11.3절, 데이터 명세 8.4~8.5.
 * 리포트는 찍은 순간의 사진(스냅샷)이고, 표시 등급만 낡는다.
 */

const GAUGE_MIN = 1;
export const GAUGE_MAX = 10;
/** 리포트 구간 폭: 등급 2는 20 단위, 등급 3 이상은 10 단위(기획서 11.2절). */
export const BAND_WIDE = 20;
const BAND_NARROW = 10;
/** 2단계 동시 정찰 수. */
/** 발각되면 표시 등급은 이 값을 넘지 않는다(기획서 11.1절). */
const DETECTED_LEVEL_CAP = 2;

export type ScoutMode = "scout" | "force";

export function clampGauge(v: number): number {
  return Math.min(GAUGE_MAX, Math.max(GAUGE_MIN, v));
}

export function band(value: number, width: number): Band {
  const lo = Math.floor(value / width) * width;
  return [lo, lo + width];
}

/** 전력 눈금: 출전 11개 부대 평균 「표시 능력 × 연대 계수」 / 10, 반올림, 1~10. 장군은 넣지 않는다. */
export function powerGauge(kingdom: KingdomState, content: Content): number {
  const byId = new Map(kingdom.units.map((u) => [u.id, u]));
  return unitsGauge(
    Object.values(kingdom.formation.cells).map((id) => byId.get(id!)!),
    content,
  );
}

/** 부대 묶음의 전력 눈금(powerGauge와 같은 식). 주둔 전력 눈금(3단계 T33)도 이것으로 잰다. */
export function unitsGauge(fielded: readonly UnitState[], content: Content): number {
  if (fielded.length === 0) {
    return GAUGE_MIN;
  }
  const sum = fielded.reduce((acc, u) => acc + unitPower(u, content), 0);
  return clampGauge(Math.round(sum / fielded.length / 10));
}

/** 재정 눈금. 2단계 왕국에는 재정이 없어 임시로 모두 보통이다(Q-011). */
function treasuryOf(): Treasury {
  return "normal";
}

/** 문화 경향으로 「자주 쓰는 전술」: 문화 가중치가 가장 큰 전술. */
function usualTactic(kingdom: KingdomState, content: Content): TacticId {
  const def = content.kingdoms.find((k) => k.id === kingdom.id)!;
  const w = cultureWeights(def.cultures, content);
  let best: TacticId = TACTIC_IDS[0]!;
  for (const t of TACTIC_IDS) if (w[t] > w[best]) best = t;
  return best;
}

function troopCounts(kingdom: KingdomState, noisy: Rng | null) {
  const counts: Partial<Record<TroopId, number>> = {};
  for (const u of kingdom.units) counts[u.troop] = (counts[u.troop] ?? 0) + 1;
  if (noisy !== null) {
    for (const t of Object.keys(counts) as TroopId[]) {
      counts[t] = Math.max(0, counts[t]! + noisy.int(-1, 1));
    }
  }
  return counts;
}

/**
 * 리포트 부대 목록의 순서: 병종(troops.json 순), 같으면 이름. 칸 순서가 순서로 새지 않게 한다(작업 지시서 T21).
 * 로캘에 따라 달라지지 않게 코드 단위로 비교한다.
 */
function listOrder<T extends { troop: TroopId; name: string }>(
  units: readonly T[],
  content: Content,
): T[] {
  const rank = new Map(content.troops.map((t, i) => [t.id, i]));
  return [...units].sort(
    (a, b) =>
      rank.get(a.troop)! - rank.get(b.troop)! || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0),
  );
}

/**
 * 데이터 명세 8.5. 등급보다 높은 정보는 결과에 절대 넣지 않는다.
 * 오차(등급 0의 눈금, 등급 1의 병종 수)는 rng로 넣는다. 같은 사진은 다시 투영하지 않는다.
 */
export function projectReport(
  kingdom: KingdomState,
  level: IntelLevel,
  content: Content,
  rng: Rng,
  /** 연합군(T115): 정해진 전술과 부대마다의 나라. */
  mixed?: { tactic: TacticId; origin: ReadonlyMap<string, string> },
): ReportView {
  const from = (id: string) => {
    const origin = mixed?.origin.get(id);
    return origin === undefined ? {} : { origin };
  };
  const gauge = powerGauge(kingdom, content);
  if (level === 0) {
    return { level: 0, powerGauge: clampGauge(gauge + rng.int(-1, 1)) };
  }
  const base1 = {
    powerGauge: gauge,
    troopCounts: troopCounts(kingdom, level === 1 ? rng : null),
    treasury: treasuryOf(),
  };
  if (level === 1) {
    return { level: 1, ...base1 };
  }
  const width = level === 2 ? BAND_WIDE : BAND_NARROW;
  const base2 = {
    ...base1,
    units: listOrder(kingdom.units, content).map((u) => ({
      name: u.name,
      troop: u.troop,
      cohesionBand: band(u.cohesion, width),
      ...from(u.id),
    })),
    generals: activeGenerals(kingdom.generals).map((g) => ({
      name: g.name,
      abilityBand: band(generalAbility(g, content), width),
      ...(g.portraitId === undefined ? {} : { portraitId: g.portraitId }),
    })),
    usualTactic: mixed?.tactic ?? usualTactic(kingdom, content),
    // 왕족(T38, T144): 성년 공주와 왕자는 존재와 나이, 성년 전 왕족은 성년까지 남은 해만.
    adultPrincesses: adultPrincesses(kingdom).map((r) => ({ royalId: r.id, age: r.age })),
    adultPrinces: adultPrincesOf(kingdom).map((r) => ({ royalId: r.id, age: r.age })),
    minorRoyals: minorRoyals(kingdom, content)
      .map((r) => content.campaign.royals.adultAge - r.age)
      .sort((a, b) => a - b),
  };
  if (level === 2) {
    return { level: 2, ...base2 };
  }
  const byId = new Map(kingdom.units.map((u) => [u.id, u]));
  const cells: Extract<ReportView, { level: 3 }>["cells"] = {};
  for (const [cell, id] of Object.entries(kingdom.formation.cells) as [CellId, string][]) {
    const u = byId.get(id)!;
    cells[cell] = {
      troop: u.troop,
      hasGeneral: u.generalId !== undefined,
      unitName: u.name,
      ...from(id),
    };
  }
  const base3 = { ...base2, cells, reserveCount: kingdom.formation.reserves.length };
  if (level === 3) {
    return { level: 3, ...base3 };
  }
  return {
    level: 4,
    ...base3,
    // 등급 4: 성년 공주의 이름, 특성, 오라, 능력 구간(T38). 왕자는 오라가 없다(T144).
    adultPrincesses: adultPrincesses(kingdom).map((r) => {
      const p = r.profile!;
      return {
        royalId: r.id,
        age: r.age,
        name: p.name,
        traits: [...p.traits],
        aura: p.aura,
        abilityBand: band(royalAbility(p, content), BAND_NARROW),
        ...(p.portraitId === undefined ? {} : { portraitId: p.portraitId }),
      };
    }),
    adultPrinces: adultPrincesOf(kingdom).map((r) => {
      const p = r.prince;
      return {
        royalId: r.id,
        age: r.age,
        name: p.name,
        traits: [...p.traits],
        abilityBand: band(royalAbility(p, content), BAND_NARROW),
        ...(p.portraitId === undefined ? {} : { portraitId: p.portraitId }),
      };
    }),
    exact: {
      units: structuredClone(kingdom.units),
      generals: structuredClone(activeGenerals(kingdom.generals)),
    },
  };
}

/** 대륙이 경계하는가(기획서 21.1절, T112). 경계하면 정찰이 더 잘 들킨다. */
export function isWary(lord: Pick<GameState["lord"], "threat">, content: Content): boolean {
  return lord.threat >= content.campaign.threat.wary.at;
}

/**
 * 발각 확률: 기본값 + 성벽 보정 + 정찰 오라(4단계 T41), 하한·상한으로 자른다(기획서 11.1절).
 * 위협도가 경계 문턱 이상이면 더 잘 들킨다(T112). 첩보관은 이후 단계.
 */
export function detectChance(
  state: Pick<GameState, "family"> & { lord?: Pick<GameState["lord"], "threat"> },
  base: number,
  kingdomId: string,
  content: Content,
): number {
  const i = content.campaign.intel;
  const wall = content.kingdoms.find((k) => k.id === kingdomId)?.wall ?? 0;
  const p =
    base +
    (wall >= i.detectWallThreshold ? i.detectWallBonus : 0) +
    (state.lord !== undefined && isWary(state.lord, content)
      ? content.campaign.threat.wary.detect
      : 0) +
    familyAuras(state, content).scouting;
  return Math.min(i.detectMax, Math.max(i.detectMin, p));
}

export function currentLevel(state: GameState, kingdomId: string): IntelLevel {
  if (kingdomId === COALITION_ID) return state.coalition?.report?.level ?? 0;
  if (kingdomId === HEROES_ID) return state.heroRaid?.report?.level ?? 0;
  return state.intel[kingdomId]?.level ?? 0;
}

/** 정찰 비용. 그림자 혈족의 첫 정찰은 0이다(4단계 T37). */
export function scoutCost(
  state: Pick<GameState, "lord">,
  mode: ScoutMode,
  content: Content,
): number {
  return state.lord.freeScout ? 0 : content.campaign.intel[mode].cost;
}

/**
 * 지금 보내면 계절이 바뀐 뒤에 도착할 수 있는가(T179). 그러면 도착하자마자 계절 낡음을 한 번 받는다(endSeason).
 * 연합군과 용사의 리포트는 낡지 않는다.
 */
export function scoutMayBeLate(
  state: GameState,
  targetId: string,
  mode: ScoutMode,
  content: Content,
): boolean {
  if (targetId === COALITION_ID || targetId === HEROES_ID) return false;
  const latest = state.clock.week + content.campaign.intel[mode].arriveWeeks[1];
  return latest >= content.campaign.season.weeks;
}

/** 큰 결정 「정찰」. state를 직접 바꾼다(applyDecision이 복사본을 넘긴다). */
export function sendScout(
  state: GameState,
  kingdomId: string,
  mode: ScoutMode,
  content: Content,
  rng: Rng,
  /** 발각 확률에 곱한다(위임한 첩보관의 효율, T57). */
  detectMult = 1,
): string | undefined {
  if (kingdomId === COALITION_ID) {
    // 연합군(T115)은 선전포고한 뒤 쳐들어오기 전까지만 정찰한다.
    if (state.coalition?.phase !== "declared") return "noCoalition";
  } else if (kingdomId === HEROES_ID) {
    // 용사(T118)도 소식을 들은 뒤 쳐들어오기 전까지만 정찰한다.
    if (state.heroRaid?.phase !== "declared") return "noHeroScout";
  } else if (state.kingdoms[kingdomId] === undefined) {
    return "unknownKingdom";
  }
  // 멸망 영지는 내부 등급 4로 고정이라 정찰할 것이 없다(T32).
  if (isRuined(state, kingdomId)) return "ownTerritory";
  if (state.pendingScouts.length >= scoutLimit(state, content)) {
    return "scoutBusy";
  }
  const spec = content.campaign.intel[mode];
  const cost = scoutCost(state, mode, content);
  if (state.tribute < cost) {
    return "notEnoughTribute";
  }
  state.tribute -= cost;
  // 그림자 혈족의 첫 정찰은 비용이 없다(T37). 한 번 쓰면 사라진다.
  state.lord.freeScout = false;
  state.log.push({ when: { ...state.clock }, kind: `intel.${mode}`, amount: -cost });
  state.pendingScouts.push({
    kingdomId,
    kind: mode,
    arriveWeek: state.clock.week + rng.int(spec.arriveWeeks[0], spec.arriveWeeks[1]),
    detected: rng.chance(
      Math.min(1, detectChance(state, spec.detect, kingdomId, content) * detectMult),
    ),
  });
  return undefined;
}

function takenLevelFor(state: GameState, kingdomId: string, mode: ScoutMode, content: Content) {
  const i = content.campaign.intel;
  if (mode === "force") {
    return i.force.setLevel as IntelLevel;
  }
  const cur = currentLevel(state, kingdomId);
  return Math.min(cur + i.scout.levelGain, i.scout.maxLevel) as IntelLevel;
}

/** 새로 찍은 리포트를 넣고, 있던 것은 지난 리포트로 남긴다(T64). state를 직접 바꾼다. */
function recordReport(state: GameState, report: IntelReport): void {
  const old = state.intel[report.kingdomId];
  if (old !== undefined) state.prevIntel[report.kingdomId] = old;
  state.intel[report.kingdomId] = report;
}

/** 사진을 찍는다. 발각이면 왕국이 즉시 편성을 다시 짜고 표시 등급은 2를 넘지 않는다. */
function takeSnapshot(
  state: GameState,
  kingdomId: string,
  takenLevel: IntelLevel,
  detected: boolean,
  content: Content,
  rng: Rng,
) {
  const kingdom = state.kingdoms[kingdomId]!;
  const report: IntelReport = {
    kingdomId,
    level: detected ? (Math.min(takenLevel, DETECTED_LEVEL_CAP) as IntelLevel) : takenLevel,
    takenAt: { ...state.clock },
    takenLevel,
    detected,
    snapshot: projectReport(kingdom, takenLevel, content, rng),
  };
  recordReport(state, report);
  if (detected) {
    state.kingdoms[kingdomId] = onDetected(
      kingdom,
      kingdomContext(state, kingdomId, content),
      content,
      rng,
    );
  }
}

/**
 * 연합군의 사진(T115). 왕국의 리포트와 같은 투영을 쓰고 연합에 붙여 둔다. 연합이 깨지거나 다시 선전포고하면 사라진다.
 * TODO(Q-059): 전술이 봄에 정해져 바뀌지 않으므로 계절이 지나도 낡지 않는다. 들키면 등급 2까지만 보인다.
 */
function shootCoalition(
  state: GameState,
  takenLevel: IntelLevel,
  detected: boolean,
  content: Content,
  rng: Rng,
): void {
  const c = state.coalition;
  if (c === undefined || c.phase === "fought") return;
  const m = coalitionMuster(state, c, content);
  const army: KingdomState = {
    id: COALITION_ID,
    units: m.units,
    generals: musterGenerals(state, c, m),
    formation: m.formation,
    lastTactic: c.tactic,
    royals: [],
    royalSeq: 0,
  };
  const level = detected ? (Math.min(takenLevel, DETECTED_LEVEL_CAP) as IntelLevel) : takenLevel;
  if (c.report !== undefined) c.prevReport = c.report;
  c.report = {
    kingdomId: COALITION_ID,
    level,
    takenAt: { ...state.clock },
    takenLevel,
    detected,
    snapshot: projectReport(army, takenLevel, content, rng, { tactic: c.tactic, origin: m.origin }),
  };
}

/** 용사 파티의 사진(T118). 칸이 봄에 정해져 바뀌지 않으므로 낡지 않는다. 들키면 연합군처럼 등급 2까지만 보인다(Q-059). */
function shootHeroes(
  state: GameState,
  takenLevel: IntelLevel,
  detected: boolean,
  content: Content,
  rng: Rng,
): void {
  const raid = state.heroRaid;
  if (raid === undefined) return;
  raid.report = {
    kingdomId: HEROES_ID,
    level: detected ? (Math.min(takenLevel, DETECTED_LEVEL_CAP) as IntelLevel) : takenLevel,
    takenAt: { ...state.clock },
    takenLevel,
    detected,
    snapshot: projectReport(heroCamp(raid, content), takenLevel, content, rng, {
      tactic: TACTIC_IDS[0]!,
      origin: new Map(),
    }),
  };
}

/** 정찰 없이 열린 리포트(T114: 연합이 깨지면 가맹국의 사정이 샌다). state를 직접 바꾼다. */
export function openReport(
  state: GameState,
  kingdomId: string,
  level: IntelLevel,
  content: Content,
  rng: Rng,
): void {
  takeSnapshot(state, kingdomId, level, false, content, rng);
}

/** arriveWeek가 uptoWeek 이하인 정찰을 도착시킨다. 멸망한 왕국에 간 정찰은 버린다. state를 직접 바꾼다. */
export function arriveScouts(state: GameState, uptoWeek: number, content: Content, rng: Rng) {
  const due = state.pendingScouts.filter((p) => p.arriveWeek <= uptoWeek);
  state.pendingScouts = state.pendingScouts.filter((p) => p.arriveWeek > uptoWeek);
  for (const p of due) {
    if (p.kingdomId === COALITION_ID || p.kingdomId === HEROES_ID) {
      const shoot = p.kingdomId === COALITION_ID ? shootCoalition : shootHeroes;
      shoot(state, takenLevelFor(state, p.kingdomId, p.kind, content), p.detected, content, rng);
      continue;
    }
    // 가는 동안 멸망시킨 왕국은 찍을 것이 없다. 리포트는 등급 4 그대로 둔다(T32). 정찰비는 돌려주지 않는다.
    if (isRuined(state, p.kingdomId)) continue;
    takeSnapshot(
      state,
      p.kingdomId,
      takenLevelFor(state, p.kingdomId, p.kind, content),
      p.detected,
      content,
      rng,
    );
  }
}

/**
 * 표시 등급을 n 낮춘다(최소 0). 스냅샷은 그대로다.
 * 독립국 출신 볼모가 가문에 있거나(T40) 동맹국이면(T148) 하한 2. 이미 그보다 낮으면 올리지 않는다.
 */
export function decayReport(state: GameState, kingdomId: string, n: number, content: Content) {
  const r = state.intel[kingdomId];
  if (r !== undefined) {
    const ally = isAllied(state, kingdomId) ? content.campaign.alliance.intelFloor : 0;
    const floor = Math.min(Math.max(hostageIntelFloor(state, kingdomId, content), ally), r.level);
    r.level = Math.max(floor, r.level - n) as IntelLevel;
  }
}

/** 원정 대상 왕국은 원정 중 expeditionDecayEveryWeeks주마다 −1. 원정(T19)이 주마다 부른다. */
export function expeditionDecay(
  state: GameState,
  kingdomId: string,
  weeksOnExpedition: number,
  content: Content,
) {
  const every = content.campaign.intel.expeditionDecayEveryWeeks;
  if (weeksOnExpedition > 0 && weeksOnExpedition % every === 0) {
    decayReport(state, kingdomId, 1, content);
  }
}

/**
 * 확인 정찰: 원정 중 대상 왕국에 1주, 등급 3 새 스냅샷, 발각 10%. 큰 결정을 쓰지 않는다.
 * 원정(T19)이 그 주를 흘린다.
 */
export function confirmScout(
  state: GameState,
  kingdomId: string,
  content: Content,
): Result<GameState> {
  if (state.kingdoms[kingdomId] === undefined) {
    return fail("unknownKingdom");
  }
  const spec = content.campaign.intel.confirm;
  if (state.tribute < spec.cost) {
    return fail("notEnoughTribute");
  }
  const next = structuredClone(state);
  const rng = createRng(next.rngState);
  next.tribute -= spec.cost;
  next.log.push({ when: { ...next.clock }, kind: "intel.confirm", amount: -spec.cost });
  const detected = rng.chance(detectChance(next, spec.detect, kingdomId, content));
  takeSnapshot(next, kingdomId, spec.setLevel as IntelLevel, detected, content, rng);
  next.rngState = rng.getState();
  return ok(next);
}

/** 야전에서 본 적 부대 목록의 리포트 등급(기획서 13.4.1, 작업 지시서 T31). */
const FIELD_SIGHTING_LEVEL: IntelLevel = 2;

/**
 * 공성 직전에는 확인 정찰을 할 수 없다. 대신 야전에서 본 적 부대 목록이 등급 2로 리포트에 남는다(T31).
 * seen: 야전에서 본 왕국 부대 id. state를 직접 바꾼다. 등급 2 투영은 rng를 쓰지 않지만,
 * 형식을 맞추려 게임 rng에서 갈라 쓰고 게임 rng는 그대로다.
 */
export function fieldSighting(
  state: GameState,
  kingdomId: string,
  seen: readonly string[],
  content: Content,
): void {
  const kingdom = state.kingdoms[kingdomId];
  if (kingdom === undefined) return;
  const ids = new Set(seen);
  const view = { ...kingdom, units: kingdom.units.filter((u) => ids.has(u.id)) };
  recordReport(state, {
    kingdomId,
    level: FIELD_SIGHTING_LEVEL,
    takenAt: { ...state.clock },
    takenLevel: FIELD_SIGHTING_LEVEL,
    detected: false,
    snapshot: projectReport(
      view,
      FIELD_SIGHTING_LEVEL,
      content,
      createRng(state.rngState).fork(`sighting:${kingdomId}`),
    ),
    sighting: true,
  });
}
