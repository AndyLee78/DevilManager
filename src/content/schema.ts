import { z } from "zod";

const statIdSchema = z.enum(["hp", "def", "thr", "atk", "crit", "mind", "spd", "sup"]);
const troopIdSchema = z.enum(["shield", "priest", "archer", "cavalry", "scout", "band", "mage"]);

export const balanceSchema = z.strictObject({
  version: z.literal(1),
  grid: z.strictObject({
    lanes: z.literal(7),
    rows: z.tuple([z.literal("F"), z.literal("M"), z.literal("B")]),
    hybridLanes: z.tuple([z.literal(1), z.literal(2), z.literal(6), z.literal(7)]),
    fieldSize: z.literal(11),
  }),
  aptitude: z.strictObject({
    unnatural: z.number(),
    awkward: z.number(),
    proficient: z.number(),
    natural: z.number(),
  }),
  cohesion: z.strictObject({
    base: z.number(),
    divisor: z.number(),
    coverDivisor: z.number(),
    coverCap: z.number(),
    veteranThreshold: z.number(),
    veteranMoraleMult: z.number(),
  }),
  unit: z.strictObject({
    offStatMult: z.number(),
    hpPerVit: z.number(),
    moraleBase: z.number(),
    moralePerCohesion: z.number(),
  }),
  damage: z.strictObject({
    k: z.number(),
    hitSpread: z.number(),
    critDivisor: z.number(),
    critMult: z.number(),
  }),
  ranged: z.strictObject({
    bypassEff: z.number(),
    mobileBypassEff: z.number(),
    harassEff: z.number(),
  }),
  melee: z.strictObject({
    backRowDefMult: z.number(),
  }),
  middle: z.strictObject({
    attackMult: z.number(),
    healK: z.number(),
    hybridHealBelowHpRatio: z.number(),
  }),
  duel: z.strictObject({
    exchanges: z.number(),
    k: z.number(),
    exp: z.number(),
    spread: z.number(),
    drawGap: z.number(),
    routRemain: z.number(),
    lossHpRatio: z.number(),
    drawHpRatio: z.number(),
    initiativeBonus: z.number(),
  }),
  morale: z.strictObject({
    k: z.number(),
    mindDivisor: z.number(),
    mindFloor: z.number(),
    sameLaneOut: z.number(),
    generalFallAdjacent: z.number(),
  }),
  outcome: z.strictObject({
    maxRounds: z.number(),
    routAtOrBelow: z.number(),
  }),
  general: z.strictObject({
    unitWeight: z.number(),
    generalWeight: z.number(),
    leadK: z.number(),
    attachCohesion: z.number(),
    deathChance: z.number(),
  }),
  condition: z.strictObject({
    sd: z.number(),
    min: z.number(),
    max: z.number(),
  }),
  substitution: z.strictObject({
    maxReserves: z.number(),
    maxSubs: z.number(),
  }),
});

export const troopsSchema = z.array(
  z.strictObject({
    id: troopIdSchema,
    natural: z.enum(["F", "M", "B", "flank"]),
    mainStats: z.array(statIdSchema).min(1),
  }),
);

const cellIdSchema = z.string().regex(/^[FMB][1-7]$/);

export const tacticSchema = z
  .array(
    z.strictObject({
      cell: cellIdSchema,
      troop: troopIdSchema,
    }),
  )
  .length(11)
  .superRefine((slots, ctx) => {
    const seen = new Map<string, number>();
    slots.forEach((slot, index) => {
      const previous = seen.get(slot.cell);
      if (previous !== undefined) {
        ctx.addIssue({
          code: "custom",
          message: "duplicate cell",
          path: [index, "cell"],
        });
        return;
      }
      seen.set(slot.cell, index);
    });
  });

export const tacticsSchema = z.strictObject({
  bulwark: tacticSchema,
  wedge: tacticSchema,
  wings: tacticSchema,
});

export const stringsSchema = z.record(z.string(), z.string());

export const devPresetsSchema = z.strictObject({
  unitAbility: z.number(),
  unitCohesion: z.number(),
  generalAbility: z.number(),
  battleSeed: z.number().int(),
  generals: z.array(z.strictObject({ id: z.string().min(1) })).min(1),
  reserves: z.strictObject({
    a: z.array(troopIdSchema).length(5),
    b: z.array(troopIdSchema).length(5),
  }),
});

export interface Content {
  balance: z.infer<typeof balanceSchema>;
  troops: z.infer<typeof troopsSchema>;
  tactics: z.infer<typeof tacticsSchema>;
  strings: z.infer<typeof stringsSchema>;
  devPresets: z.infer<typeof devPresetsSchema>;
}

export function parseContentFile<T>(file: string, schema: z.ZodType<T>, data: unknown): T {
  const result = schema.safeParse(data);
  if (!result.success) {
    const lines = result.error.issues.map((issue) => {
      const path = issue.path.length > 0 ? issue.path.join(".") : "<root>";
      return `${file}:${path}: ${issue.message}`;
    });
    throw new Error(lines.join("\n"));
  }
  return result.data;
}
