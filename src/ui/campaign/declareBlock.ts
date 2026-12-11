import type { Content } from "@content/schema";
import { defaultSortie } from "@game/expedition";
import { openExpeditions } from "@game/expeditionRoster";
import { frontLimit } from "@game/levels";
import type { GameState } from "@game/types";

/**
 * 원정 선포를 막는 2개 전선 쪽 까닭(5단계 T52). 문자열 키를 돌려주고, 막히지 않으면 undefined.
 * 그 대상에 이미 원정이 있거나, 전선이 다 찼거나, 본거지에 출전 11개를 낼 부대가 없을 때다.
 */
export function declareBlock(
  game: GameState,
  nodeId: string,
  content: Content,
): string | undefined {
  const open = openExpeditions(game);
  if (open.some((e) => e.targetId === nodeId)) return "error.sameKingdomTwice";
  if (open.length >= frontLimit(game, content)) return "error.expeditionBusy";
  if (defaultSortie(game, content) === undefined) return "ui.map.noSortie";
  return undefined;
}
