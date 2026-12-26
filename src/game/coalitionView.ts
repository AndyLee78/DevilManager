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
      /** 쳐들어온 나라. 이겼으면 연합이 아직 남아 있고, 졌으면 흩어졌다(Q-058). */
      members: string[];
    };

/** 이번에 바뀐 상태가 알려야 할 일. 없으면 undefined. */
export function coalitionNotice(prev: GameState, next: GameState): CoalitionNotice | undefined {
  const now = next.coalition;
  const old = prev.coalition;
  if (now === undefined) {
    // 땅을 빼앗은 연합은 그 자리에서 흩어진다. 가맹국을 점령해 깨진 때는 땅이 그대로다.
    if (old === undefined || old.phase === "fought") return undefined;
    if (!isTerritory(prev, old.target) || isTerritory(next, old.target)) return undefined;
    const holder = next.occupied?.[old.target];
    return {
      kind: "result",
      target: old.target,
      outcome: holder === undefined ? "vassalLost" : "landLost",
      ...(holder === undefined ? {} : { holder }),
      members: [...old.members],
    };
  }
  const { target } = now;
  const members = [...now.members];
  if (
    now.phase === "declared" &&
    (old === undefined || old.declaredAt.year !== now.declaredAt.year)
  ) {
    return { kind: "declared", target, members, again: old !== undefined };
  }
  if (now.phase !== "fought" || old === undefined || old.phase === "fought") return undefined;
  return { kind: "result", target, outcome: "won", members };
}

/** 지금 무엇을 기다리는가. 방어전을 치르고 난 겨울에는 undefined. */
export function coalitionWaiting(state: GameState): "declared" | "invading" | undefined {
  if (state.coalition?.phase === "declared") return "declared";
  return invasionPending(state) ? "invading" : undefined;
}
