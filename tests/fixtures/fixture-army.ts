import type { ArmyInput, CellId, Row, TroopId, UnitInput } from "@engine/battle/types";

export interface FixtureGeneral {
  ability: number;
  naturalRow: Row | null;
}

export interface FixtureArmyInput {
  army: { cell: string; troop: string }[];
  ability: number;
  cohesion: number;
  generals: Record<string, FixtureGeneral>;
  attachPenalty?: boolean;
  pickCell: string;
}

export function fixtureArmy(input: FixtureArmyInput, attachCohesion: number): ArmyInput {
  const units: UnitInput[] = input.army.map((slot) => {
    const cell = asCell(slot.cell);
    const troop = asTroop(slot.troop);
    const generalSource = input.generals[slot.cell];
    let cohesion = input.cohesion;
    const unit: UnitInput = {
      id: slot.cell,
      troop,
      cell,
      ability: input.ability,
      cohesion,
    };
    if (generalSource !== undefined) {
      if (input.attachPenalty === true) {
        cohesion = Math.max(0, cohesion + attachCohesion);
        unit.cohesion = cohesion;
      }
      unit.general = {
        id: `general:${slot.cell}`,
        ability: generalSource.ability,
        ...(generalSource.naturalRow === null ? {} : { naturalRow: generalSource.naturalRow }),
        ...(input.attachPenalty === true ? { adapting: true } : {}),
      };
    }
    return unit;
  });
  return { units };
}

function asCell(cell: string): CellId {
  if (!/^[FMB][1-7]$/.test(cell)) {
    throw new Error(`bad cell ${cell}`);
  }
  return cell as CellId;
}

function asTroop(troop: string): TroopId {
  if (
    troop !== "shield" &&
    troop !== "priest" &&
    troop !== "archer" &&
    troop !== "cavalry" &&
    troop !== "scout" &&
    troop !== "band" &&
    troop !== "mage"
  ) {
    throw new Error(`bad troop ${troop}`);
  }
  return troop;
}
