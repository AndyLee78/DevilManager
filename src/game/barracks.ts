import { canLead } from "./generals";
import { syncChronicle } from "./chronicle";
import type { Content } from "@content/schema";
import { fail, ok, type Result } from "./result";
import { awayOnExpedition } from "./expeditionRoster";
import { startAdaptation } from "./generals";
import { generalSlots } from "./levels";
import { garrisonOf } from "./vassal";
import type { GameState } from "./types";
import { assignCohesion, shiftedCohesion } from "./traditions";

/**
 * 병영 명령(2단계 T22). 기획서 7.1~7.2절.
 * 훈련 방침은 season.ts의 setDrill이 맡는다.
 */

/** 연대 눈금의 끝. 구조 상수다. */
const COHESION_MAX = 100;

/**
 * 장군을 부대에 배속하거나(generalId) 떼어 낸다(null).
 * - 장군은 한 부대에만 붙는다. 다른 부대에 붙어 있던 장군을 옮기면 원래 부대에서 떨어진다.
 * - 새로 배속받은 부대는 연대가 roster.assignGeneralCoh만큼 바뀐다(기획서 7.2절, −12). 떼어 낼 때는 바뀌지 않는다.
 * - 원정에 나가 있는 부대는 바꿀 수 없다.
 */
export function assignGeneral(
  state: GameState,
  unitId: string,
  generalId: string | null,
  content: Content,
): Result<GameState> {
  const unit = state.player.units.find((u) => u.id === unitId);
  if (unit === undefined) return fail("unknownUnit");
  const general = state.player.generals.find((g) => g.id === generalId);
  if (generalId !== null && general === undefined) {
    return fail("unknownGeneral");
  }
  if (general?.retired === true) return fail("generalRetired");
  if (general !== undefined && !canLead(general, content)) return fail("hostageLoyalty");
  const holder =
    generalId === null ? undefined : state.player.units.find((u) => u.generalId === generalId);
  if (
    awayOnExpedition(state, unitId) ||
    (holder !== undefined && awayOnExpedition(state, holder.id))
  ) {
    return fail("unitAway");
  }
  if ((unit.generalId ?? null) === generalId) return ok(state);
  // 장군 슬롯(3단계 T28): 장군이 붙은 부대 수가 늘어나는 경우만 막는다. 옮기기와 바꾸기는 수가 같다.
  const led = state.player.units.filter((u) => u.generalId !== undefined).length;
  if (
    generalId !== null &&
    unit.generalId === undefined &&
    holder === undefined &&
    led >= generalSlots(state, content)
  ) {
    return fail("generalSlots");
  }

  const next = structuredClone(state);
  const u = next.player.units.find((x) => x.id === unitId)!;
  if (holder !== undefined) {
    delete next.player.units.find((x) => x.id === holder.id)!.generalId;
  }
  if (generalId === null) {
    delete u.generalId;
  } else {
    u.generalId = generalId;
    // 적응(3단계 T29): 새 부대에 붙으면 12주 동안 통솔 보정이 없다.
    startAdaptation(
      next.player.generals.find((g) => g.id === generalId)!,
      content,
    );
    u.cohesion = Math.min(COHESION_MAX, shiftedCohesion(u, assignCohesion(u, content), content));
  }
  syncChronicle(next);
  return ok(next);
}

/**
 * 본거지 출전 편성의 한 칸을 다른 부대와 맞바꾼다(5단계 T59: 시장에서 산 부대를 출전에 넣는 길).
 * outId가 서 있던 칸에 inId가 선다. inId가 예비대였으면 그 자리에 outId가 들어가고, 편성 밖이었으면 outId가 편성 밖으로 나간다.
 * 원정에 나가 있거나 주둔 중인 부대는 바꿀 수 없다. 큰 결정을 쓰지 않는다.
 */
export function swapSortie(state: GameState, inId: string, outId: string): Result<GameState> {
  const has = (id: string) => state.player.units.some((u) => u.id === id);
  if (!has(inId) || !has(outId)) return fail("unknownUnit");
  const f = state.player.formation;
  const cell = (Object.keys(f.cells) as (keyof typeof f.cells)[]).find((c) => f.cells[c] === outId);
  if (cell === undefined) return fail("notFielded");
  if (Object.values(f.cells).includes(inId)) return fail("alreadyFielded");
  for (const id of [inId, outId]) {
    if (awayOnExpedition(state, id)) return fail("unitAway");
    if (garrisonOf(state, id) !== undefined) return fail("garrisoned");
  }
  const next = structuredClone(state);
  const nf = next.player.formation;
  nf.cells[cell] = inId;
  nf.reserves = nf.reserves.map((id) => (id === inId ? outId : id));
  return ok(next);
}
