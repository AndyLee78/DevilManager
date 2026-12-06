import type { Content } from "@content/schema";
import { fail, ok, type Result } from "./result";
import { startAdaptation } from "./generals";
import { generalSlots } from "./levels";
import type { GameState } from "./types";

/**
 * 병영 명령(2단계 T22). 기획서 7.1~7.2절.
 * 훈련 방침은 season.ts의 setDrill이 맡는다.
 */

/** 연대 눈금의 끝. 구조 상수다. */
const COHESION_MAX = 100;

function awayOnExpedition(state: GameState, unitId: string): boolean {
  const e = state.expedition;
  return (
    e !== null && e.phase !== "done" && (e.units.includes(unitId) || e.reserves.includes(unitId))
  );
}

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
    u.cohesion = Math.min(
      COHESION_MAX,
      Math.max(0, u.cohesion + content.campaign.roster.assignGeneralCoh),
    );
  }
  return ok(next);
}
