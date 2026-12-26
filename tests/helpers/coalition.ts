import type { Content } from "@content/schema";
import { atRank } from "@game/levels";
import { newGame } from "@game/newGame";
import type { CoalitionState, GameState } from "@game/types";

/** 연합군이 선전포고한 판(T115). 노리는 곳은 속국 하나다. */
export function declaredGame(
  content: Content,
  over: { target?: string; members?: string[]; ruined?: boolean; seed?: number } = {},
): GameState {
  const s = atRank(newGame(over.seed ?? 3, content), "demon", content);
  delete s.prologue;
  s.tribute = 1000;
  const target = over.target ?? "kron";
  s.territories[target] = {
    kingdomId: target,
    status: over.ruined === true ? "ruined" : "vassal",
    since: { ...s.clock },
    garrison: [],
    ...(over.ruined === true ? {} : { unrest: 0, tax: content.campaign.conquest.vassalTax }),
  };
  if (over.ruined === true) {
    Object.assign(s.kingdoms[target]!, {
      units: [],
      generals: [],
      royals: [],
      formation: { cells: {}, reserves: [] },
    });
  }
  s.coalition = {
    members: over.members ?? ["bern", "harmat"],
    target,
    phase: "declared",
    declaredAt: { ...s.clock },
    tactic: "wings" satisfies CoalitionState["tactic"],
  };
  return s;
}
