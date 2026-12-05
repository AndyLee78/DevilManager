import type { Content } from "@content/schema";
import { aptStep } from "@engine/battle/build";
import type { CellId, TroopId } from "@engine/battle/types";
import { parseCell } from "@render/layout";

const STEP_KEYS = ["unnatural", "awkward", "proficient", "natural"] as const;

export type AptitudeKey = (typeof STEP_KEYS)[number];

/** Engine aptStep → string key for t(`aptitude.${key}`). */
export function aptitudeKeyForTroopCell(
  content: Content,
  troop: TroopId,
  cell: CellId,
): AptitudeKey {
  const def = content.troops.find((entry) => entry.id === troop);
  if (def === undefined) {
    throw new Error(`unknown troop: ${troop}`);
  }
  const { row, lane } = parseCell(cell);
  const step = aptStep(def.natural, row, lane, content.balance.grid.hybridLanes);
  return STEP_KEYS[step] ?? "unnatural";
}
