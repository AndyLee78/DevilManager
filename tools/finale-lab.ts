import { spawn } from "node:child_process";
import { rmSync, writeFileSync } from "node:fs";
import { constants, cpus, setPriority } from "node:os";
import { join, resolve as absolute } from "node:path";
import { loadContent } from "@content/load";
import type { Content } from "@content/schema";
import { finishBattle, simulateBattle } from "@engine/battle/simulate";
import type { ArmyInput, PowerId, TroopId } from "@engine/battle/types";
import { createRng } from "@engine/rng";
import type { TraditionId } from "@content/schema";
import { allianceBlock, allianceOpen, envoys, matches } from "@game/alliance";
import { NO_FAMILY } from "@game/autoFamily";
import { AUTO_HOUSES, type AutoHouse } from "@game/autoHouse";
import { arrangeDefense, arrangeHome, autoSeason, type AutoWarOptions } from "@game/autoplay";
import { defenders, defenseFormation, startDefenseBattle } from "@game/coalition";
import { homeDefense, startHeroBattle } from "@game/heroes";
import { coalitionMuster } from "@game/muster";
import { effectiveAbility } from "@game/autoWorld";
import { awayOnExpedition } from "@game/expeditionRoster";
import { armyFrom, foughtThisSeason } from "@game/expedition";
import { buildError } from "@game/facilities";
import { seasonSettleTotal } from "@game/forecast";
import { setFamilyPolicy, startMoraleBonus } from "@game/family";
import { assignFormation, MIRROR_TACTIC, mirrorFormation, TACTIC_IDS } from "@game/formation";
import { activeGenerals } from "@game/generals";
import { independentKingdoms } from "@game/finale";
import { currentGoal } from "@game/guide";
import { unitsGauge } from "@game/intel";
import { assignRelic } from "@game/relics";
import { currentRank, generalSlots, withRankBonus } from "@game/levels";
import { newGame } from "@game/newGame";
import { autoPrologue } from "@game/prologue";
import { serializeGame } from "@game/save";
import { applyDecision } from "@game/season";
import type {
  EndingKind,
  FormationState,
  BonusKind,
  GameState,
  KingdomState,
  LineageId,
  RankId,
  UnitState,
} from "@game/types";
import { statsFromAbility, unitAbility } from "@game/units";
import { awakeTraditions } from "@game/traditions";
import { garrisonOf } from "@game/vassal";
import { armedUnits, forgeCost, forgeError, forgeGear, gearStep } from "@game/workshop";
import { powerSlots, setPowers, unlockedPowers } from "@game/powers";
import {
  deceiveCell,
  fightOut,
  POWER_USES,
  powerOrders,
  type PowerUseStyle,
} from "./power-policy.ts";

/**
 * 최종전 측정(작업 지시서-최종전 T106). 같은 시드의 새 게임을 싸우는 방법마다 40년씩 돌린다.
 *
 *   pnpm finale-lab [--n 24] [--years 40] [--seed 1] [--jobs 6] [--dare 0] [--train potential] [--troops mixed] [--only fixed,confirm]
 *                   [--keep vassal|ruin|mixed] [--guard strong] [--coalition off] [--wall 20] [--brief 1] [--saves 폴더]
 *                   [--power timed|first] [--load shadowVeil,dreadCry,dominion,bloodPact]
 *                   [--gear most|archer|even] [--spare 100] [--relics on] [--pairs off] [--house keep|ally|puppet] [--house-spare 100] [--bonus on]
 *
 * - 방법: fixed 늘 방벽 / advice 등급 2 조언(추천 배치) / confirm 확인 정찰 뒤 등급 3 배치에 맞춤.
 * - keep: 점령한 나라를 vassal 속국으로(기본), ruin 멸망으로, mixed 둘 중 적은 쪽으로 둔다(세 엔딩 확인, T110).
 * - guard strong: 속국마다 왕국군보다 센 부대 하나를 주둔시킨다. 없으면 약한 부대 둘(기본).
 * - 연합군(T116): 방어전도 같은 방법으로 치른다. 1은 정찰 없이 방벽, 2는 정찰대와 추천 배치, 3은 정찰 강행과 맞춤.
 *   「같은 군대」는 방어전마다 같은 부대로 세 방법의 배치를 12번씩 싸워 본 승률이다. 방법 3의 판에서만 잰다.
 *   coalition off는 연합군이 없는 세계다. 연합군이 엔딩을 얼마나 늦추는지 견줄 때 쓴다.
 * - 용사(T119): 연합군처럼 같은 방법으로 막는다. 용사가 없는 세계는 --set threat.hero.at=999 로 견준다.
 * - wall: 위협도가 연합군 문턱을 넘으면 본거지 성벽을 이 수치까지 쌓는다. 없으면 쌓지 않는다.
 * - brief: 엔딩에서 멈추고 맞대결을 재지 않는다. 연차별 표는 나오지 않는다. 많은 판을 짧게 잴 때 쓴다.
 * - power: 플레이어가 권능을 쓴다(T123, tools/power-policy.ts). 없으면 쓰지 않는다. load는 장전할 순서다.
 *   열린 것 가운데 앞에서부터 칸을 채운다. 위협도, 연대, 봉인도 게임 그대로 매긴다. 게임의 자동 진행에는 없다.
 * - lineage: 출신(T127). power와 함께 쓰면 그 출신의 권능을 먼저 장전한다. 「기만」의 칸은 first면 질 것 같은 첫 결투,
 *   나머지는 칸마다 싸워 보고 고른다. 없으면 잿불이고 출신 권능은 장전하지 않는다(T123의 표와 같다).
 * - traditions off: 전통을 얻되 효과가 없는 세계다(T127). 「있을 때」와 견준다.
 * - gear: 공방을 짓고 병종 장비를 벼린다(T130). most 부대가 많은 병종을 갈 수 있는 끝까지, archer 늘 궁대부터,
 *   even 단이 낮은 병종부터. 부대가 없는 병종은 벼리지 않는다. 다음 정산을 치르고도 가문에 쓸 공물이 남을 때만 쓴다.
 *   공방은 다른 시설처럼 큰 결정과 공사 자리를 쓴다. 게임의 자동 진행은 벼리지 않는다. 없으면 벼리지 않는다.
 * - spare: 벼릴 때 가문에 쓸 몫 대신 남길 공물(T133). 없으면 가문에 쓸 몫이다.
 * - relics on: 얻은 유물을 계절마다 가장 센 부대부터 하나씩 붙인다(T133). 게임의 자동 진행은 붙이지 않는다.
 * - bonus: 광고의 덤을 늘 받는다(T153). 없으면 한 번도 받지 않는다.
 * - house: 왕자와 동맹의 방침(T150, autoHouse.ts). keep 곁에 둔다, ally 보내서 동맹, puppet 괴뢰까지.
 * - house-spare: 새 왕자를 교섭하기 전에 남길 공물(T150). 없으면 살피지 않는다.
 *   셋 다 군주와 혈통이 같은 왕자를 먼저 설득하고 해마다 시련 던전에 간다. 없으면 셋 다 하지 않는다.
 * - pairs off: 방어전마다 세 방법을 견주는 모의 전투를 건너뛴다. 판의 흐름은 같다(따로 갈라 낸 난수를 쓴다).
 * - set: 표를 만들 때 campaign.json의 값을 잠깐 바꾼다(coalition.breakChance=1,threat.coalition.at=50). 파일은 그대로다.
 * - saves: 첫 강국 전투와 최종전이 난 계절의 첫머리를 저장 파일로 남긴다(화면에서 이어 확인할 때).
 * - 셋 다 병영 위주, 평의회 따름, 망명 장군 영입, 구애85·교육 집중이다.
 * - follow on: 목표 줄이 권하는 중견국을 칠 수 있으면 먼저 친다(T164). 없으면 가장 약한 나라부터 친다.
 * - cut: 지도에서 길 하나를 뺀다(home-meridan). 길이 없던 때와 견준다. 파일은 그대로다.
 * - dare: 리포트의 왕국 전력 눈금이 내 출전 전력 눈금보다 이만큼 높은 곳까지 친다.
 * - 살림: 공물이 모자라면 가문의 선물과 행사를 쉰다. 빚이 있으면 전쟁을 쉰다. 진 왕국은 1년 쉬었다 다시 친다.
 * - train: potential은 상한이 높은 새 부대부터, weak는 능력이 낮은 부대부터(세월 넘기기의 기본) 훈련한다.
 * - 마지막 한 곳은 마왕이 되기 전에는 칠 수 없다(기획서 21장, T107의 규칙).
 * - 맞대결: 연차마다 지금 출전 편성으로 강국의 그때 편성과 야전만 치러 본다. 게임에는 영향이 없다.
 *   「방벽」은 방벽 그대로, 「맞춤」은 적의 실제 칸에 모의 전투로 고른 배치다(사람이 낼 수 있는 위쪽 끝).
 * 계수는 바꾸지 않는다. 결과와 권하는 값은 docs/질문.md에 적는다.
 */

const METHODS = ["fixed", "advice", "confirm"] as const;
type Method = (typeof METHODS)[number];
const KEEPS = ["vassal", "ruin", "mixed"] as const;
type Keep = (typeof KEEPS)[number];
const GEARS = ["most", "archer", "even"] as const;
type Gear = (typeof GEARS)[number];
const LABEL: Record<Method, string> = {
  fixed: "1 늘 방벽",
  advice: "2 등급 2 조언",
  confirm: "3 등급 3 맞춤",
};
const MARKS = [10, 20, 30, 40] as const;
const RANKS: readonly RankId[] = ["fiend", "demon", "archdemon", "greatDemon", "overlord"];
const SEASONS_PER_YEAR = 4;
const PROLOGUE_TRIES = 20;
const SORTIE = 11;
/** 같은 부대로 싸워 본 힘의 순서(T123, tools/power-lab.ts). */
const LOAD_ORDER: PowerId[] = ["shadowVeil", "dreadCry", "dominion", "bloodPact"];
const ORIGIN_POWER: Record<LineageId, PowerId> = {
  ember: "fireRain",
  ironhorn: "ironWall",
  shadow: "deception",
  windmane: "gale",
};
/** 기만의 칸을 고를 때 칸마다 싸워 보는 수. 한 판에 전투가 많아 power-lab보다 적다. */
const DECEIVE_SIMS = 12;
const TRADITIONS: readonly TraditionId[] = [
  "firstBlood",
  "underWalls",
  "unbroken",
  "heroHunter",
  "threeGuards",
  "oldFlag",
  "grudge",
  "vengeance",
];
/** 자식 프로세스 하나가 맡는 시드 수. */
const CHUNK = 4;
/** 사람 흉내. 공물이 이보다 적으면 가문에 쓰지 않는다. */
const FAMILY_MIN = 100;
/** 진 왕국을 다시 칠 때까지 쉬는 계절 수. */
const REST_AFTER_LOSS = 4;
/** 맞대결에서 배치 하나를 고를 때와 승률을 잴 때의 모의 전투 수. */
const PICK_SIMS = 8;
const DUEL_SIMS = 12;

interface Options {
  n: number;
  years: number;
  seed: number;
  jobs: number;
  dare: number;
  /** 훈련할 부대를 고르는 법(autoplay의 AutoWarOptions.train). */
  train: "weak" | "potential";
  /** mixed는 병종을 섞어 창설, common은 가장 많은 병종만(T60의 방침). */
  troops: "mixed" | "common";
  only: Method[];
  keep: Keep;
  /** 속국마다 왕국군보다 센 부대 하나를 둔다(autoWorld의 guard). */
  strong: boolean;
  /** 연합군이 오는가. */
  coalition: boolean;
  /** 위협도가 오르면 쌓아 둘 본거지 성벽(T119). 0이면 쌓지 않는다. */
  wall: number;
  /** 엔딩에서 멈추고 맞대결을 재지 않는다. */
  brief: boolean;
  /** 권능을 쓰는 방법과 장전할 순서(T123). */
  power?: PowerUseStyle;
  load: PowerId[];
  lineage?: LineageId;
  /** 장비를 벼리는 차례(T130). */
  gear?: Gear;
  /** 벼리고 남길 공물(T133). */
  spare: number;
  /** 유물을 부대에 붙이는가(T133). */
  relics: boolean;
  /** 왕자와 동맹의 방침(T150). */
  house?: AutoHouse;
  houseSpare: number;
  /** 덤을 늘 받는가(T153). */
  bonus: boolean;
  /** 방어전마다 세 방법을 견주는가. */
  pairs: boolean;
  /** 목표 줄이 권하는 중견국을 먼저 치는가(T164). */
  follow: boolean;
  /** 지도에서 뺄 길(T164). */
  cut?: string;
  /** 전통의 효과가 있는가(T127). */
  traditions: boolean;
  /** campaign.json에서 이번 측정에만 바꿀 값. */
  set?: string;
  saves?: string;
  /** 계절마다 살림과 전투를 적는다(--worker 방법:시드 --trace 1). */
  trace: boolean;
  worker?: string;
}

/** 한 군대의 속사정: 평균 능력, 연대, 유효 능력. */
interface Force {
  ability: number;
  cohesion: number;
  power: number;
}

interface Mark {
  independent: number;
  mine: Force;
  major: Force;
  slots: number;
  generals: number;
  units: number;
  training: number;
  barracks: number;
  /** 맞대결 [이긴 수, 치른 수]. 독립한 강국마다. */
  duelFixed: [number, number];
  duelBest: [number, number];
  /** 지금 부대를 상한까지 키우고 연대를 가득 채웠을 때의 맞춤 배치. */
  duelPeak: [number, number];
}

/** 연합 하나의 일생. */
interface League {
  /** 결성한 연차와 그때의 등급, 영지 수, 위협도. */
  year: number;
  rank: RankId;
  lands: number;
  threat: number;
  members: number;
  /** 선전포고한 해의 수. */
  wars: number;
  /** 끝난 연차와 까닭. 40년이 끝날 때까지 남았으면 없다. */
  end?: { year: number; why: "beaten" | "conquered" | "took" | "noLand" | "ending" };
}

/** 방어전 하나. */
interface Defense {
  year: number;
  won: boolean;
  /** 막으러 나온 출전 부대 수와 원정에 나가 있던 부대 수. */
  fielded: number;
  away: number;
  /** 싸운 때에 믿을 수 있던 연합군 정보 등급. */
  level: number;
  mine: Force;
  theirs: Force;
  tactic: string;
  /** 같은 군대로 세 방법의 배치를 싸워 본 이긴 수(방법 3의 판에서만). */
  paired?: Record<Method, number>;
}

/** 용사와의 방어전 하나(T119). */
interface HeroFight {
  year: number;
  won: boolean;
  heroes: number;
  wall: number;
  /** 용사와 겹친 채 싸운 칸 수. */
  overlap: number;
  level: number;
  mine: Force;
  /** 방법마다 같은 군대로 싸워 본 이긴 수(방법 3의 판에서만). */
  paired?: Record<Method, number>;
}

/** 왕자 장군, 각성, 동맹, 괴뢰 왕조가 처음 생긴 연차와 수(T150). */
interface HouseLog {
  /** 왕자 장군이 처음 든 연차와, 우리 군에 든 왕자의 수. */
  princeAt?: number;
  princes: number;
  /** 혈통이 깨어난 장군의 수(왕자, 자식)와 첫 연차, 깨어난 채 태어난 아이. */
  awakened: number;
  awakenedAt?: number;
  bornAwake: number;
  /** 최종전 때 부대를 이끌던 각성 장군과 왕자 장군. */
  finaleAwake?: number;
  finalePrinces?: number;
  /** 시련 던전 [이긴 수, 싸운 수]. */
  trials: [number, number];
  /** 정찰과 예물만 있으면 외교 혼인을 할 수 있던 첫 연차(Q-094)와 맺은 연차들. */
  ableAt?: number;
  allied: number[];
  /** 등급이 열린 첫 계절의 위협도와 영지 수. */
  opened?: { year: number; threat: number; lands: number };
  /** 등급이 열린 뒤 맺지 않은 계절 가운데 [모두, 위협도에 막힘, 응할 나라 없음, 보낼 사람 없음]. 앞의 까닭부터 센다. */
  shut: [number, number, number, number];
  broken: number[];
  puppetAt?: number;
  puppetLostAt?: number;
}

interface Game {
  /** 엔딩까지 공물이 0보다 적은 채 끝난 계절 수. */
  debtSeasons: number;
  /** 처음 빚으로 끝난 연차. */
  debtAt?: number;
  /** 공방이 선 연차, 병종마다 단이 끝난 연차, 가진 병종을 모두 끝 단까지 갖춘 연차(T130). */
  workshopAt?: number;
  gearAt: Partial<Record<TroopId, number[]>>;
  gearFull?: number;
  /** 엔딩 때 갖춘 단과 갖출 수 있는 단(가진 병종마다). */
  gearEnd: [number, number];
  /** 공방과 벼리기에 쓴 공물. */
  gearSpent: number;
  /** 권능마다 쓴 전투의 수와, 권능을 쓸 수 있었던 전투의 수(T123). */
  powers: Partial<Record<PowerId, number>>;
  powerBattles: number;
  heroFights: HeroFight[];
  /** 엔딩(또는 끝)까지 우리 군에 있던 부대의 수(용병 뺌)와, 전통마다 얻은 부대와 그 연차(T127). */
  unitsEver: number;
  earned: Partial<Record<TraditionId, number[]>>;
  /** 마지막 출전 부대 가운데 전통마다 가진 부대와 깨어 있는 부대. */
  lastSortie: { units: number; has: Partial<Record<TraditionId, [number, number]>> };
  /** 용사가 온다는 소식이 들린 해의 수, 쓰러진 용사, 싸우지 못하고 진 수. */
  heroRaids: number;
  heroesFallen: number;
  heroesUnfought: number;
  /** 유물마다 얻은 연차와, 유물을 하나라도 지니고 싸운 최종전(T133). */
  relicAt: number[];
  relicFinale: boolean;
  /** 왕자와 동맹(T150). 모두 엔딩까지 센다. */
  house: HouseLog;
  /** 엔딩까지 받은 덤(T153): [수, 공물]. */
  bonus: Record<BonusKind, [number, number]>;
  leagues: League[];
  defenses: Defense[];
  /** 싸우지 않고 잃은 침공. */
  unfought: number;
  method: Method;
  seed: number;
  ranks: Partial<Record<RankId, number>>;
  marks: Record<number, Mark>;
  /** 강국 야전과 공성 [연차, 이김]. */
  field: [number, number][];
  siege: [number, number][];
  /** 마지막 한 곳만 남은 연차. */
  lastYear?: number;
  /** 마지막 왕국에 한 첫 도전: 야전, (이겼으면) 공성. */
  finale?: { year: number; id: string; field: boolean; siege?: boolean };
  /** 열두 나라를 모두 차지한 연차. */
  done?: number;
  threatMax: number;
  ending?: { kind: EndingKind; year: number };
  /** 마지막 해의 저장 글자 크기(바이트, UTF-8). */
  saveBytes: number;
  ms: number;
}

function parseArgs(argv: string[]): Options {
  const get = (k: string): string | undefined => {
    const i = argv.indexOf(k);
    return i < 0 ? undefined : argv[i + 1];
  };
  const only = get("--only")?.split(",") as Method[] | undefined;
  const worker = get("--worker");
  const saves = get("--saves");
  const set = get("--set");
  const cut = get("--cut");
  const power = POWER_USES.find((p) => p === get("--power"));
  const gear = GEARS.find((x) => x === get("--gear"));
  const house = AUTO_HOUSES.find((x) => x === get("--house"));
  const lineage = (Object.keys(ORIGIN_POWER) as LineageId[]).find((l) => l === get("--lineage"));
  return {
    n: Number(get("--n") ?? 24),
    years: Number(get("--years") ?? 40),
    seed: Number(get("--seed") ?? 1),
    jobs: Number(get("--jobs") ?? Math.max(1, Math.min(6, cpus().length - 2))),
    dare: Number(get("--dare") ?? 0),
    train: get("--train") === "weak" ? "weak" : "potential",
    troops: get("--troops") === "common" ? "common" : "mixed",
    only: only ?? [...METHODS],
    keep: KEEPS.find((k) => k === get("--keep")) ?? "vassal",
    strong: get("--guard") === "strong",
    coalition: get("--coalition") !== "off",
    wall: Number(get("--wall") ?? 0),
    brief: get("--brief") !== undefined,
    ...(saves === undefined ? {} : { saves }),
    ...(set === undefined ? {} : { set }),
    trace: get("--trace") !== undefined,
    ...(power === undefined ? {} : { power }),
    load: (get("--load")?.split(",") as PowerId[] | undefined) ?? [
      ...(lineage === undefined ? [] : [ORIGIN_POWER[lineage]]),
      ...LOAD_ORDER,
    ],
    ...(lineage === undefined ? {} : { lineage }),
    ...(gear === undefined ? {} : { gear }),
    ...(house === undefined ? {} : { house }),
    houseSpare: Number(get("--house-spare") ?? 0),
    bonus: get("--bonus") === "on",
    spare: Number(get("--spare") ?? FAMILY_MIN),
    relics: get("--relics") === "on",
    pairs: get("--pairs") !== "off",
    follow: get("--follow") === "on",
    ...(cut === undefined ? {} : { cut }),
    traditions: get("--traditions") !== "off",
    ...(worker === undefined ? {} : { worker }),
  };
}

function average(xs: readonly number[]): number {
  return xs.length === 0 ? NaN : xs.reduce((a, b) => a + b, 0) / xs.length;
}

function force(units: readonly UnitState[], content: Content): Force {
  return {
    ability: average(units.map((u) => unitAbility(u, content))),
    cohesion: average(units.map((u) => u.cohesion)),
    power: average(units.map((u) => effectiveAbility(u, content))),
  };
}

/** 주둔·원정이 아닌 부대 중 가장 센 순서. */
function freeUnits(state: GameState, content: Content): UnitState[] {
  return state.player.units
    .filter((u) => garrisonOf(state, u.id) === undefined && !awayOnExpedition(state, u.id))
    .sort((a, b) => effectiveAbility(b, content) - effectiveAbility(a, content));
}

function fielded(k: KingdomState): UnitState[] {
  const ids = new Set(Object.values(k.formation.cells));
  return k.units.filter((u) => ids.has(u.id));
}

function kingdomArmy(k: KingdomState, content: Content): ArmyInput {
  return armyFrom(k.units, k.generals, k.formation, undefined, k.formation.reserves, content);
}

/** 지금 출전 편성으로 그 왕국과 야전을 치러 본다. state는 바꾸지 않는다. */
function duels(
  state: GameState,
  id: string,
  content: Content,
): { fixed: number; best: number; peak: number } | undefined {
  const pool = sortie(state);
  if (pool.length < SORTIE) return undefined;
  const ids = new Set(state.player.units.map((u) => u.id));
  const enemy = kingdomArmy(state.kingdoms[id]!, content);
  const bonus = startMoraleBonus(state, currentRank(state, content).moraleBonus, content);
  const base = createRng(state.rngState);
  const wins = (bare: readonly UnitState[], f: FormationState, n: number, tag: string): number => {
    const units = armedUnits({ ...state, player: { ...state.player, units: [...bare] } }, content);
    const a = withRankBonus(
      armyFrom(units, state.player.generals, f, ids, f.reserves, content),
      bonus,
    );
    let w = 0;
    for (let i = 0; i < n; i += 1) {
      const r = simulateBattle(
        { a, b: enemy, recordEvents: false },
        content,
        base.fork(`finale:${id}:${tag}:${i}`),
      );
      if (r.winner === "a") w += 1;
    }
    return w;
  };
  const best = (units: readonly UnitState[], tag: string): number => {
    const list = TACTIC_IDS.flatMap((t) => {
      const f = assignFormation(units, t, content);
      return MIRROR_TACTIC[t] === undefined ? [f, mirrorFormation(f)] : [f];
    });
    const scored = list.map((f, i) => ({ f, w: wins(units, f, PICK_SIMS, `${tag}pick${i}`) }));
    return wins(units, scored.reduce((p, q) => (q.w > p.w ? q : p)).f, DUEL_SIMS, tag);
  };
  return {
    fixed: wins(pool, assignFormation(pool, "bulwark", content), DUEL_SIMS, "fixed"),
    best: best(pool, "best"),
    peak: best(peakUnits(state, content), "peak"),
  };
}

/** 맞대결에 세울 부대: 지금 출전 편성과 예비대(병종 구성을 지킨다). 모자라면 빈 목록. */
function sortie(state: GameState): UnitState[] {
  const f = state.player.formation;
  const ids = new Set([...Object.values(f.cells), ...f.reserves]);
  return state.player.units.filter((u) => ids.has(u.id));
}

/** 같은 병종에서 상한이 가장 높은 부대로 바꾸고, 상한까지 키워 연대를 채운 모습(측정에만 쓴다). */
function peakUnits(state: GameState, content: Content): UnitState[] {
  const pool = freeUnits(state, content).sort(
    (a, b) => b.foundStat - a.foundStat || a.id.localeCompare(b.id),
  );
  return sortie(state).map((old) => {
    const i = pool.findIndex((u) => u.troop === old.troop);
    const u = i < 0 ? old : pool.splice(i, 1)[0]!;
    return {
      ...u,
      cohesion: 100,
      stats: statsFromAbility(u.troop, u.foundStat + content.campaign.growth.capOverFound, content),
    };
  });
}

/** 돈이 없으면 가문의 선물과 행사를 끈다(한 번 켜면 계절마다 나간다). */
function thrift(state: GameState): GameState {
  if (state.tribute >= FAMILY_MIN) return state;
  let next = state;
  for (const m of state.family) {
    if (m.policy?.gift !== true && m.policy?.event !== true) continue;
    const r = setFamilyPolicy(next, m.id, { gift: false, event: false });
    if (r.ok) next = r.state;
  }
  return next;
}

function takeMark(state: GameState, content: Content): Mark {
  const alive = new Set(independentKingdoms(state, content));
  const majors = content.kingdoms.filter((k) => k.size === "major" && alive.has(k.id));
  const cells = new Set(Object.values(state.player.formation.cells));
  const mark: Mark = {
    independent: alive.size,
    mine: force(
      sortie(state).filter((u) => cells.has(u.id)),
      content,
    ),
    major: force(
      majors.flatMap((k) => fielded(state.kingdoms[k.id]!)),
      content,
    ),
    slots: generalSlots(state, content),
    generals: activeGenerals(state.player.generals).length,
    units: state.player.units.length,
    training: state.player.facilities.training,
    barracks: state.player.facilities.barracks,
    duelFixed: [0, 0],
    duelBest: [0, 0],
    duelPeak: [0, 0],
  };
  for (const k of majors) {
    const d = duels(state, k.id, content);
    if (d === undefined) continue;
    mark.duelFixed = [mark.duelFixed[0] + d.fixed, mark.duelFixed[1] + DUEL_SIMS];
    mark.duelBest = [mark.duelBest[0] + d.best, mark.duelBest[1] + DUEL_SIMS];
    mark.duelPeak = [mark.duelPeak[0] + d.peak, mark.duelPeak[1] + DUEL_SIMS];
  }
  return mark;
}

/** 싸우기 직전의 방어전을 적는다. 승패는 싸운 뒤에 채운다. state는 바꾸지 않는다. */
function inspectDefense(
  state: GameState,
  year: number,
  method: Method,
  content: Content,
  pairs: boolean,
  power?: PowerUseStyle,
): Defense {
  const c = state.coalition!;
  const pick = (units: readonly UnitState[], f: FormationState) => {
    const ids = new Set(Object.values(f.cells));
    return units.filter((u) => ids.has(u.id));
  };
  const f = defenseFormation(state, content);
  const m = coalitionMuster(state, c, content);
  const mine = pick(state.player.units, f);
  const base = createRng(state.rngState);
  const wins = (as: Method): number => {
    let seen = structuredClone(state);
    // 조언은 등급 2까지만 아는 것으로 견준다.
    const report = seen.coalition!.report;
    if (as === "advice" && report !== undefined && report.level > 2) report.level = 2;
    delete seen.coalition!.formation;
    seen = arrangeDefense(seen, as, content);
    let w = 0;
    for (let i = 0; i < DUEL_SIMS; i += 1) {
      seen.rngState = base.fork(`pair:${i}`).getState();
      const session = startDefenseBattle(seen, content, { recordEvents: false });
      fightOut(session, "a", power);
      if (finishBattle(session).winner === "a") w += 1;
    }
    return w;
  };
  return {
    year,
    won: false,
    fielded: mine.length,
    away: state.player.units.length - defenders(state).length,
    level: c.report?.level ?? 0,
    mine: force(mine, content),
    theirs: force(pick(m.units, m.formation), content),
    tactic: c.tactic,
    ...(pairs && method === "confirm"
      ? { paired: { fixed: wins("fixed"), advice: wins("advice"), confirm: wins("confirm") } }
      : {}),
  };
}

/** 싸우기 직전의 용사 방어전을 적는다. state는 바꾸지 않는다. */
function inspectHeroes(
  state: GameState,
  year: number,
  method: Method,
  content: Content,
  pairs: boolean,
  power?: PowerUseStyle,
): HeroFight {
  const raid = state.heroRaid!;
  const { cells } = homeDefense(state, content);
  const ids = new Set(Object.values(cells));
  const base = createRng(state.rngState);
  const wins = (as: Method): number => {
    let seen = structuredClone(state);
    const report = seen.heroRaid!.report;
    if (as === "advice" && report !== undefined && report.level > 2) report.level = 2;
    delete seen.heroRaid!.formation;
    seen = arrangeHome(seen, as, content);
    let w = 0;
    for (let i = 0; i < DUEL_SIMS; i += 1) {
      seen.rngState = base.fork(`pair:${i}`).getState();
      const session = startHeroBattle(seen, content, { recordEvents: false });
      fightOut(session, "a", power);
      if (finishBattle(session).winner === "a") w += 1;
    }
    return w;
  };
  return {
    year,
    won: false,
    heroes: Object.keys(raid.cells).length,
    wall: state.player.facilities.wall,
    overlap: Object.keys(raid.cells).filter((c) => c in cells).length,
    level: raid.report?.level ?? 0,
    mine: force(
      state.player.units.filter((u) => ids.has(u.id)),
      content,
    ),
    ...(pairs && method === "confirm"
      ? { paired: { fixed: wins("fixed"), advice: wins("advice"), confirm: wins("confirm") } }
      : {}),
  };
}

/** 한 계절 동안 연합이 생기고, 다시 선전포고하고, 끝난 것을 적는다. */
function trackLeague(g: Game, before: GameState, after: GameState, year: number): void {
  const was = before.coalition;
  const now = after.coalition;
  const last = g.leagues.at(-1);
  // 땅을 빼앗은 연합은 그 자리에서 흩어진다(Q-058). 겨울에 흩어지고 같은 계절 끝의 봄에 새 연합이 생기면
  // 앞뒤 상태에 모두 연합이 있으므로, 땅을 잃었는지로 가른다.
  const took =
    was !== undefined &&
    was.phase !== "fought" &&
    before.territories[was.target] !== undefined &&
    after.territories[was.target] === undefined &&
    // 반란으로 잃은 땅은 연합이 그대로 남는다.
    now?.declaredAt.year !== was.declaredAt.year;
  if (took && was.phase === "declared") g.unfought += 1;
  if (
    was !== undefined &&
    last !== undefined &&
    last.end === undefined &&
    (now === undefined || took)
  ) {
    const beaten = was.beaten === true || g.defenses.at(-1)?.won === true;
    const why =
      after.ending !== undefined
        ? "ending"
        : was.members.some((id) => after.territories[id] !== undefined)
          ? "conquered"
          : took
            ? "took"
            : beaten
              ? "beaten"
              : "noLand";
    last.end = { year, why };
  }
  if (now === undefined) return;
  if (was === undefined || took) {
    g.leagues.push({
      year,
      rank: after.lord.rank,
      lands: Object.keys(after.territories).length,
      threat: after.lord.threat,
      members: now.members.length,
      wars: 1,
    });
  } else if (was.declaredAt.year !== now.declaredAt.year) {
    last!.wars += 1;
  }
}

/** 열린 권능 가운데 순서가 앞선 것으로 칸을 채운다. */
function load(state: GameState, order: readonly PowerId[], content: Content): GameState {
  const open = unlockedPowers(state, content);
  const pick = order.filter((p) => open.includes(p)).slice(0, powerSlots(state, content));
  const r = setPowers(state, pick, content);
  return r.ok ? r.state : state;
}

/** 유물을 얻은 차례대로 가장 센 부대부터 붙인다. 원정에 나간 부대와 용병은 뺀다. */
function giveRelics(state: GameState, content: Content): GameState {
  const units = freeUnits(state, content).filter((u) => u.mercenary === undefined);
  return (state.player.relics ?? []).reduce((s, relic, i) => {
    const unit = units[i];
    if (unit === undefined) return s;
    const r = assignRelic(s, relic, unit.id);
    return r.ok ? r.state : s;
  }, state);
}

/** 공방을 짓고 장비를 벼린다. 다음 정산의 적자와 keep만큼은 남긴다(기본은 가문에 쓸 몫). */
function forge(state: GameState, how: Gear, keep: number, content: Content): GameState {
  const spare = state.tribute - keep - Math.max(0, -seasonSettleTotal(state, content));
  if (state.player.workshop === undefined) {
    const { workshop } = content.campaign;
    if (spare < workshop.cost || buildError(state, "workshop", content) !== undefined) return state;
    const r = applyDecision(state, { kind: "build", facility: "workshop" }, content);
    return r.ok ? r.state : state;
  }
  const count = (t: TroopId) => state.player.units.filter((u) => u.troop === t).length;
  const troop = content.troops
    .map((t) => t.id)
    // 공물 말고 다른 까닭으로 못 벼리면 다음 병종을 본다. 공물이 모자라면 그 병종을 기다린다.
    .filter((t) => count(t) > 0)
    .filter((t) => [undefined, "notEnoughTribute"].includes(forgeError(state, t, content)))
    .sort(
      (a, b) =>
        (how === "even" ? gearStep(state, a) - gearStep(state, b) : 0) ||
        (how === "archer" ? Number(b === "archer") - Number(a === "archer") : 0) ||
        count(b) - count(a) ||
        a.localeCompare(b),
    )[0];
  if (troop === undefined || spare < forgeCost(state, troop, content)!) return state;
  const r = forgeGear(state, troop, content);
  return r.ok ? r.state : state;
}

/** 이번 계절에 끝난 장비를 적는다. 엔딩 뒤는 적지 않는다. */
function trackGear(g: Game, state: GameState, year: number, content: Content): void {
  if (state.tribute < 0) {
    g.debtSeasons += 1;
    g.debtAt ??= year;
  }
  if (state.player.workshop === undefined) return;
  g.workshopAt ??= year;
  const max = content.campaign.workshop.steps.length;
  const has = new Set(state.player.units.map((u) => u.troop));
  g.gearEnd = [0, 0];
  for (const { id } of content.troops) {
    const step = gearStep(state, id);
    const at = (g.gearAt[id] ??= []);
    while (at.length < step) at.push(year);
    if (!has.has(id)) continue;
    g.gearEnd = [g.gearEnd[0] + step, g.gearEnd[1] + max];
  }
  if (g.gearEnd[0] === g.gearEnd[1]) g.gearFull ??= year;
}

/** 한 계절 동안 왕자, 각성, 동맹, 괴뢰 왕조에 생긴 일을 적는다(T150). */
function trackHouse(
  g: Game,
  before: GameState,
  after: GameState,
  battles: readonly { targetId: string; won: boolean }[],
  met: { princes: Set<string>; awake: Set<string>; born: Set<string> },
  year: number,
  content: Content,
): void {
  const h = g.house;
  for (const x of after.player.generals) {
    if (x.origin === "prince") met.princes.add(x.id);
    if (x.bloodTrait !== undefined) met.awake.add(x.id);
  }
  for (const c of after.children ?? []) if (c.bloodTrait !== undefined) met.born.add(c.id);
  h.princes = met.princes.size;
  h.awakened = met.awake.size;
  h.bornAwake = met.born.size;
  if (h.princes > 0) h.princeAt ??= year;
  if (h.awakened > 0) h.awakenedAt ??= year;
  const trial = content.dungeons.find((d) => d.kind === "trial")?.id;
  for (const b of battles) {
    if (b.targetId === trial) h.trials = [h.trials[0] + (b.won ? 1 : 0), h.trials[1] + 1];
  }
  // 정찰과 예물은 사람이 마음먹으면 채우므로 뺀다(T148의 측정과 같다). 이미 맺었으면 할 수 있던 것이다.
  if (allianceOpen(after, content)) {
    h.opened ??= {
      year,
      threat: after.lord.threat,
      lands: Object.keys(after.territories).length,
    };
    const willing = Object.keys(after.kingdoms).filter((id) =>
      [undefined, "courtshipIntel", "notEnoughTribute"].includes(allianceBlock(after, id, content)),
    );
    const able = willing.some((id) =>
      envoys(after, id, content).some(
        (e) => e.block === undefined && matches(after, id, e.general).length > 0,
      ),
    );
    if (able || after.alliance !== undefined) h.ableAt ??= year;
    if (after.alliance === undefined) {
      h.shut[0] += 1;
      if (after.lord.threat >= content.campaign.alliance.threatBelow) h.shut[1] += 1;
      else if (willing.length === 0) h.shut[2] += 1;
      else if (!able) h.shut[3] += 1;
    }
  }
  const same = (a?: GameState["alliance"], b?: GameState["alliance"]) =>
    a?.kingdomId === b?.kingdomId && a?.person.id === b?.person.id;
  if (after.alliance !== undefined && !same(before.alliance, after.alliance)) h.allied.push(year);
  if (before.alliance !== undefined && !same(before.alliance, after.alliance)) h.broken.push(year);
  const puppet = (s: GameState) => Object.values(s.territories).some((t) => t.king !== undefined);
  if (puppet(after)) h.puppetAt ??= year;
  if (puppet(before) && !puppet(after)) h.puppetLostAt ??= year;
}

/** 이번 계절에 쓸 점령 방침. mixed는 멸망과 속국 중 적은 쪽을 고른다. */
function keepPolicy(state: GameState, keep: Keep): "conquestVassal" | "conquestRuin" {
  if (keep !== "mixed") return keep === "ruin" ? "conquestRuin" : "conquestVassal";
  const all = Object.values(state.territories);
  const ruined = all.filter((t) => t.status === "ruined").length;
  return ruined * 2 < all.length ? "conquestRuin" : "conquestVassal";
}

/** 연대기에서 전통마다 얻은 부대를 센다. 같은 부대가 두 왕국에 얻은 원한은 한 번이다. */
function takeTraditions(g: Game, state: GameState, units: number, content: Content): void {
  g.unitsEver = units;
  const got = new Map<TraditionId, Map<number, number>>();
  for (const e of state.chronicle.events) {
    const id = e.kind === "firstWin" ? "firstBlood" : e.tradition;
    if (id === undefined) continue;
    const of = got.get(id) ?? new Map<number, number>();
    got.set(id, of);
    for (const no of e.units ?? []) if (!of.has(no)) of.set(no, e.when.year);
  }
  for (const [id, of] of got) g.earned[id] = [...of.values()];
  const cells = new Set(Object.values(state.player.formation.cells));
  for (const u of state.player.units.filter((x) => cells.has(x.id))) {
    g.lastSortie.units += 1;
    const awake = new Set(awakeTraditions(u, content).map((x) => x.id));
    for (const id of new Set((u.traditions ?? []).map((x) => x.id))) {
      const [has, up] = g.lastSortie.has[id] ?? [0, 0];
      g.lastSortie.has[id] = [has + 1, up + (awake.has(id) ? 1 : 0)];
    }
  }
}

function play(method: Method, seed: number, o: Options, content: Content): Game {
  const t0 = performance.now();
  const majors = new Set(content.kingdoms.filter((k) => k.size === "major").map((k) => k.id));
  /** 왕국 → 다시 칠 수 있는 계절 번호. */
  const rest = new Map<string, number>();
  let now = 0;
  const { power } = o;
  /** 우리 군에 있던 부대. id는 다시 쓰일 수 있어 창설 연도와 함께 본다. */
  const seen = new Set<string>();
  const met = { princes: new Set<string>(), awake: new Set<string>(), born: new Set<string>() };
  const g: Game = {
    debtSeasons: 0,
    gearAt: {},
    gearEnd: [0, 0],
    gearSpent: 0,
    powers: {},
    powerBattles: 0,
    unitsEver: 0,
    earned: {},
    lastSortie: { units: 0, has: {} },
    heroFights: [],
    heroRaids: 0,
    heroesFallen: 0,
    heroesUnfought: 0,
    relicAt: [],
    bonus: { spoils: [0, 0], relief: [0, 0] },
    house: {
      princes: 0,
      awakened: 0,
      bornAwake: 0,
      trials: [0, 0],
      allied: [],
      broken: [],
      shut: [0, 0, 0, 0],
    },
    relicFinale: false,
    leagues: [],
    defenses: [],
    unfought: 0,
    method,
    seed,
    ranks: {},
    marks: {},
    field: [],
    siege: [],
    threatMax: 0,
    saveBytes: 0,
    ms: 0,
  };
  const war: AutoWarOptions = {
    formation: method,
    defend: true,
    onDefense: (s) => {
      g.defenses.push(inspectDefense(s, now / SEASONS_PER_YEAR, method, content, o.pairs, o.power));
    },
    onHeroes: (s) => {
      g.heroFights.push(
        inspectHeroes(s, now / SEASONS_PER_YEAR, method, content, o.pairs, o.power),
      );
    },
    train: o.train,
    ...(power === undefined
      ? {}
      : {
          orders: (session, side) => {
            if (session.round === 0 && session.input[side].powers !== undefined)
              g.powerBattles += 1;
            const powers = powerOrders(session, side, power);
            for (const p of powers) g.powers[p.power] = (g.powers[p.power] ?? 0) + 1;
            return { powers };
          },
          deceive: (session, side) => {
            const army = session.input[side].powers;
            if (army === undefined || !army.loaded.includes("deception")) return undefined;
            const cell = deceiveCell(session.input, side, power, DECEIVE_SIMS, content);
            if (cell !== undefined) g.powers.deception = (g.powers.deception ?? 0) + 1;
            return cell;
          },
        }),
    attack: (s, id) => {
      const cells = new Set(Object.values(s.player.formation.cells));
      const own = unitsGauge(
        sortie(s).filter((u) => cells.has(u.id)),
        content,
      );
      const can = (k: string): boolean => {
        const theirs = s.intel[k]?.snapshot.powerGauge;
        if (theirs === undefined || s.tribute < 0 || now < (rest.get(k) ?? 0)) return false;
        return theirs <= own + o.dare;
      };
      if (!can(id)) return false;
      const goal = o.follow ? currentGoal(s, content) : undefined;
      if (goal?.key !== "goal.demonMiddle") return true;
      const to = goal.kingdomId!;
      return id === to || !can(to) || foughtThisSeason(s, to);
    },
  };
  let state = autoPrologue(newGame(seed, content, o.lineage), content, PROLOGUE_TRIES);
  for (let i = 1; i <= o.years * SEASONS_PER_YEAR; i += 1) {
    const year = i / SEASONS_PER_YEAR;
    now = i;
    state = thrift(state);
    if (power !== undefined) state = load(state, o.load, content);
    const purse = state.tribute;
    if (o.gear !== undefined) state = forge(state, o.gear, o.spare, content);
    if (g.ending === undefined) g.gearSpent += purse - state.tribute;
    if (o.relics) state = giveRelics(state, content);
    const start = state;
    const dump = (tag: string): void => {
      if (o.saves === undefined) return;
      writeFileSync(join(o.saves, `${method}-${o.keep}-${seed}-${tag}.json`), serializeGame(start));
    };
    const hadMajor = g.field.length > 0;
    const hadFinale = g.finale !== undefined;
    const before = independentKingdoms(state, content);
    const { rank } = state.lord;
    const r = autoSeason(
      state,
      keepPolicy(state, o.keep),
      content,
      state.tribute < FAMILY_MIN ? NO_FAMILY : { family: "courtship85", education: "focus" },
      {
        growth: "barracks",
        council: "follow",
        exiles: true,
        ...(o.wall > 0 ? { wall: o.wall } : {}),
        ...(o.strong ? { guard: "strong" as const } : {}),
        ...(o.house === undefined ? {} : { house: o.house, houseSpare: o.houseSpare }),
        ...(o.bonus ? { bonus: true as const } : {}),
        ...(o.troops === "mixed" ? { troops: "balanced" as const } : {}),
      },
      war,
    );
    state = r.state;
    for (const [k, b] of r.summary.coalitionBattles.entries()) {
      g.defenses[g.defenses.length - r.summary.coalitionBattles.length + k]!.won = b.won;
    }
    for (const b of r.summary.heroBattles) g.heroFights.at(-1)!.won = b.won;
    if (start.heroRaid === undefined && state.heroRaid !== undefined) g.heroRaids += 1;
    if (start.heroRaid !== undefined && state.heroRaid === undefined) {
      if (r.summary.heroBattles.length === 0) g.heroesUnfought += 1;
    }
    for (const u of state.player.units) {
      if (u.mercenary === undefined) seen.add(`${u.id}:${u.since}`);
    }
    if (g.ending === undefined) {
      const { clock } = r.summary;
      for (const l of state.log) {
        if (l.when.year !== clock.year || l.when.season !== clock.season) continue;
        const kind =
          l.kind === "bonus.spoils" ? "spoils" : l.kind === "bonus.relief" ? "relief" : undefined;
        if (kind === undefined) continue;
        g.bonus[kind][0] += 1;
        g.bonus[kind][1] += l.amount;
      }
    }
    trackLeague(g, start, state, year);
    if (o.trace) {
      const spent = new Map<string, number>();
      for (const l of state.log) {
        if (l.when.year === r.summary.clock.year && l.when.season === r.summary.clock.season) {
          spent.set(l.kind, (spent.get(l.kind) ?? 0) + l.amount);
        }
      }
      process.stderr.write(
        `${year} 공물 ${num(state.tribute, 0)} 부대 ${state.player.units.length} 레벨 ${state.lord.level} 독립 ${independentKingdoms(state, content).length} 전투 ${r.summary.battles.map((b) => `${b.targetId}${b.siege ? " 공성" : ""}${b.won ? "+" : "-"}`).join(",")} | ${[...spent].map(([k, v]) => `${k} ${num(v, 0)}`).join(", ")}\n`,
      );
    }
    if (state.lord.rank !== rank) {
      for (const x of RANKS.slice(RANKS.indexOf(rank) + 1, RANKS.indexOf(state.lord.rank) + 1)) {
        g.ranks[x] = year;
      }
    }
    g.threatMax = Math.max(g.threatMax, state.lord.threat);
    for (const b of r.summary.battles) {
      if (!b.won) rest.set(b.targetId, i + REST_AFTER_LOSS);
      if (majors.has(b.targetId)) {
        (b.siege === undefined ? g.field : g.siege).push([year, b.won ? 1 : 0]);
      }
    }
    if (g.finale === undefined && before.length === 1) {
      const fights = r.summary.battles.filter((b) => b.targetId === before[0]);
      const field = fights.find((b) => b.siege === undefined);
      const siege = fights.find((b) => b.siege !== undefined);
      if (field !== undefined) {
        g.finale = {
          year,
          id: before[0]!,
          field: field.won,
          ...(siege === undefined ? {} : { siege: siege.won }),
        };
      }
    }
    if (!hadMajor && g.field.length > 0) dump("major");
    if (!hadFinale && g.finale !== undefined) {
      g.relicFinale = start.player.units.some((u) => u.relic !== undefined);
      const led = new Set(start.player.units.map((u) => u.generalId));
      const leaders = start.player.generals.filter((x) => led.has(x.id));
      g.house.finaleAwake = leaders.filter((x) => x.bloodTrait !== undefined).length;
      g.house.finalePrinces = leaders.filter((x) => x.origin === "prince").length;
      dump("finale");
    }
    const gained = (state.player.relics?.length ?? 0) - g.relicAt.length;
    if (gained > 0) {
      g.relicAt.push(...Array.from({ length: gained }, () => year));
      dump(`relic${g.relicAt.length}`);
    }
    if (g.ending === undefined) {
      trackGear(g, state, year, content);
      trackHouse(g, start, state, r.summary.battles, met, year, content);
    }
    if (state.ending !== undefined) g.ending ??= { kind: state.ending.kind, year };
    const left = independentKingdoms(state, content).length;
    if (left <= 1) g.lastYear ??= year;
    if (left === 0) g.done ??= year;
    if (o.brief && state.ending !== undefined) break;
    if (!o.brief && (MARKS as readonly number[]).includes(year))
      g.marks[year] = takeMark(state, content);
  }
  takeTraditions(g, state, seen.size, content);
  g.heroesFallen = state.fallenHeroes?.length ?? 0;
  g.saveBytes = Buffer.byteLength(serializeGame(state), "utf8");
  g.ms = performance.now() - t0;
  return g;
}

// ── 나눠 돌리기 ───────────────────────────────────────────────

/** 자식이 쓸 한 파일로 묶는다. vite-node로 하나씩 켜는 것보다 한 판이 두세 배 빠르다. 결과는 같다. */
async function bundle(): Promise<string> {
  const { build } = await import("vite");
  const outDir = absolute(`out/lab-${process.pid}`);
  await build({
    logLevel: "error",
    build: { ssr: "tools/finale-lab.ts", outDir, copyPublicDir: false },
  });
  return outDir;
}

function runWorker(dir: string, spec: string, o: Options): Promise<Game[]> {
  return new Promise((resolve, reject) => {
    // pnpm을 거치지 않는다. 멈출 때 손자 프로세스가 남지 않게.
    const child = spawn(
      process.execPath,
      [
        join(dir, "finale-lab.js"),
        "--worker",
        spec,
        "--years",
        String(o.years),
        "--dare",
        String(o.dare),
        "--train",
        o.train,
        "--troops",
        o.troops,
        "--keep",
        o.keep,
        "--wall",
        String(o.wall),
        ...(o.strong ? ["--guard", "strong"] : []),
        ...(o.coalition ? [] : ["--coalition", "off"]),
        ...(o.brief ? ["--brief", "1"] : []),
        ...(o.power === undefined ? [] : ["--power", o.power, "--load", o.load.join(",")]),
        ...(o.lineage === undefined ? [] : ["--lineage", o.lineage]),
        ...(o.gear === undefined ? [] : ["--gear", o.gear]),
        ...(o.house === undefined
          ? []
          : ["--house", o.house, "--house-spare", String(o.houseSpare)]),
        "--spare",
        String(o.spare),
        ...(o.relics ? ["--relics", "on"] : []),
        ...(o.bonus ? ["--bonus", "on"] : []),
        ...(o.pairs ? [] : ["--pairs", "off"]),
        ...(o.follow ? ["--follow", "on"] : []),
        ...(o.cut === undefined ? [] : ["--cut", o.cut]),
        ...(o.traditions ? [] : ["--traditions", "off"]),
        ...(o.set === undefined ? [] : ["--set", o.set]),
        ...(o.saves === undefined ? [] : ["--saves", o.saves]),
      ],
      { stdio: ["ignore", "pipe", "inherit"] },
    );
    let buf = "";
    child.stdout.on("data", (d: Buffer) => {
      buf += d.toString("utf8");
    });
    child.on("close", (code) => {
      const lines = buf.split("\n").filter((l) => l.startsWith("@@GAME"));
      if (code !== 0 || lines.length === 0) reject(new Error(`worker ${spec} failed (${code})`));
      else resolve(lines.map((l) => JSON.parse(l.slice(6)) as Game));
    });
  });
}

async function measure(o: Options): Promise<Game[]> {
  const seeds = Array.from({ length: o.n }, (_, i) => o.seed + i);
  const total = seeds.length * o.only.length;
  // 한 프로세스가 같은 방법의 시드 몇 개를 맡는다.
  const chunk = Math.max(1, Math.min(CHUNK, Math.ceil(total / o.jobs)));
  const specs = o.only.flatMap((m) =>
    Array.from(
      { length: Math.ceil(seeds.length / chunk) },
      (_, i) => `${m}:${seeds.slice(i * chunk, (i + 1) * chunk).join(",")}`,
    ),
  );
  const games: Game[] = [];
  let next = 0;
  const t0 = performance.now();
  const dir = await bundle();
  const lane = async (): Promise<void> => {
    while (next < specs.length) {
      const spec = specs[next++]!;
      games.push(...(await runWorker(dir, spec, o)));
      process.stderr.write(
        `  ${games.length}/${total} ${spec} (${((performance.now() - t0) / 1000).toFixed(0)}s)\n`,
      );
    }
  };
  try {
    await Promise.all(Array.from({ length: Math.min(o.jobs, specs.length) }, lane));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  return games.sort((a, b) => a.seed - b.seed);
}

// ── 표 ────────────────────────────────────────────────────────

function median(xs: readonly number[]): number {
  return [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] ?? NaN;
}

function num(x: number, digits = 1): string {
  return Number.isNaN(x) ? "—" : x.toFixed(digits);
}

function rate(won: number, all: number): string {
  return all === 0 ? "—" : `${((won / all) * 100).toFixed(0)}% (${won}/${all})`;
}

function table(head: readonly string[], rows: readonly (readonly string[])[]): void {
  const line = (c: readonly string[]) => `| ${c.join(" | ")} |\n`;
  process.stdout.write(line(head) + line(head.map(() => "---")) + rows.map(line).join("") + "\n");
}

function report(o: Options, games: readonly Game[]): void {
  const of = (m: Method) => games.filter((g) => g.method === m);
  const each = (f: (gs: Game[]) => string) => o.only.map((m) => f(of(m)));
  const heads = o.only.map((m) => LABEL[m]);
  const marks = MARKS.filter((y) => y <= o.years && !o.brief);
  const at = (gs: readonly Game[], y: number) => gs.map((g) => g.marks[y]!);
  const sum = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0);

  process.stdout.write("\n등급 도달 연차(중앙값, 괄호는 닿은 판)\n\n");
  table(
    ["등급", ...heads],
    RANKS.map((r) => [
      r,
      ...each((gs) => {
        const xs = gs.map((g) => g.ranks[r]).filter((x) => x !== undefined);
        return `${num(median(xs))} (${xs.length}/${gs.length})`;
      }),
    ]),
  );
  if (!o.brief) {
    process.stdout.write("독립 왕국 수(평균)\n\n");
    table(
      ["연차", ...heads],
      marks.map((y) => [
        String(y),
        ...each((gs) => num(average(at(gs, y).map((m) => m.independent)))),
      ]),
    );
  }
  process.stdout.write("강국 전투와 최종전\n\n");
  const row = (name: string, f: (gs: Game[]) => string) => [name, ...each(f)];
  table(
    ["항목", ...heads],
    [
      row("강국 야전", (gs) =>
        rate(sum(gs.flatMap((g) => g.field.map((x) => x[1]))), sum(gs.map((g) => g.field.length))),
      ),
      row("강국 공성", (gs) =>
        rate(sum(gs.flatMap((g) => g.siege.map((x) => x[1]))), sum(gs.map((g) => g.siege.length))),
      ),
      row("마지막 한 곳만 남은 판", (gs) =>
        rate(gs.filter((g) => g.lastYear !== undefined).length, gs.length),
      ),
      row("그 연차(중앙값)", (gs) =>
        num(median(gs.map((g) => g.lastYear).filter((x) => x !== undefined))),
      ),
      row("최종전을 치른 판", (gs) =>
        rate(gs.filter((g) => g.finale !== undefined).length, gs.length),
      ),
      row("첫 도전에 점령", (gs) => {
        const f = gs.map((g) => g.finale).filter((x) => x !== undefined);
        return rate(f.filter((x) => x.siege === true).length, f.length);
      }),
      row("열두 나라를 모두 차지한 판", (gs) =>
        rate(gs.filter((g) => g.done !== undefined).length, gs.length),
      ),
      ...(["ruins", "bloodline", "twoThrones"] as const).map((k) =>
        row(`엔딩 ${k}`, (gs) => rate(gs.filter((g) => g.ending?.kind === k).length, gs.length)),
      ),
      row("엔딩 연차(중앙값)", (gs) =>
        num(median(gs.map((g) => g.ending?.year).filter((x) => x !== undefined))),
      ),
      row("마지막 저장 크기 KB: 중앙값 / 최대", (gs) => {
        const kb = gs.map((g) => g.saveBytes / 1024);
        return `${num(median(kb), 0)} / ${num(Math.max(...kb), 0)}`;
      }),
      row("위협도 최고값(중앙값)", (gs) => num(median(gs.map((g) => g.threatMax)), 0)),
    ],
  );
  if (o.brief) return;
  process.stdout.write("출전 11부대의 힘: 나 / 남은 강국 (능력, 연대, 유효 능력)\n\n");
  const trio = (f: readonly Force[]) => {
    const k = (key: keyof Force) =>
      num(average(f.map((x) => x[key]).filter((x) => x !== null && !Number.isNaN(x))));
    return `${k("ability")}, ${k("cohesion")}, ${k("power")}`;
  };
  table(
    ["연차", ...heads],
    marks.map((y) => [
      String(y),
      ...each(
        (gs) => `${trio(at(gs, y).map((m) => m.mine))} / ${trio(at(gs, y).map((m) => m.major))}`,
      ),
    ]),
  );
  process.stdout.write("강국 맞대결 야전 승률: 방벽 / 맞춤 / 다 키운 부대로 맞춤\n\n");
  table(
    ["연차", ...heads],
    marks.map((y) => [
      String(y),
      ...each((gs) => {
        const total = (key: "duelFixed" | "duelBest" | "duelPeak") =>
          rate(sum(at(gs, y).map((m) => m[key][0])), sum(at(gs, y).map((m) => m[key][1])));
        return `${total("duelFixed")} / ${total("duelBest")} / ${total("duelPeak")}`;
      }),
    ]),
  );
  process.stdout.write("살림(평균): 장군/슬롯, 부대 수, 훈련 시설, 병영\n\n");
  table(
    ["연차", ...heads],
    marks.map((y) => [
      String(y),
      ...each((gs) => {
        const k = (key: "generals" | "slots" | "units" | "training" | "barracks") =>
          num(average(at(gs, y).map((m) => m[key])));
        return `${k("generals")}/${k("slots")}, ${k("units")}, ${k("training")}, ${k("barracks")}`;
      }),
    ]),
  );
}

/** 연합군이 오지 않는 세계(견주기용). 데이터 파일은 바꾸지 않는다. */
function withoutCoalition(content: Content): Content {
  const { threat } = content.campaign;
  return {
    ...content,
    campaign: {
      ...content.campaign,
      threat: { ...threat, coalition: { ...threat.coalition, at: Infinity } },
    },
  };
}

/** 전통을 얻어도 효과가 없는 세계(견주기용). 연대기에는 그대로 남는다. */
function withoutTraditions(content: Content): Content {
  const { roster, traditions: k } = content.campaign;
  return {
    ...content,
    campaign: {
      ...content.campaign,
      traditions: {
        ...k,
        underWalls: { ...k.underWalls, morale: 0 },
        unbroken: { ...k.unbroken, breakMorale: 0 },
        heroHunter: { ...k.heroHunter, damage: 0 },
        threeGuards: { ...k.threeGuards, assignGeneralCoh: roster.assignGeneralCoh },
        oldFlag: { ...k.oldFlag, floor: 0 },
        grudge: { ...k.grudge, morale: 0 },
        vengeance: { ...k.vengeance, damage: 0 },
      },
    },
  };
}

/** 지도에서 길 하나를 뺀 복사본(T164). 없는 길이면 멈춘다. */
function withoutRoad(content: Content, cut: string | undefined): Content {
  if (cut === undefined) return content;
  const edges = content.map.edges.filter((e) => `${e.a}-${e.b}` !== cut);
  if (edges.length !== content.map.edges.length - 1) throw new Error(`no road ${cut}`);
  return { ...content, map: { ...content.map, edges } };
}

/** campaign의 수 몇 개를 바꾼 복사본(견주기용). 없는 이름이면 멈춘다. */
function withValues(content: Content, set: string | undefined): Content {
  if (set === undefined) return content;
  const campaign = structuredClone(content.campaign);
  for (const pair of set.split(",")) {
    const [path, value] = pair.split("=") as [string, string];
    const keys = path.split(".");
    const last = keys.pop()!;
    let at = campaign as unknown as Record<string, unknown>;
    for (const k of keys) at = at[k] as Record<string, unknown>;
    if (typeof at[last] !== "number" || Number.isNaN(Number(value))) {
      throw new Error(`bad --set ${pair}`);
    }
    at[last] = Number(value);
  }
  return { ...content, campaign };
}

/** 연합군 표(T116). 엔딩이 난 판은 엔딩까지만 센다. */
function coalitionReport(o: Options, games: readonly Game[]): void {
  const of = (m: Method) => games.filter((g) => g.method === m);
  const row = (name: string, f: (gs: Game[]) => string) => [name, ...o.only.map((m) => f(of(m)))];
  const heads = o.only.map((m) => LABEL[m]);
  const until = (g: Game) => g.ending?.year ?? Infinity;
  const leagues = (gs: Game[]) => gs.flatMap((g) => g.leagues.filter((x) => x.year <= until(g)));
  const fights = (gs: Game[]) => gs.flatMap((g) => g.defenses.filter((x) => x.year <= until(g)));
  const first = (gs: Game[]) => gs.map((g) => g.leagues[0]).filter((x) => x !== undefined);
  const won = (ds: readonly Defense[]) => rate(ds.filter((d) => d.won).length, ds.length);
  /** 방어전에서 가장 길게 이어 진 수. */
  const streak = (g: Game) => {
    let best = 0;
    let run = 0;
    for (const d of g.defenses) {
      run = d.won ? 0 : run + 1;
      best = Math.max(best, run);
    }
    return best;
  };
  const trio = (fs: readonly Force[]) =>
    (["ability", "cohesion", "power"] as const)
      .map((k) => num(average(fs.map((x) => x[k]))))
      .join(", ");
  process.stdout.write("연합군\n\n");
  table(
    ["항목", ...heads],
    [
      row("엔딩 전 결성(판마다)", (gs) => num(leagues(gs).length / gs.length, 2)),
      row("엔딩 전 선전포고(판마다)", (gs) =>
        num(leagues(gs).reduce((s, x) => s + x.wars, 0) / gs.length, 2),
      ),
      row("연합이 온 판", (gs) => rate(first(gs).length, gs.length)),
      row("첫 결성 연차: 가장 이른 / 중앙값", (gs) => {
        const ys = first(gs).map((x) => x.year);
        return ys.length === 0 ? "—" : `${num(Math.min(...ys))} / ${num(median(ys))}`;
      }),
      row("첫 결성 때 등급", (gs) =>
        ["minor", ...RANKS]
          .map((r) => [r, first(gs).filter((x) => x.rank === r).length] as const)
          .filter(([, n]) => n > 0)
          .map(([r, n]) => `${r} ${n}`)
          .join(", "),
      ),
      row("첫 결성 때 영지, 위협도", (gs) =>
        [average(first(gs).map((x) => x.lands)), average(first(gs).map((x) => x.threat))]
          .map((x) => num(x))
          .join(", "),
      ),
      row("방어 승률", (gs) => won(fights(gs))),
      row("첫 방어전 승률", (gs) =>
        won(gs.map((g) => g.defenses[0]).filter((x) => x !== undefined)),
      ),
      ...(
        [
          ["15년까지", 0, 15],
          ["15~20년", 15, 20],
          ["20년 뒤", 20, Infinity],
        ] as const
      ).map(([name, a, b]) =>
        row(`방어 승률, ${name}`, (gs) => won(fights(gs).filter((d) => d.year > a && d.year <= b))),
      ),
      row("방어전의 힘: 나 / 연합군", (gs) => {
        const ds = fights(gs);
        return `${trio(ds.map((d) => d.mine))} / ${trio(ds.map((d) => d.theirs))}`;
      }),
      row("막으러 나온 출전 부대, 원정에 나간 부대", (gs) =>
        [average(fights(gs).map((d) => d.fielded)), average(fights(gs).map((d) => d.away))]
          .map((x) => num(x))
          .join(", "),
      ),
      row("싸울 때 정보 등급 3", (gs) => {
        const ds = fights(gs);
        return rate(ds.filter((d) => d.level >= 3).length, ds.length);
      }),
      row("싸우지 않고 잃은 침공", (gs) => String(gs.reduce((s, g) => s + g.unfought, 0))),
      row("이어 진 수가 3 이상인 판", (gs) =>
        rate(gs.filter((g) => streak(g) >= 3).length, gs.length),
      ),
      row("이어 진 수의 최대", (gs) => String(Math.max(...gs.map(streak)))),
      row("연합이 끝난 까닭", (gs) =>
        ([undefined, "beaten", "conquered", "took", "noLand", "ending"] as const)
          .map((w) => {
            const n = gs.flatMap((g) => g.leagues).filter((x) => x.end?.why === w).length;
            const name = {
              beaten: "져서",
              conquered: "점령",
              took: "빼앗고 흩어짐",
              noLand: "노릴 땅 없음",
              ending: "엔딩",
            };
            return `${w === undefined ? "남음" : name[w]} ${n}`;
          })
          .join(", "),
      ),
    ],
  );
  const pairs = games.flatMap((g) => g.defenses.filter((d) => d.paired !== undefined));
  if (pairs.length === 0) return;
  process.stdout.write("같은 군대로 견준 방어 승률(방법 3의 판)\n\n");
  const rows: (readonly [string, (d: Defense) => boolean])[] = [
    ["모두", () => true],
    ["15년까지", (d) => d.year <= 15],
    ["15~20년", (d) => d.year > 15 && d.year <= 20],
    ["20년 뒤", (d) => d.year > 20],
    ["힘이 5 넘게 모자람", (d) => d.mine.power < d.theirs.power - 5],
    ["힘이 5 안팎", (d) => Math.abs(d.mine.power - d.theirs.power) <= 5],
    ["힘이 5 넘게 앞섬", (d) => d.mine.power > d.theirs.power + 5],
  ];
  table(
    ["방어전", "수", ...METHODS.map((m) => LABEL[m])],
    rows.map(([name, f]) => {
      const ds = pairs.filter(f);
      return [
        name,
        String(ds.length),
        ...METHODS.map((m) =>
          rate(
            ds.reduce((s, d) => s + d.paired![m], 0),
            ds.length * DUEL_SIMS,
          ),
        ),
      ];
    }),
  );
}

/** 용사 표(T119). 엔딩이 난 판은 엔딩까지만 센다. */
function heroReport(o: Options, games: readonly Game[]): void {
  const of = (m: Method) => games.filter((g) => g.method === m);
  const row = (name: string, f: (gs: Game[]) => string) => [name, ...o.only.map((m) => f(of(m)))];
  const fights = (gs: readonly Game[]) =>
    gs.flatMap((g) => g.heroFights.filter((x) => x.year <= (g.ending?.year ?? Infinity)));
  const won = (hs: readonly HeroFight[]) => rate(hs.filter((h) => h.won).length, hs.length);
  const perGame = (gs: Game[], f: (g: Game) => number) => num(average(gs.map(f)), 2);
  const walls = [0, 10, 20, 30, 40];
  process.stdout.write("용사\n\n");
  table(
    ["항목", ...o.only.map((m) => LABEL[m])],
    [
      row("원정(판마다)", (gs) => perGame(gs, (g) => g.heroRaids)),
      row("용사가 온 판", (gs) => rate(gs.filter((g) => g.heroRaids > 0).length, gs.length)),
      row("첫 방어전 연차: 가장 이른 / 중앙값", (gs) => {
        const ys = gs.map((g) => g.heroFights[0]?.year).filter((y) => y !== undefined);
        return ys.length === 0 ? "—" : `${num(Math.min(...ys))} / ${num(median(ys))}`;
      }),
      row("방어 승률", (gs) => won(fights(gs))),
      row("방어 승률, 겹친 칸 없음", (gs) => won(fights(gs).filter((h) => h.overlap === 0))),
      row("방어 승률, 겹친 칸 있음", (gs) => won(fights(gs).filter((h) => h.overlap > 0))),
      ...walls.map((w) =>
        row(`방어 승률, 성벽 ${w}`, (gs) => won(fights(gs).filter((h) => h.wall === w))),
      ),
      row("싸울 때 정보 등급 3", (gs) => {
        const hs = fights(gs);
        return rate(hs.filter((h) => h.level >= 3).length, hs.length);
      }),
      row("방어전의 힘: 나(능력, 연대, 유효 능력)", (gs) =>
        (["ability", "cohesion", "power"] as const)
          .map((k) => num(average(fights(gs).map((h) => h.mine[k]))))
          .join(", "),
      ),
      row("싸우지 못하고 진 수", (gs) => String(gs.reduce((s, g) => s + g.heroesUnfought, 0))),
      row("쓰러진 용사(판마다)", (gs) => perGame(gs, (g) => g.heroesFallen)),
      row("유물을 얻은 판: 하나 이상 / 둘", (gs) =>
        [1, 2]
          .map((k) => rate(gs.filter((g) => g.relicAt.length >= k).length, gs.length))
          .join(" / "),
      ),
      row("첫 유물을 얻은 연차", (gs) => {
        const ys = gs.map((g) => g.relicAt[0]).filter((y) => y !== undefined);
        return ys.length === 0 ? "—" : num(median(ys));
      }),
      ...(o.relics
        ? [
            row("유물을 지니고 최종전에 간 판", (gs) =>
              rate(gs.filter((g) => g.relicFinale).length, gs.length),
            ),
          ]
        : []),
    ],
  );
  const pairs = fights(games).filter((h) => h.paired !== undefined);
  if (pairs.length === 0) return;
  process.stdout.write("같은 군대로 견준 용사 방어 승률(방법 3의 판)\n\n");
  table(
    ["방어전", "수", ...METHODS.map((m) => LABEL[m])],
    (
      [
        ["모두", () => true],
        ["칸을 앎(등급 3)", (h: HeroFight) => h.level >= 3],
        ...walls.map((w) => [`성벽 ${w}`, (h: HeroFight) => h.wall === w] as const),
      ] as (readonly [string, (h: HeroFight) => boolean])[]
    ).map(([name, f]) => {
      const hs = pairs.filter(f);
      const all = hs.length * DUEL_SIMS;
      return [
        name,
        String(hs.length),
        ...METHODS.map((m) =>
          rate(
            hs.reduce((s, h) => s + h.paired![m], 0),
            all,
          ),
        ),
      ];
    }),
  );
}

/** 권능 표(T123): 쓸 수 있었던 전투와 그 가운데 권능마다 쓴 몫. */
function powerReport(o: Options, games: readonly Game[]): void {
  const of = (m: Method) => games.filter((g) => g.method === m);
  const total = (gs: readonly Game[], f: (g: Game) => number) => gs.reduce((s, g) => s + f(g), 0);
  process.stdout.write(`권능: ${o.power}, 장전 순서 ${o.load.join(" > ")}\n\n`);
  table(
    ["항목", ...o.only.map((m) => LABEL[m])],
    [
      ["권능을 쓸 수 있던 전투", ...o.only.map((m) => String(total(of(m), (g) => g.powerBattles)))],
      ...o.load.map((p) => [
        p,
        ...o.only.map((m) =>
          rate(
            total(of(m), (g) => g.powers[p] ?? 0),
            total(of(m), (g) => g.powerBattles),
          ),
        ),
      ]),
    ],
  );
}

/** 살림과 장비 표(T130). 엔딩이 난 판은 엔딩까지만 센다. */
function gearReport(o: Options, games: readonly Game[], content: Content): void {
  const of = (m: Method) => games.filter((g) => g.method === m);
  const row = (name: string, f: (gs: Game[]) => string) => [name, ...o.only.map((m) => f(of(m)))];
  const years = (gs: readonly Game[], f: (g: Game) => number | undefined) => {
    const xs = gs.map(f).filter((x) => x !== undefined);
    return `${num(median(xs))} (${xs.length}/${gs.length})`;
  };
  process.stdout.write(`살림과 장비: ${o.gear ?? "벼리지 않음"}\n\n`);
  table(
    ["항목", ...o.only.map((m) => LABEL[m])],
    [
      row("파산한 적이 있는 판", (gs) =>
        rate(gs.filter((g) => g.debtSeasons > 0).length, gs.length),
      ),
      row("처음 파산한 때가 6년까지 / 그 뒤", (gs) => {
        const at = gs.map((g) => g.debtAt).filter((x) => x !== undefined);
        return `${at.filter((y) => y <= 6).length} / ${at.filter((y) => y > 6).length}`;
      }),
      row("빚으로 끝난 계절(판마다)", (gs) => num(average(gs.map((g) => g.debtSeasons)), 2)),
      ...(o.bonus
        ? (["spoils", "relief"] as const).map((k) =>
            row(`덤 ${k}: 판마다 수 / 공물`, (gs) => {
              const of = (i: 0 | 1) => num(average(gs.map((g) => g.bonus[k][i])), 1);
              return `${of(0)} / ${of(1)}`;
            }),
          )
        : []),
      ...(o.gear === undefined
        ? []
        : [
            row("공방이 선 연차", (gs) => years(gs, (g) => g.workshopAt)),
            ...content.troops.flatMap(({ id }) =>
              content.campaign.workshop.steps.map((_, i) =>
                row(`${id} ${i + 1}단`, (gs) => years(gs, (g) => g.gearAt[id]?.[i])),
              ),
            ),
            row("장비를 다 갖춘 연차", (gs) => years(gs, (g) => g.gearFull)),
            row("엔딩 때 갖춘 몫", (gs) =>
              rate(
                gs.reduce((s, g) => s + g.gearEnd[0], 0),
                gs.reduce((s, g) => s + g.gearEnd[1], 0),
              ),
            ),
            row("엔딩 때 반 이상 갖춘 판", (gs) =>
              rate(
                gs.filter((g) => g.gearEnd[1] > 0 && g.gearEnd[0] * 2 >= g.gearEnd[1]).length,
                gs.length,
              ),
            ),
            row("장비에 쓴 공물(판마다)", (gs) => num(average(gs.map((g) => g.gearSpent)), 0)),
          ]),
    ],
  );
}

/** 왕자와 동맹의 표(T150). 엔딩까지만 센다. */
function houseReport(o: Options, games: readonly Game[]): void {
  const of = (m: Method) => games.filter((g) => g.method === m);
  const row = (name: string, f: (gs: Game[]) => string) => [name, ...o.only.map((m) => f(of(m)))];
  const has = (gs: Game[], f: (h: HouseLog) => boolean) =>
    rate(gs.filter((g) => f(g.house)).length, gs.length);
  const mean = (gs: Game[], f: (h: HouseLog) => number) =>
    num(average(gs.map((g) => f(g.house))), 2);
  const when = (gs: Game[], f: (h: HouseLog) => number | undefined) => {
    const ys = gs.map((g) => f(g.house)).filter((y) => y !== undefined);
    return ys.length === 0 ? "—" : num(median(ys));
  };
  const finale = (gs: Game[], on: (h: HouseLog) => boolean) => {
    const fs = gs.filter((g) => g.finale !== undefined && on(g.house));
    return rate(fs.filter((g) => g.finale!.siege === true).length, fs.length);
  };
  process.stdout.write(`왕자와 동맹: ${o.house ?? "방침 없음"}\n\n`);
  table(
    ["항목", ...o.only.map((m) => LABEL[m])],
    [
      row("왕자 장군이 있던 판", (gs) => has(gs, (h) => h.princes > 0)),
      row(
        "왕자 장군(판마다), 처음 든 연차",
        (gs) => `${mean(gs, (h) => h.princes)}, ${when(gs, (h) => h.princeAt)}`,
      ),
      row("각성 장군이 나온 판", (gs) => has(gs, (h) => h.awakened > 0)),
      row(
        "각성 장군(판마다), 첫 연차",
        (gs) => `${mean(gs, (h) => h.awakened)}, ${when(gs, (h) => h.awakenedAt)}`,
      ),
      row("깨어난 채 태어난 아이(판마다)", (gs) => mean(gs, (h) => h.bornAwake)),
      row(
        "시련 던전: 싸운 수(판마다), 승률",
        (gs) =>
          `${mean(gs, (h) => h.trials[1])}, ${rate(
            gs.reduce((s, g) => s + g.house.trials[0], 0),
            gs.reduce((s, g) => s + g.house.trials[1], 0),
          )}`,
      ),
      row(
        "최종전의 왕자 장군, 각성 장군(판마다)",
        (gs) => `${mean(gs, (h) => h.finalePrinces ?? 0)}, ${mean(gs, (h) => h.finaleAwake ?? 0)}`,
      ),
      row(
        "외교 혼인을 할 수 있던 판, 첫 연차",
        (gs) => `${has(gs, (h) => h.ableAt !== undefined)}, ${when(gs, (h) => h.ableAt)}`,
      ),
      row("등급이 열린 때의 연차, 위협도, 영지(중앙값)", (gs) =>
        (["year", "threat", "lands"] as const)
          .map((k) =>
            num(median(gs.map((g) => g.house.opened?.[k]).filter((x) => x !== undefined))),
          )
          .join(", "),
      ),
      row("맺지 못한 계절: 위협도 / 응할 나라 없음 / 보낼 사람이나 짝 없음", (gs) =>
        ([1, 2, 3] as const)
          .map((k) =>
            rate(
              gs.reduce((s, g) => s + g.house.shut[k], 0),
              gs.reduce((s, g) => s + g.house.shut[0], 0),
            ),
          )
          .join(" / "),
      ),
      row(
        "동맹을 맺은 판, 첫 연차",
        (gs) => `${has(gs, (h) => h.allied.length > 0)}, ${when(gs, (h) => h.allied[0])}`,
      ),
      row("동맹이 끝난 판", (gs) => has(gs, (h) => h.broken.length > 0)),
      row(
        "괴뢰 왕조를 세운 판, 연차",
        (gs) => `${has(gs, (h) => h.puppetAt !== undefined)}, ${when(gs, (h) => h.puppetAt)}`,
      ),
      row("괴뢰 왕조를 잃은 판", (gs) => has(gs, (h) => h.puppetLostAt !== undefined)),
      row(
        "첫 도전에 점령: 동맹을 맺은 판 / 아닌 판",
        (gs) =>
          `${finale(gs, (h) => h.allied.length > 0)} / ${finale(gs, (h) => h.allied.length === 0)}`,
      ),
    ],
  );
}

/** 전통 표(T127): 얻은 부대의 몫과 연차, 마지막 출전 부대가 가진 것과 깨어 있는 것. */
function traditionReport(o: Options, games: readonly Game[]): void {
  const sum = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0);
  for (const m of o.only) {
    const gs = games.filter((g) => g.method === m);
    const units = sum(gs.map((g) => g.unitsEver));
    const last = sum(gs.map((g) => g.lastSortie.units));
    process.stdout.write(`전통: ${LABEL[m]}\n\n`);
    table(
      [
        "전통",
        "얻은 부대",
        "나온 판",
        "판마다 처음 얻은 해(중앙값)",
        "마지막 출전 부대",
        "깨어 있음",
      ],
      TRADITIONS.map((id) => {
        const got = gs.map((g) => g.earned[id] ?? []).filter((x) => x.length > 0);
        const at = (i: 0 | 1) => rate(sum(gs.map((g) => g.lastSortie.has[id]?.[i] ?? 0)), last);
        return [
          id,
          rate(sum(got.map((x) => x.length)), units),
          rate(got.length, gs.length),
          got.length === 0 ? "—" : num(median(got.map((x) => Math.min(...x))), 0),
          id === "firstBlood" ? "—" : at(0),
          id === "firstBlood" ? "—" : at(1),
        ];
      }),
    );
  }
}

async function main(): Promise<void> {
  const o = parseArgs(process.argv.slice(2));
  if (o.worker !== undefined) {
    // 오래 도는 측정이라 다른 작업에 양보한다. 결과는 같다.
    setPriority(constants.priority.PRIORITY_BELOW_NORMAL);
    const [m, seeds] = o.worker.split(":") as [Method, string];
    const base = withoutRoad(loadContent(), o.cut);
    const world = o.coalition ? base : withoutCoalition(base);
    const content = withValues(o.traditions ? world : withoutTraditions(world), o.set);
    for (const seed of seeds.split(",")) {
      process.stdout.write(`\n@@GAME${JSON.stringify(play(m, Number(seed), o, content))}\n`);
    }
    return;
  }
  process.stdout.write(
    `최종전 측정: 시드 ${o.seed}~${o.seed + o.n - 1}, ${o.years}년, dare ${o.dare}, 훈련 ${o.train}, 병종 ${o.troops}, 점령 ${o.keep}${o.strong ? ", 강한 주둔" : ""}${o.coalition ? "" : ", 연합군 없음"}, 성벽 ${o.wall}${o.lineage === undefined ? "" : `, 출신 ${o.lineage}`}${o.traditions ? "" : ", 전통 효과 없음"}${o.power === undefined ? "" : `, 권능 ${o.power}`}${o.gear === undefined ? "" : `, 장비 ${o.gear}`}${o.spare === FAMILY_MIN ? "" : `, 남길 공물 ${o.spare}`}${o.relics ? ", 유물 붙임" : ""}${o.house === undefined ? "" : `, 왕자 ${o.house}`}${o.houseSpare === 0 ? "" : `(공물 ${o.houseSpare} 남김)`}${o.bonus ? ", 덤 늘 받음" : ""}${o.follow ? ", 목표 줄 따름" : ""}${o.cut === undefined ? "" : `, ${o.cut} 길 없음`}${o.set === undefined ? "" : `, ${o.set}`}\n`,
  );
  const games = await measure(o);
  report(o, games);
  if (o.coalition) coalitionReport(o, games);
  heroReport(o, games);
  gearReport(o, games, withValues(loadContent(), o.set));
  traditionReport(o, games);
  houseReport(o, games);
  if (o.power !== undefined) powerReport(o, games);
}

void main();
