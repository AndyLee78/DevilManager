import type { Content } from "@content/schema";
import { heroesComing, knownRaid } from "./heroParty";
import { powersSealedUntil, unlockedPowers } from "./powers";
import type { Clock, GameState } from "./types";

/** 용사 원정의 창(T118)이 읽는 요약. 소식으로 알려진 것과 이미 일어난 일만 담는다. 칸은 담지 않는다. */
export type HeroesNotice =
  | { kind: "declared"; party: string; heroes: string[] }
  | {
      kind: "result";
      party: string;
      outcome: "won" | "lost";
      /** 이번에 쓰러져 다시 오지 않는 용사. */
      fallen: string[];
      /** 물러간 용사. */
      left: string[];
      /** 처음 격퇴해 얻은 유물(T132). 이미 있던 파티면 없다. */
      relic?: string;
      /** 진 값으로 무너진 시설. 무너질 것이 없었으면 "none". */
      ruined?: "wall" | "training" | "barracks" | "none";
      /** 져서 봉인된 권능이 풀리는 때(T121). 열린 권능이 없으면 없다. */
      sealedUntil?: Clock;
    };

const RESULT = /^news\.war\.heroes\.(won|lost)(?:\.(wall|training|barracks|none))?$/;

/** 이번에 바뀐 상태가 알려야 할 일. 없으면 undefined. */
export function heroesNotice(
  prev: GameState,
  next: GameState,
  content: Content,
): HeroesNotice | undefined {
  const now = knownRaid(next);
  if (now !== undefined) {
    if (knownRaid(prev) !== undefined) return undefined;
    return {
      kind: "declared",
      party: now.party,
      heroes: heroesComing(now, content).map((m) => m.id),
    };
  }
  const old = prev.heroRaid;
  if (old === undefined || next.heroRaid !== undefined) return undefined;
  // 이겼는지와 무엇이 무너졌는지는 그 순간의 소식에 있다. 싸울 부대가 없어 그냥 진 때도 같다.
  const known = new Set(prev.news.map((n) => n.id));
  const end = next.news
    .filter((n) => !known.has(n.id))
    .map((n) => RESULT.exec(n.textKey))
    .find((m) => m !== null);
  if (end === undefined) return undefined;
  const before = new Set(prev.fallenHeroes ?? []);
  const dead = new Set((next.fallenHeroes ?? []).filter((id) => !before.has(id)));
  const came = heroesComing(old, content).map((m) => m.id);
  const ruined = end[2] as Extract<HeroesNotice, { kind: "result" }>["ruined"];
  const sealed = unlockedPowers(next, content).length > 0 ? powersSealedUntil(next) : undefined;
  const relic = next.player.relics?.find((id) => prev.player.relics?.includes(id) !== true);
  return {
    kind: "result",
    party: old.party,
    outcome: end[1] as "won" | "lost",
    fallen: came.filter((id) => dead.has(id)),
    left: came.filter((id) => !dead.has(id)),
    ...(relic === undefined ? {} : { relic }),
    ...(ruined === undefined ? {} : { ruined }),
    ...(end[1] === "won" || sealed === undefined ? {} : { sealedUntil: sealed }),
  };
}
