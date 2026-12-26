import type { Content } from "@content/schema";
import { buildUnit, ROW_TROOP } from "@engine/battle/build";
import { countAlive, routLimits, type OutcomeUnit } from "@engine/battle/outcome";
import type { BattleSession, CellId, Side, Substitution, UnitInput } from "@engine/battle/types";
import { fillOrder } from "./formation";

/**
 * 참모의 교체 제안(T93, 기획서 13.5절). 전열이 비었거나 패주가 가까울 때, 쓰러진 부대의 칸에
 * 예비대 하나를 넣자고 한다. 처음부터 비워 둔 칸은 군주의 뜻이므로 말하지 않는다.
 */
export interface SubstitutionAdvice {
  reason: "front" | "rout";
  cell: CellId;
  /** 그 칸에서 쓰러진 부대. 같은 제안인지는 이 id로 가린다. */
  fallenId: string;
  inReserveId: string;
  /** 패주까지 남은 부대 수. */
  toRout: number;
}

/** 그 칸에 세웠을 때의 실력: 그 열의 본래 병종이 쓰는 주 능력의 유효 능력 합. */
function strengthAt(unit: UnitInput, cell: CellId, side: Side, content: Content): number {
  const { eff } = buildUnit({ ...unit, cell }, side, content, 0);
  const native = ROW_TROOP[cell[0] as keyof typeof ROW_TROOP];
  const mains = content.troops.find((t) => t.id === native)!.mainStats;
  return mains.reduce((sum, stat) => sum + eff[stat], 0);
}

export function substitutionAdvice({
  units,
  session,
  side,
  pending,
  dismissed,
  keep,
}: {
  /** 지금 화면에 보이는 부대(엔진 진영). 세션의 부대를 넣으면 재생되지 않은 결과가 새어 나간다. */
  units: readonly OutcomeUnit[];
  session: BattleSession;
  side: Side;
  /** 다음 라운드에 넣기로 이미 고른 교체. */
  pending: readonly Substitution[];
  /** 거절한 제안의 fallenId. */
  dismissed: ReadonlySet<string>;
  /** 이미 보여 준 제안의 fallenId. 아직 유효하면 그대로 둔다(누르는 순간 다른 제안으로 바뀌지 않게). */
  keep?: string | undefined;
}): SubstitutionAdvice | undefined {
  const { content, balance } = session;
  // 마지막 라운드에는 넣을 다음 라운드가 없다.
  if (session.round >= balance.outcome.maxRounds) return undefined;
  const mine = pending.filter((s) => s.side === side);
  if (session.subsUsed[side] + mine.length >= balance.substitution.maxSubs) return undefined;
  const reserves = session.reserves[side].filter((r) => !mine.some((s) => s.inReserveId === r.id));
  if (reserves.length === 0) return undefined;

  const taken = new Set(mine.map((s) => s.emptyCell));
  const fallen = new Map<CellId, string>();
  for (const u of units) if (u.side === side && !u.alive) fallen.set(u.cell, u.id);
  for (const u of units) if (u.side === side && u.alive) fallen.delete(u.cell);
  const filling = [...fallen.keys()].filter((c) => taken.has(c)).length;
  const cells = fillOrder(
    [...fallen].filter(([c, id]) => !taken.has(c) && !dismissed.has(id)).map(([c]) => c),
  );
  const toRout = countAlive(units)[side] + filling - routLimits(session.input, balance)[side];
  // 이미 패주했으면 교체가 들어갈 다음 라운드가 없다.
  if (toRout <= 0) return undefined;
  const front = cells.find((c) => c.startsWith("F"));
  const nearRout = toRout <= content.campaign.substitutionAdvice.nearRout;
  const shown = cells.find((c) => fallen.get(c) === keep && (nearRout || c.startsWith("F")));
  const cell = shown ?? front ?? (nearRout ? cells[0] : undefined);
  if (cell === undefined) return undefined;

  const best = reserves
    .map((r) => ({ id: r.id, value: strengthAt(r, cell, side, content) }))
    .reduce((p, q) => (q.value > p.value ? q : p));
  return {
    reason: nearRout ? "rout" : "front",
    cell,
    fallenId: fallen.get(cell)!,
    inReserveId: best.id,
    toRout,
  };
}
