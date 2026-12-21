import type { DeployView } from "@game/deployView";
import type { BackdropId } from "@render/art/backdrop";

/** 전투가 벌어지는 곳의 배경(T82). 배치 화면과 전투 화면이 함께 쓴다. 탈환전은 성을 되찾는 싸움이라 공성이다. */
export function battleBackdrop(view: Pick<DeployView, "targetKind" | "siege">): BackdropId {
  if (view.targetKind === "dungeon") return "dungeon";
  if (view.targetKind === "prologue" || view.siege !== undefined) return "siege";
  return "field";
}
