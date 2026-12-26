import { invasionPending } from "./homeBattle";
import { isTerritory } from "./territory";
import type { GameState } from "./types";

/** 연합군 화면(T115)이 읽는 요약. 선전포고로 알려진 것과 이미 일어난 일만 담는다. 편성은 리포트로만 보인다. */

export type CoalitionNotice =
  /** 봄의 선전포고. */
  | { kind: "declared"; target: string; members: string[]; again: boolean }
  /** 방어전의 결과. 싸울 부대가 없어 그냥 잃은 때도 같다. */
  | {
      kind: "result";
      target: string;
      outcome: "won" | "vassalLost" | "landLost";
      /** 멸망 영지를 빼앗은 나라. */
      holder?: string;
      /** 남은 연합의 가맹국. 방어전 직후에는 늘 남아 있다. */
      members: string[];
      /** 한 번이라도 져서 봄마다 깨질 수 있다. */
      shaken: boolean;
    };

/** 이번에 바뀐 상태가 알려야 할 일. 없으면 undefined. */
export function coalitionNotice(prev: GameState, next: GameState): CoalitionNotice | undefined {
  const now = next.coalition;
  if (now === undefined) return undefined;
  const old = prev.coalition;
  const { target } = now;
  const members = [...now.members];
  if (
    now.phase === "declared" &&
    (old === undefined || old.declaredAt.year !== now.declaredAt.year)
  ) {
    return { kind: "declared", target, members, again: old !== undefined };
  }
  if (now.phase !== "fought" || old === undefined || old.phase === "fought") return undefined;
  const holder = next.occupied?.[target];
  const outcome = isTerritory(next, target)
    ? "won"
    : holder === undefined
      ? "vassalLost"
      : "landLost";
  return {
    kind: "result",
    target,
    outcome,
    ...(holder === undefined ? {} : { holder }),
    members,
    shaken: now.beaten === true,
  };
}

/** 지금 무엇을 기다리는가. 방어전을 치르고 난 겨울에는 undefined. */
export function coalitionWaiting(state: GameState): "declared" | "invading" | undefined {
  if (state.coalition?.phase === "declared") return "declared";
  return invasionPending(state) ? "invading" : undefined;
}
