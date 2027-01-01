import type { Content } from "@content/schema";
import {
  finishBattle,
  isFinished,
  simulateBattle,
  startBattle,
  stepRound,
} from "@engine/battle/simulate";
import type { BattleInput, BattleResult, BattleUnit, CellId, Side } from "@engine/battle/types";
import type { Rng } from "@engine/rng";

/**
 * 「놀고 있는 부대는 옆 레인으로 붙는다」는 가정(T181). 게임 규칙이 아니다. 엔진은 그대로 두고 라운드 사이에
 * 사본의 칸만 바꾼다. 칸이 바뀌어도 적성과 통솔은 처음 값 그대로다.
 */
export interface March {
  /** 이 라운드가 시작되기 전부터 움직인다. */
  from: number;
  /** both면 양쪽이, b면 왕국만 움직인다. */
  side: "both" | "b";
}

const row = (u: BattleUnit) => u.cell[0]!;
const lane = (u: BattleUnit) => Number(u.cell[1]);

function marchOnce(units: BattleUnit[], side: Side, hybrid: readonly number[]): void {
  const foes = units.filter((u) => u.alive && u.side !== side);
  if (foes.length === 0) return;
  const own = units.filter((u) => u.alive && u.side === side);
  const taken = new Set(own.map((u) => u.cell));
  const gap = (u: BattleUnit) => Math.min(...foes.map((f) => Math.abs(lane(f) - lane(u))));
  const idle = (u: BattleUnit) => {
    if (row(u) === "B") return gap(u) > 1;
    if (row(u) === "M") {
      // 사제는 앞에 우리 전열이 있으면 치유할 수 있으므로 남는다.
      return gap(u) > 0 && !own.some((f) => row(f) === "F" && lane(f) === lane(u));
    }
    if (gap(u) === 0) return false;
    const inward = lane(u) + (lane(u) < 4 ? 1 : -1);
    return !(hybrid.includes(lane(u)) && foes.some((f) => lane(f) === inward && row(f) !== "F"));
  };
  for (const u of own.filter(idle).sort((a, b) => gap(a) - gap(b) || (a.id < b.id ? -1 : 1))) {
    const near = foes.reduce((p, q) =>
      Math.abs(lane(q) - lane(u)) < Math.abs(lane(p) - lane(u)) ? q : p,
    );
    const to = `${row(u)}${lane(u) + Math.sign(lane(near) - lane(u))}` as CellId;
    if (to === u.cell || taken.has(to)) continue;
    taken.delete(u.cell);
    taken.add(to);
    u.cell = to;
  }
}

export function fight(
  input: BattleInput,
  content: Content,
  rng: Rng,
  march: March | undefined,
): BattleResult {
  if (march === undefined) return simulateBattle(input, content, rng);
  const session = startBattle(input, content, rng);
  const hybrid = content.balance.grid.hybridLanes as readonly number[];
  while (!isFinished(session)) {
    if (session.round + 1 >= march.from) {
      marchOnce(session.units, "b", hybrid);
      if (march.side === "both") marchOnce(session.units, "a", hybrid);
    }
    stepRound(session, {});
  }
  return finishBattle(session);
}
