export type StatId = "hp" | "def" | "thr" | "atk" | "crit" | "mind" | "spd" | "sup";
export type Row = "F" | "M" | "B";
export type CellId = `${Row}${1 | 2 | 3 | 4 | 5 | 6 | 7}`;
export type Side = "a" | "b";
export type TroopId = "shield" | "priest" | "archer" | "cavalry" | "scout" | "band" | "mage";
export type StatBlock = Record<StatId, number>;

export interface GeneralInput {
  id: string;
  ability: number;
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
