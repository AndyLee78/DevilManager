import { canLead, troopRow } from "./generals";
import type { Content } from "@content/schema";
import { awayOnExpedition } from "./expeditionRoster";
import { drillLimit } from "./facilities";
import { generalSlots } from "./levels";
import type { GameState } from "./types";

/**
 * 손볼 부대(T65, 개선 기획서 I-05). 병영 목록의 표시와 거점 알림(keepAlerts)이 함께 쓴다.
 * 지금 플레이어가 손쓸 수 있는 것만 넣는다.
 */
export interface UnitNeeds {
  /** 출전 칸에 있고 장군이 없는 부대 가운데, 쉬는 장군과 열이 맞는 것(T185). 맡길 장군이 없으면 비어 있다. */
  noGeneral: ReadonlySet<string>;
  /** 그 부대들에 열을 맞춰 맡길 수 있는 장군 수. */
  freeGenerals: number;
  /** 본거지에 있고 훈련 방침이 없는 부대. 훈련 자리가 없으면 비어 있다. */
  idleDrill: ReadonlySet<string>;
  /** 남은 훈련 자리. */
  freeDrills: number;
}

export function unitNeeds(state: GameState, content: Content): UnitNeeds {
  const units = state.player.units;
  const sortie = new Set(Object.values(state.player.formation.cells));
  const assigned = new Set(units.flatMap((u) => (u.generalId === undefined ? [] : [u.generalId])));
  // 장군 슬롯이 다 찼으면 놀고 있는 장군이 있어도 맡길 수 없다(assignGeneral과 같은 판정, T152).
  const slots = Math.max(0, generalSlots(state, content) - assigned.size);
  const idle =
    slots === 0
      ? []
      : state.player.generals.filter((g) => canLead(g, content) && !assigned.has(g.id));
  // 열이 다른 장군은 부대를 오히려 약하게 만들 수 있어 권하지 않는다(기획서 7.1절, T184에서 잼).
  const rows = new Set(idle.map((g) => g.naturalRow));
  const noGeneral = units.filter(
    (u) => sortie.has(u.id) && u.generalId === undefined && rows.has(troopRow(u, content)),
  );
  const pairs = [...rows].reduce(
    (sum, row) =>
      sum +
      Math.min(
        idle.filter((g) => g.naturalRow === row).length,
        noGeneral.filter((u) => troopRow(u, content) === row).length,
      ),
    0,
  );
  const freeGenerals = Math.min(slots, pairs);
  const drilling = units.filter((u) => u.drill !== null).length;
  const freeDrills = Math.max(0, drillLimit(state, content) - drilling);
  const ids = (list: typeof units) => new Set(list.map((u) => u.id));
  return {
    noGeneral: ids(noGeneral),
    freeGenerals,
    idleDrill: ids(
      freeDrills === 0
        ? []
        : units.filter((u) => u.drill === null && !awayOnExpedition(state, u.id)),
    ),
    freeDrills,
  };
}
