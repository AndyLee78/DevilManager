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
}

export interface UnitInput {
  id: string;
  troop: TroopId;
  cell: CellId;
  ability: number;
  stats?: Partial<StatBlock>;
  cohesion: number;
  rankBonus?: number;
  general?: GeneralInput;
}

export interface ArmyInput {
  units: UnitInput[];
  reserves?: UnitInput[];
  /** 데이터 명세 8.2: 던전 우두머리 부대 id. 라운드 끝에 이 부대가 alive가 아니면 이 진영이 진다. */
  bossUnitId?: string;
}

export interface BattleInput {
  a: ArmyInput;
  b: ArmyInput;
  recordEvents?: boolean;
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
  enteredRound?: number;
}

export type Phase = "initiativeFire" | "rangedFire" | "frontClash" | "middle" | "morale";
export type EndReason = "bossDown" | "rout" | "frontLanes" | "hpSum" | "defenderTie";
export type MiddleDirective = "auto" | "heal" | "attack";

export interface Substitution {
  side: Side;
  outUnitId?: string;
  emptyCell?: CellId;
  inReserveId: string;
}

export interface RoundOrders {
  substitutions?: Substitution[];
  middleDirectives?: Partial<Record<CellId, MiddleDirective>>;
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
  | { t: "end"; round: number; winner: Side; reason: EndReason };

export interface RoundState {
  round: number;
  units: BattleUnit[];
  events: BattleEvent[];
  recordEvents: boolean;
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
  fallenGenerals: FallenGeneral[];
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
