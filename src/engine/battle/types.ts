import type { Content } from "@content/schema";

export type StatId = "hp" | "def" | "thr" | "atk" | "crit" | "mind" | "spd" | "sup";
export type Row = "F" | "M" | "B";
export type CellId = `${Row}${1 | 2 | 3 | 4 | 5 | 6 | 7}`;
export type Side = "a" | "b";
export type TroopId = "shield" | "priest" | "archer" | "cavalry" | "scout" | "band" | "mage";
export type StatBlock = Record<StatId, number>;
export type Balance = Content["balance"];

export interface GeneralInput {
  id: string;
  ability: number;
  /** 데이터 명세 9.1: 장군 8능력. 있으면 gStat에 그대로 쓴다. 없으면 ability로 1단계와 같다. */
  stats?: Partial<StatBlock>;
  naturalRow?: Row;
  lead?: number;
  adapting?: boolean;
  /** 데이터 명세 5.6: 깨어난 혈통 특성. 이 장군이 이끄는 부대에만 듣는다. 없으면 효과가 없다. */
  bloodTrait?: BloodTrait;
}

/** 깨어난 혈통 특성(기획서 16.1): 창성, 성채, 비술, 기마. */
export type BloodTrait = "spear" | "fortress" | "arcana" | "riding";

export interface UnitInput {
  id: string;
  troop: TroopId;
  cell: CellId;
  ability: number;
  stats?: Partial<StatBlock>;
  cohesion: number;
  rankBonus?: number;
  general?: GeneralInput;
  /** 데이터 명세 9.2.1: 부대가 속한 나라. 군대에 foreignCoverMult가 있을 때만 쓴다. */
  origin?: string;
  /** 데이터 명세 9.2.1: 결투에서 주는 피해의 배율. 없으면 1. */
  duelDamageMult?: number;
  /** 데이터 명세 9.2.1: 최대 체력의 배율. 없으면 1. */
  hpMult?: number;
  /** 데이터 명세 4.1: 사기가 이 값 이하로 내려가면 이탈한다. 없으면 0. */
  breakMorale?: number;
  /** 데이터 명세 4.1: 라운드에서 주는 피해의 배율. 결투에는 들지 않는다. 없으면 1. */
  damageMult?: number;
}

export interface ArmyInput {
  units: UnitInput[];
  reserves?: UnitInput[];
  /** 데이터 명세 8.2: 던전 우두머리 부대 id. 라운드 끝에 이 부대가 alive가 아니면 이 진영이 진다. */
  bossUnitId?: string;
  /** 데이터 명세 9.2.1: 섞인 군대. 나라(origin)가 다른 이웃이 주는 연대 커버의 배율. 없으면 1. */
  foreignCoverMult?: number;
  /** 데이터 명세 9.2.1: 이 진영의 패주 기준. 없으면 balance의 값. */
  routAtOrBelow?: number;
  /** 데이터 명세 5.5: 장전한 권능과 이 전투에서 쓸 수 있는 횟수. 없으면 쓰지 못한다. */
  /** deceive: 「기만」으로 무승부로 만들 겹친 칸. 결투 전에 듣는 것은 이것뿐이라 라운드 지시가 아니라 여기에 싣는다. */
  powers?: { loaded: PowerId[]; uses: number; deceive?: CellId };
}

/** 군주의 권능(기획서 5.2). */
export type PowerId =
  | "dreadCry"
  | "bloodPact"
  | "shadowVeil"
  | "dominion"
  /** 출신 권능 넷(기획서 5.1): 불비, 철벽, 기만, 질풍. */
  | "fireRain"
  | "ironWall"
  | "deception"
  | "gale";

/** 데이터 명세 9.2: 공성 입력. 수비 측은 항상 a다. */
export interface SiegeOptions {
  /** 성문 내구도. 약소 300, 중견 450, 강국 600. */
  gateHp: number;
  /** 성벽 수치 = 우회 피해 경감 %. 문화 보정 포함. */
  wall: number;
  /** 수비 전열의 유효 위협 배율. */
  defenderThrMult: number;
  /** 공격 측 후열 사격 피해 중 성문에 들어가는 비율. */
  gateDamageRatio: number;
}

/** 전투 중 성문 상태. 세션과 라운드가 같은 객체를 공유한다. */
export interface SiegeState {
  wall: number;
  gateDamageRatio: number;
  gateHp: number;
}

export interface BattleInput {
  a: ArmyInput;
  b: ArmyInput;
  recordEvents?: boolean;
  /** 데이터 명세 9.2. 없으면 공성이 아니다. */
  siege?: SiegeOptions;
}

export interface BattleUnit {
  id: string;
  side: Side;
  troop: TroopId;
  cell: CellId;
  cohesion: number;
  eff: StatBlock;
  duelEff: StatBlock;
  maxHp: number;
  hp: number;
  morale: number;
  alive: boolean;
  initiative: boolean;
  stunned: boolean;
  leadBonus: number;
  generalId?: string;
  bloodTrait?: BloodTrait;
  enteredRound?: number;
  origin?: string;
  duelDamageMult?: number;
  breakMorale?: number;
  damageMult?: number;
}

export type Phase = "initiativeFire" | "rangedFire" | "frontClash" | "middle" | "morale";
export type EndReason =
  "bossDown" | "gateBroken" | "siegeHeld" | "rout" | "frontLanes" | "hpSum" | "defenderTie";
export type MiddleDirective = "auto" | "heal" | "attack";

export interface Substitution {
  side: Side;
  outUnitId?: string;
  emptyCell?: CellId;
  inReserveId: string;
}

/** 다음 라운드 앞에 쓸 권능. 레인을 고르는 권능은 lane, 부대를 고르는 권능은 unitId만 싣는다. */
export interface PowerOrder {
  side: Side;
  power: PowerId;
  lane?: number;
  unitId?: string;
  /** 「기만」의 칸. */
  cell?: CellId;
}

/** 전투에서 실제로 쓴 권능. 결투 전에 쓴 「기만」은 round가 0이다. */
export interface PowerUse extends PowerOrder {
  round: number;
}

export type PowerError =
  | "notLoaded"
  | "alreadyUsed"
  | "noUsesLeft"
  | "invalidTarget"
  | "emptyLane"
  /** 그 레인에 힘을 받을 아군이 없다. */
  | "noAlly"
  /** 「기만」은 결투 전에만 듣는다. */
  | "onlyBefore"
  /** 그 칸에서 결투가 나지 않았다. */
  | "noDuel"
  | "unitMissing"
  | "unitNotAlive"
  | "unitUnhurt";

export interface PowerFailure {
  order: PowerOrder;
  reason: PowerError;
}

/** 권능이 든 부대의 적용 뒤 값. 화면이 다시 계산하지 않는다. */
export interface PowerTarget {
  unit: string;
  hp: number;
  morale: number;
}

/** 이번 라운드에만 듣는 권능. 권능마다 힘이 미치는 부대의 진영과 레인이다. 장막만 상대 진영에 든다. */
export type RoundPower = "shadowVeil" | "fireRain" | "ironWall" | "gale";
export type RoundPowers = Record<RoundPower, Record<Side, number[]>> & {
  /** 데이터 명세 5.6: 깨어난 비술 장군이 라운드 첫머리에 서 있는 레인. 그 진영이 쓴 권능이 이 레인에서 세진다. */
  arcana: Record<Side, number[]>;
};

export interface RoundOrders {
  substitutions?: Substitution[];
  middleDirectives?: Partial<Record<CellId, MiddleDirective>>;
  powers?: PowerOrder[];
}

export type BattleEvent =
  | {
      t: "duel";
      round: 0;
      cell: CellId;
      a: string;
      b: string;
      exchanges: { aHp: number; bHp: number }[];
      result: "aWin" | "bWin" | "draw";
      rout: boolean;
      /** 이 진영이 「기만」을 써서 겨루지 않았다. exchanges가 비고 result는 draw다. */
      deceived?: Side;
    }
  | { t: "phase"; round: number; phase: Phase }
  | {
      t: "hit";
      round: number;
      phase: Phase;
      src: string;
      dst: string;
      amount: number;
      crit: boolean;
      bypass: boolean;
      covered: number;
    }
  | { t: "heal"; round: number; src: string; dst: string; amount: number }
  /** 데이터 명세 9.2: 공격 측 후열 사격 하나가 성문에 준 피해. gateHp는 적용 뒤 남은 내구도(0 이상). */
  | { t: "gate"; round: number; src: string; amount: number; gateHp: number }
  | {
      t: "morale";
      round: number;
      unit: string;
      delta: number;
      cause: "damage" | "sameLaneOut" | "generalFall";
    }
  | { t: "out"; round: number; unit: string; cause: "hp" | "morale" }
  | {
      t: "sub";
      round: number;
      side: Side;
      outUnit?: string;
      inUnit: string;
      cell: CellId;
      /** 들어온 부대의 입장 시점 값. 화면이 다시 계산하지 않도록 이벤트에 싣는다. */
      hp: number;
      maxHp: number;
      morale: number;
    }
  /** 데이터 명세 5.5: 교체 뒤, 첫 단계 앞. lanes는 레인에 드는 권능만 채운다. */
  | {
      t: "power";
      round: number;
      side: Side;
      power: PowerId;
      lanes: number[];
      targets: PowerTarget[];
    }
  | { t: "end"; round: number; winner: Side; reason: EndReason };

export interface RoundState {
  round: number;
  units: BattleUnit[];
  events: BattleEvent[];
  recordEvents: boolean;
  siege?: SiegeState;
  /** 진영마다 나라가 다른 이웃이 주는 커버의 배율. 없으면 1. */
  foreignCoverMult?: Partial<Record<Side, number>>;
  powers?: RoundPowers;
}

export interface DuelSummary {
  cell: CellId;
  result: "aWin" | "bWin" | "draw";
  rout: boolean;
}

export interface FallenGeneral {
  generalId: string;
  side: Side;
  diedRoll?: boolean;
}

export interface BattleResult {
  winner: Side;
  endRound: number;
  reason: EndReason;
  duels: DuelSummary[];
  survivors: Record<Side, number>;
  /**
   * 3단계 T31: 이 전투에서 이탈한 부대(체력 0, 또는 사기가 이탈하는 선). 교체로 나간 부대는 들지 않는다.
   * 공성 출전 명단에서 뺀다(기획서 13.4.1). recordEvents와 상관없이 채운다.
   */
  outUnits: Record<Side, string[]>;
  /** 전장에 선 부대. 교체로 들어온 예비대도 든다. */
  fielded: Record<Side, string[]>;
  /** 전투가 끝났을 때 전장에 남은 부대. */
  stood: Record<Side, string[]>;
  fallenGenerals: FallenGeneral[];
  /** 쓴 권능. 하나도 쓰지 않았으면 없다. recordEvents와 상관없이 채운다. */
  powersUsed?: PowerUse[];
  events: BattleEvent[];
}

export interface BattleSession {
  input: BattleInput;
  round: number;
  units: BattleUnit[];
  reserves: Record<Side, UnitInput[]>;
  subsUsed: Record<Side, number>;
  rngState: number[];
  events: BattleEvent[];
  finished: boolean;
  result?: BattleResult;
  /** stepRound가 balance·부대 생성을 다시 받지 않도록 세션에 둔다. */
  balance: Balance;
  content: Content;
  unitSources: Record<string, UnitInput>;
  duels: DuelSummary[];
  fallenGenerals: FallenGeneral[];
  lastSubstitutionFailures: SubstitutionFailure[];
  powersUsed: PowerUse[];
  lastPowerFailures: PowerFailure[];
  /** 공성이면 성문 상태. */
  siege?: SiegeState;
}

export type SubstitutionError =
  | "maxSubsExceeded"
  | "reserveMissing"
  | "outUnitMissing"
  | "outUnitNotAlive"
  | "emptyCellOccupied"
  | "emptyCellMissing"
  | "invalidTarget";

export interface SubstitutionFailure {
  substitution: Substitution;
  reason: SubstitutionError;
}
