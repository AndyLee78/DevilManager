import type { Content } from "@content/schema";
import { defaultSortie } from "@game/expedition";
import { openExpeditions } from "@game/expeditionRoster";
import { mapView } from "@game/forecast";
import type { GoalKey, currentGoal } from "@game/guide";
import { frontLimit } from "@game/levels";
import { expeditionOdds } from "@game/odds";
import { dungeonDef } from "@game/territory";
import type { GameState } from "@game/types";

/** 목표 줄을 누르면 갈 곳(T151). 지도면 고를 노드, 본부면 휴대폰에서 켤 부분을 함께 정한다. */
export type GoalJump =
  { screen: "map"; select?: string } | { screen: "hq"; part: "decide" } | { screen: "expedition" };

/** 본부의 단추로 치르는 목표. 나머지는 지도에서 시작한다. */
const AT_HQ: ReadonlySet<GoalKey> = new Set<GoalKey>([
  "goal.vanguard",
  "goal.emberRest",
  "goal.rebellion",
  "goal.defense",
  "goal.heroDefense",
]);

/** 싸우러 나가서 이루는 목표. 더 나갈 수 없으면 나가 있는 원정으로 간다. */
const BY_MARCH: ReadonlySet<GoalKey> = new Set<GoalKey>([
  "goal.ember",
  "goal.emberRest",
  "goal.fiend",
  "goal.fiendFirst",
  "goal.demonFirst",
  "goal.demonMiddle",
  "goal.demonMore",
  "goal.finale",
]);

/** 이번 계절의 보상을 아직 받지 않은 변방 던전(T168). */
function freshFrontier(state: GameState, content: Content): string | undefined {
  return mapView(state, content).nodes.find(
    (n) =>
      n.kind === "dungeon" &&
      n.locked === undefined &&
      !n.rewardedThisSeason &&
      dungeonDef(n.id, content)?.kind === "frontier",
  )?.id;
}

/** 칠 만한 왕국. 정찰로 안 전력이 우리보다 훨씬 세지 않은 곳 가운데 가장 약한 곳이다(T172). */
function beatableKingdom(state: GameState, content: Content): string | undefined {
  const units = defaultSortie(state, content)?.units ?? [];
  let best: string | undefined;
  let lowest = Infinity;
  for (const n of mapView(state, content).nodes) {
    if (n.kind !== "kingdom" || n.locked !== undefined || n.territory !== undefined) continue;
    if (n.foughtThisSeason) continue;
    const odds = expeditionOdds(state, { kind: "kingdom", id: n.id }, units, content);
    if ((odds.mark === "good" || odds.mark === "even") && odds.theirs! < lowest) {
      best = n.id;
      lowest = odds.theirs!;
    }
  }
  return best;
}

/** 다 이룬 뒤에는 갈 곳이 없다. */
export function goalJump(
  state: GameState,
  goal: ReturnType<typeof currentGoal>,
  content: Content,
): GoalJump | undefined {
  if (goal.key === "goal.demonDone") return undefined;
  if (BY_MARCH.has(goal.key) && openExpeditions(state).length >= frontLimit(state, content)) {
    return { screen: "expedition" };
  }
  if (AT_HQ.has(goal.key)) return { screen: "hq", part: "decide" };
  const select =
    goal.key === "goal.ember"
      ? freshFrontier(state, content)
      : goal.key === "goal.fiendFirst"
        ? (beatableKingdom(state, content) ?? freshFrontier(state, content))
        : goal.key === "goal.fiend"
          ? beatableKingdom(state, content)
          : goal.key === "goal.heroes"
            ? content.map.nodes.find((n) => n.kind === "home")?.id
            : goal.kingdomId;
  return select === undefined ? { screen: "map" } : { screen: "map", select };
}
