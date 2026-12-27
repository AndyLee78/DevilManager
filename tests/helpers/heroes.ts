import { loadContent } from "@content/load";
import type { CellId } from "@engine/battle/types";
import { createRng } from "@engine/rng";
import { HEROES_ID } from "@game/heroParty";
import { arriveScouts, sendScout } from "@game/intel";
import { atRank } from "@game/levels";
import { newGame } from "@game/newGame";
import type { GameState, HeroRaidState } from "@game/types";

const content = loadContent();

/** 용사가 서는 칸. 테스트가 고른 자리라 파티의 순서와 다르다. */
export const HERO_CELLS: Partial<Record<CellId, string>> = {
  F3: "heroA4",
  M5: "heroA2",
  B3: "heroA3",
  M3: "heroA1",
};

/** 용사가 떠난 여름. */
export function heroSummer(phase: HeroRaidState["phase"], party: "A" | "B" = "A"): GameState {
  const s = atRank(newGame(3, content), "demon", content);
  delete s.prologue;
  s.clock.season = 1;
  s.heroRaid = {
    party,
    phase,
    cells: Object.fromEntries(
      Object.entries(HERO_CELLS).map(([c, id]) => [c, id.replace("A", party)]),
    ),
  };
  return s;
}

/** 정찰 한 번을 보내고 바로 도착시킨다. */
export function heroScouted(s: GameState, mode: "scout" | "force", detected = false): GameState {
  const next = structuredClone(s);
  const err = sendScout(next, HEROES_ID, mode, content, createRng(1));
  if (err !== undefined) throw new Error(err);
  next.pendingScouts[0]!.detected = detected;
  arriveScouts(next, 99, content, createRng(2));
  return next;
}

/** 가을 첫머리의 방어전 대기. */
export function heroInvading(s: GameState): GameState {
  const next = structuredClone(s);
  next.heroRaid!.phase = "invading";
  next.clock.season = 2;
  return next;
}
