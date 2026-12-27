import type { Content } from "@content/schema";
import type { DeployView } from "@game/deployView";
import { remnantKingdom } from "@game/territory";
import type { Coat } from "@render/art/flag";
import type { BackdropId } from "@render/art/backdrop";

/**
 * 전투가 벌어지는 곳의 배경(T82). 배치 화면과 전투 화면이 함께 쓴다. 탈환전은 성을 되찾는 싸움이라 공성이고,
 * 연합군(T115)과 용사(T117)를 막는 싸움은 성벽이 우리 뒤에 있다.
 */
export function battleBackdrop(view: Pick<DeployView, "targetKind" | "siege">): BackdropId {
  if (view.targetKind === "dungeon") return "dungeon";
  if (view.targetKind === "coalition" || view.targetKind === "heroes") return "defense";
  if (view.targetKind === "prologue" || view.siege !== undefined) return "siege";
  return "field";
}

/**
 * 적의 소속색(T83). 반란군과 잔당은 그 왕국의 색을 입는다. 탈환전의 적은 교단의 수비대고 용사도 교단이 보낸다.
 * 연합군은 부대마다 색이 다르므로(nations.ts) 여기서는 앞장선 나라의 색이다.
 */
export function enemyCoat(
  view: Pick<DeployView, "targetKind" | "targetId" | "members">,
  content: Content,
): Coat {
  if (view.targetKind === "prologue" || view.targetKind === "heroes") {
    return content.campaign.armyColors.church;
  }
  const id =
    view.targetKind === "dungeon"
      ? remnantKingdom(view.targetId)
      : view.targetKind === "coalition"
        ? view.members?.[0]
        : view.targetId;
  return content.kingdoms.find((k) => k.id === id)?.colors ?? content.campaign.armyColors.dungeon;
}
