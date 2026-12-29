import type { Content } from "@content/schema";
import type { CellId, TroopId } from "@engine/battle/types";
import type {
  TraitId,
  Clock,
  FormationState,
  GameState,
  IntelLevel,
  IntelReport,
  ReportL2,
  TacticId,
  UnitState,
  UnitTradition,
} from "./types";
import { defenders, defenseFormation } from "./coalition";
import { battleExpedition, classifyTactic, expeditionFoe, siegeOptions } from "./expedition";
import { defaultRebellionFormation, rebelFormation } from "./vassal";
import { activeGenerals } from "./generals";
import { defendersAt } from "./defense";
import { heroesComing } from "./heroParty";
import { homeDefense, homeSiege } from "./heroes";
import { heroesPending, invasionPending } from "./homeBattle";
import { BAND_WIDE, band } from "./intel";
import { KEEP_ID, prologueFieldSize } from "./prologue";
import { heardTraditions, type Foe } from "./traditions";
import { vanguardError } from "./vanguard";
import { generalAbility, unitAbility } from "./units";
import { gearBonus } from "./workshop";

/**
 * 원정 배치 화면에 넘기는 요약(2단계 T22).
 * 적 쪽은 플레이어가 가진 리포트에서만 만든다. 왕국의 실제 편성(KingdomState)은 절대 담지 않는다.
 * - 지금 믿을 등급 3 이상: 사진의 칸 배치를 실루엣으로.
 * - 0~2: 안개. 등급 2면 부대 목록과 자주 쓰는 전술을 곁들인다.
 * - 던전: 2단계에는 던전 정찰이 없어 안개다.
 */

export interface DeployUnit {
  id: string;
  name: string;
  troop: TroopId;
  /** 표시 능력(주 능력 3개 평균). */
  ability: number;
  /** 장비(T129)가 더하는 값. 능력에는 들어 있지 않다. 없으면 이 칸도 없다. */
  gear?: number;
  cohesion: number;
  generalId?: string;
  /** 이번 적에게 듣는 전통(T125). 없으면 이 칸도 없다. */
  traditions?: UnitTradition["id"][];
  /** 지닌 유물(T132). 적을 가리지 않고 듣는다. 없으면 이 칸도 없다. */
  relic?: string;
  /** 이끄는 장군의 깨어난 혈통 특성(T147). */
  blood?: TraitId;
}

/** 실루엣 한 칸. origin은 연합군(T115)에만 있다: 그 부대의 나라. */
export interface EnemyCell {
  troop: TroopId;
  hasGeneral: boolean;
  origin?: string;
  /** 용사(T118)의 id. 부대가 아니라 한 사람이다. */
  hero?: string;
}

export type EnemyView =
  | {
      kind: "fog";
      level: IntelLevel;
      list?: ReportL2["units"];
      usualTactic?: TacticId;
      /** 연대 구간들의 가운데를 평균한 값. 연대 구간을 아는 등급 2부터 있다. */
      cohesion?: number;
    }
  | {
      kind: "silhouette";
      level: IntelLevel;
      cells: Partial<Record<CellId, EnemyCell>>;
      reserveCount: number;
      /** 사진이 지금보다 높은 등급이거나 발각되어, 지금 배치와 다를 수 있다. */
      stale: boolean;
      cohesion?: number;
    };

export interface DeployView {
  /**
   * rebellion: 반란 주둔 전투(3단계 T33). targetId는 그 속국.
   * prologue: 본거지 탈환전(4단계 T49). targetId는 KEEP_ID.
   * vanguard: 이웃 왕국의 선발대(T75). targetId는 그 왕국.
   * coalition: 연합군 방어전(T115). targetId는 지킬 영지.
   * heroes: 용사와의 방어전(T117). targetId는 KEEP_ID.
   */
  targetKind:
    "kingdom" | "dungeon" | "rebellion" | "prologue" | "vanguard" | "coalition" | "heroes";
  targetId: string;
  /** 칸에 세울 부대 수. 야전은 11, 공성은 남은 부대가 적으면 그만큼(3단계 T31). */
  fieldSize: number;
  /** 예비대 상한. 주둔 전투는 교체가 없어 0이다(기획서 19.1절 2번). */
  maxReserves: number;
  /** 공성이면 성문 내구도와 성벽(경감 %). 기획서 13.4.1. */
  siege?: { gateHp: number; wall: number };
  /** 이 원정에 나온 부대(출전 + 예비). */
  pool: DeployUnit[];
  formation: FormationState;
  generals: { id: string; name: string; ability: number }[];
  enemy: EnemyView;
  /** 주둔 전투의 반란군 규모(T51): 서는 부대 수(출전 + 예비)와 그 속국의 불만. */
  rebels?: { units: number; unrest: number };
  /** 연합군의 가맹국(T115). 선전포고로 알려진 것이다. */
  members?: string[];
  /** 오는 용사의 id(T118). 소식으로 알려진 것이고 파티의 순서다. 칸은 enemy에만 있다. */
  heroes?: string[];
}

/** 출전 부대 수. 구조 상수다. */
const SORTIE = 11;
const SILHOUETTE_LEVEL = 3;
const LIST_LEVEL = 2;

/** foe가 없으면 전통을 싣지 않는 전투다(탈환전, 선발대). */
function deployUnit(state: GameState, u: UnitState, content: Content, foe?: Foe): DeployUnit {
  const gear = gearBonus(state, u.troop, content);
  const blood = state.player.generals.find((g) => g.id === u.generalId)?.bloodTrait;
  const heard = foe === undefined ? [] : heardTraditions(u, foe, content);
  return {
    id: u.id,
    name: u.name,
    troop: u.troop,
    ability: unitAbility(u, content),
    ...(gear === 0 ? {} : { gear }),
    cohesion: u.cohesion,
    ...(u.generalId === undefined ? {} : { generalId: u.generalId }),
    ...(heard.length === 0 ? {} : { traditions: heard.map((x) => x.id) }),
    ...(u.relic === undefined ? {} : { relic: u.relic }),
    ...(blood === undefined ? {} : { blood }),
  };
}

function bandMean(list: ReportL2["units"]): { cohesion?: number } {
  if (list.length === 0) return {};
  const sum = list.reduce((s, u) => s + (u.cohesionBand[0] + u.cohesionBand[1]) / 2, 0);
  return { cohesion: sum / list.length };
}

function enemyView(report: IntelReport | undefined): EnemyView {
  if (report === undefined) return { kind: "fog", level: 0 };
  const snap = report.snapshot;
  if (report.level >= SILHOUETTE_LEVEL && (snap.level === 3 || snap.level === 4)) {
    const cells: Partial<Record<CellId, EnemyCell>> = {};
    for (const [cell, c] of Object.entries(snap.cells) as [CellId, EnemyCell][]) {
      cells[cell] = {
        troop: c.troop,
        hasGeneral: c.hasGeneral,
        ...(c.origin === undefined ? {} : { origin: c.origin }),
      };
    }
    return {
      kind: "silhouette",
      level: report.level,
      cells,
      reserveCount: snap.reserveCount,
      stale: report.level < report.takenLevel || report.detected,
      ...bandMean(snap.units),
    };
  }
  if (report.level >= LIST_LEVEL && snap.level >= LIST_LEVEL && "units" in snap) {
    return {
      kind: "fog",
      level: report.level,
      list: snap.units,
      usualTactic: snap.usualTactic,
      ...bandMean(snap.units),
    };
  }
  return { kind: "fog", level: report.level };
}

/**
 * 원정이 도착해 전투(야전 또는 공성)를 기다리거나, 반란 주둔 전투나 탈환전(T49)을 기다릴 때만 만든다.
 * 아니면 undefined. 주둔 전투가 먼저다(T33).
 */
export function deployView(state: GameState, content: Content): DeployView | undefined {
  const rebellion = state.rebellions[0];
  if (rebellion !== undefined) return rebellionView(state, rebellion.kingdomId, content);
  if (invasionPending(state)) return coalitionView(state, content);
  if (heroesPending(state)) return heroesView(state, content);
  // 원정이 둘이면 선포 순서가 앞선 원정의 전투부터(5단계 T52).
  const exp = battleExpedition(state);
  if (exp === undefined) {
    // 탈환전(T49)은 원정 없이 기다린다. 새 게임에는 원정도 반란도 없다.
    if (state.prologue !== undefined) return prologueView(state, content);
    return vanguardError(state) === undefined ? vanguardView(state, content) : undefined;
  }
  const siege = exp!.phase === "siege";
  const pool = new Set([...exp!.units, ...exp!.reserves]);
  const units = state.player.units.filter((u) => pool.has(u.id));
  const cells: Partial<Record<CellId, string>> = {};
  for (const [cell, id] of Object.entries(exp.formation.cells) as [CellId, string][]) {
    if (pool.has(id)) cells[cell] = id;
  }
  const opts = siege ? siegeOptions(exp!.targetId, content) : undefined;
  return {
    targetKind: exp!.targetKind,
    targetId: exp!.targetId,
    fieldSize: Math.min(SORTIE, pool.size),
    maxReserves: content.balance.substitution.maxReserves,
    ...(opts === undefined ? {} : { siege: { gateHp: opts.gateHp, wall: opts.wall } }),
    pool: units.map((u) => deployUnit(state, u, content, expeditionFoe(exp))),
    formation: { cells, reserves: exp!.reserves.filter((id) => pool.has(id)) },
    generals: activeGenerals(state.player.generals).map((g) => ({
      id: g.id,
      name: g.name,
      ability: generalAbility(g, content),
    })),
    enemy: enemyView(exp!.targetKind === "kingdom" ? state.intel[exp!.targetId] : undefined),
  };
}

/** 주둔 전투 배치: 주둔 부대만, 예비대 없이. 적은 그 속국의 리포트로 보인다. */
function rebellionView(state: GameState, kingdomId: string, content: Content): DeployView {
  const r = state.rebellions[0]!;
  const rebels = rebelFormation(state, kingdomId, content);
  const garrison = new Set(state.territories[kingdomId]?.garrison ?? []);
  const units = state.player.units.filter((u) => garrison.has(u.id));
  const formation =
    r.formation ??
    defaultRebellionFormation(
      state,
      kingdomId,
      classifyTactic(state.player.formation, content),
      content,
    );
  return {
    targetKind: "rebellion",
    targetId: kingdomId,
    fieldSize: Math.min(SORTIE, units.length),
    maxReserves: 0,
    pool: units.map((u) => deployUnit(state, u, content, { kingdomId })),
    formation,
    generals: activeGenerals(state.player.generals).map((g) => ({
      id: g.id,
      name: g.name,
      ability: generalAbility(g, content),
    })),
    enemy: enemyView(state.intel[kingdomId]),
    rebels: {
      units:
        Object.values(rebels.cells).filter((id) => id !== undefined).length +
        rebels.reserves.length,
      unrest: state.territories[kingdomId]?.unrest ?? 0,
    },
  };
}

function sameSeason(a: Clock, b: Clock): boolean {
  return a.year === b.year && a.season === b.season;
}

/**
 * 연합군 방어전 배치(T115): 막으러 나올 수 있는 부대가 후보고, 적은 연합군을 정찰한 리포트로만 보인다.
 * 지난 계절에 찍은 사진은 그사이 가맹국의 부대가 바뀌었을 수 있어 「지금과 다를 수 있다」를 붙인다.
 */
function coalitionView(state: GameState, content: Content): DeployView {
  const c = state.coalition!;
  const units = defenders(state);
  const pool = new Set(units.map((u) => u.id));
  const f = defenseFormation(state, content);
  const { gateHp, wall } = siegeOptions(c.target, content);
  const enemy = enemyView(c.report);
  return {
    targetKind: "coalition",
    targetId: c.target,
    fieldSize: Math.min(SORTIE, units.length),
    maxReserves: content.balance.substitution.maxReserves,
    siege: { gateHp, wall },
    pool: units.map((u) => deployUnit(state, u, content, {})),
    formation: {
      cells: Object.fromEntries(
        Object.entries(f.cells).filter(([, id]) => pool.has(id)),
      ) as FormationState["cells"],
      reserves: f.reserves.filter((id) => pool.has(id)),
    },
    generals: activeGenerals(state.player.generals).map((g) => ({
      id: g.id,
      name: g.name,
      ability: generalAbility(g, content),
    })),
    enemy:
      enemy.kind === "silhouette" && c.report !== undefined
        ? { ...enemy, stale: enemy.stale || !sameSeason(c.report.takenAt, state.clock) }
        : enemy,
    members: [...c.members],
  };
}

/** 용사의 리포트에서 만든 적(T118). 한 사람씩이라 전술과 예비대는 없다. */
function heroEnemy(report: IntelReport | undefined): EnemyView {
  const view = enemyView(report);
  const snap = report?.snapshot;
  if (view.kind === "fog" || snap === undefined || !("cells" in snap)) {
    return { kind: "fog", level: view.level };
  }
  const cells: Partial<Record<CellId, EnemyCell>> = {};
  for (const [cell, c] of Object.entries(snap.cells) as [CellId, { unitName: string }][]) {
    cells[cell] = { ...view.cells[cell]!, hero: c.unitName };
  }
  return { ...view, cells };
}

/** 용사와의 방어전 배치(T117). 용사의 칸은 정찰한 리포트로만 보인다(T118). */
function heroesView(state: GameState, content: Content): DeployView {
  const units = defendersAt(state);
  const f = homeDefense(state, content);
  const { gateHp, wall } = homeSiege(state.player.facilities.wall, content);
  return {
    targetKind: "heroes",
    targetId: KEEP_ID,
    fieldSize: Math.min(SORTIE, units.length),
    maxReserves: content.balance.substitution.maxReserves,
    siege: { gateHp, wall },
    pool: units.map((u) => deployUnit(state, u, content, { heroes: true })),
    formation: { cells: { ...f.cells }, reserves: [...f.reserves] },
    generals: activeGenerals(state.player.generals).map((g) => ({
      id: g.id,
      name: g.name,
      ability: generalAbility(g, content),
    })),
    enemy: heroEnemy(state.heroRaid!.report),
    heroes: heroesComing(state.heroRaid!, content).map((m) => m.id),
  };
}

/**
 * 탈환전 배치(T49): 가진 부대 전부가 후보다. 수비대는 첫 도전부터 칸 배치(등급 3 실루엣)로 보인다(T102).
 * 배치를 배우는 전투라, 우두머리 칸을 알려 주면서 나머지를 가리지 않는다.
 */
function prologueView(state: GameState, content: Content): DeployView {
  const army = content.campaign.prologue.army.units;
  return homeBattleView(state, content, {
    targetKind: "prologue",
    targetId: KEEP_ID,
    fieldSize: prologueFieldSize(state),
    enemy: { ...fixedSilhouette(army), ...bandMean(fixedList(army)) },
  });
}

/**
 * 선발대전 배치(T75): 그 왕국의 리포트를 지금 믿을 등급만큼 쓴다. 다만 서는 군대는 고정 편성이라
 * 왕국 본군의 부대 목록이나 칸은 보이지 않는다.
 * - 등급 0~1: 안개. 등급 2: 부대 목록과 자주 쓰는 전술. 등급 3 이상이거나 한 번 졌으면: 칸 배치.
 */
function vanguardView(state: GameState, content: Content): DeployView {
  const v = content.campaign.vanguard;
  const army = v.army.units;
  const known = enemyView(state.intel[v.kingdom]);
  const seen = (state.vanguard?.attempts ?? 0) > 0 || known.level >= SILHOUETTE_LEVEL;
  return homeBattleView(state, content, {
    targetKind: "vanguard",
    targetId: v.kingdom,
    fieldSize: SORTIE,
    enemy: seen
      ? {
          ...fixedSilhouette(army),
          // 등급 2 미만에서 져서 본 칸에는 연대가 없다.
          ...(known.level >= LIST_LEVEL ? bandMean(fixedList(army)) : {}),
        }
      : known.kind === "fog" && known.usualTactic !== undefined
        ? {
            kind: "fog",
            level: known.level,
            list: fixedList(army),
            usualTactic: known.usualTactic,
            ...bandMean(fixedList(army)),
          }
        : { kind: "fog", level: known.level },
  });
}

type FixedUnits = Content["campaign"]["vanguard"]["army"]["units"];

function fixedSilhouette(army: FixedUnits): EnemyView {
  return {
    kind: "silhouette",
    level: SILHOUETTE_LEVEL,
    cells: Object.fromEntries(
      army.map((u) => [u.cell, { troop: u.troop, hasGeneral: false }]),
    ) as Partial<Record<CellId, { troop: TroopId; hasGeneral: boolean }>>,
    reserveCount: 0,
    stale: false,
  };
}

function fixedList(army: FixedUnits): ReportL2["units"] {
  return army.map((u) => ({
    name: "",
    troop: u.troop,
    cohesionBand: band(u.cohesion, BAND_WIDE),
  }));
}

/** 원정 없이 본거지 편성으로 싸우는 전투의 배치. 가진 부대 전부가 후보다. */
function homeBattleView(
  state: GameState,
  content: Content,
  about: Pick<DeployView, "targetKind" | "targetId" | "fieldSize" | "enemy">,
): DeployView {
  const units = state.player.units;
  const owned = new Set(units.map((u) => u.id));
  const f = state.player.formation;
  const cells: Partial<Record<CellId, string>> = {};
  for (const [cell, id] of Object.entries(f.cells) as [CellId, string][]) {
    if (owned.has(id)) cells[cell] = id;
  }
  return {
    ...about,
    maxReserves: content.balance.substitution.maxReserves,
    pool: units.map((u) => deployUnit(state, u, content)),
    formation: { cells, reserves: f.reserves.filter((id) => owned.has(id)) },
    generals: activeGenerals(state.player.generals).map((g) => ({
      id: g.id,
      name: g.name,
      ability: generalAbility(g, content),
    })),
  };
}
