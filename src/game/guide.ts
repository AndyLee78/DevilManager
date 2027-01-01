import type { Content } from "@content/schema";
import { annualPicksLeft } from "./council";
import { battleExpedition, openExpeditions } from "./expeditionRoster";
import { buildError } from "./facilities";
import { independentKingdoms, isFinale, lastKingdom } from "./finale";
import { shortestPath } from "./expedition";
import { seasonSettleTotal } from "./forecast";
import { unitsGauge } from "./intel";
import { hasBeatenKingdom, kingdomSizeOpen, rankAtLeast, rankDef } from "./levels";
import { heroesPending, invasionPending } from "./homeBattle";
import { unlockedPowers } from "./powers";
import { KEEP_ID, prologuePending } from "./prologue";
import { isAdjacent } from "./territory";
import type { GameState, GeneralState, GuideState } from "./types";
import { vanguardPending } from "./vanguard";

/**
 * 진행 안내(캠페인 도입 4절). 처음 일어나는 일에만 시작 가신이 한두 줄로 말한다.
 * 규칙을 바꾸지 않고, 버튼을 잠그지 않는다. 본 것과 끄기는 세이브의 guide에 둔다.
 * 어떤 안내를 띄울지와 지금 목표는 여기서 계산하고, 화면은 그 결과만 보인다.
 */

export const GUIDE_IDS = [
  "hqFirst",
  "rebellionFirst",
  "defenseFirst",
  "coalitionFirst",
  "heroDefenseFirst",
  "heroesFirst",
  "debtFirst",
  "vanguardFirst",
  "conquestChoice",
  "siegeFirst",
  // 봄에만 고를 수 있어 등급이나 시설 안내보다 먼저 말한다(T176).
  "councilFirst",
  "demonUp",
  "rankUp",
  "powerFirst",
  "workshopFirst",
  "deployColumns",
  "deployBoss",
  "deployOverlap",
  "cohesionLesson",
  "cohesionUp",
  "vassalFirst",
  "reportFirst",
  "reportStale",
  "kingdomWar",
  "scoutSuggest",
  "trainingPolicy",
  "facilities",
  "rankGoal",
  "familyFirst",
  "affinityFirst",
  "marketFirst",
  "staffFirst",
  "secondFront",
] as const;

export type GuideId = (typeof GUIDE_IDS)[number];

/** 화자: 전열 가신(배치와 전투), 후열 가신(정찰과 경영). */
export type GuideSpeaker = "front" | "back";

const SPEAKER: Record<GuideId, GuideSpeaker> = {
  hqFirst: "back",
  rebellionFirst: "front",
  defenseFirst: "front",
  coalitionFirst: "back",
  heroDefenseFirst: "front",
  heroesFirst: "back",
  debtFirst: "back",
  vanguardFirst: "front",
  conquestChoice: "back",
  siegeFirst: "front",
  demonUp: "back",
  rankUp: "back",
  powerFirst: "front",
  workshopFirst: "back",
  deployColumns: "front",
  deployBoss: "front",
  deployOverlap: "front",
  cohesionLesson: "front",
  cohesionUp: "front",
  vassalFirst: "back",
  reportFirst: "back",
  reportStale: "back",
  kingdomWar: "front",
  scoutSuggest: "back",
  trainingPolicy: "front",
  facilities: "back",
  rankGoal: "back",
  familyFirst: "back",
  affinityFirst: "back",
  marketFirst: "back",
  councilFirst: "back",
  staffFirst: "back",
  secondFront: "front",
};

/**
 * 미룰 수 없는 안내(T157): 지금 답하거나 준비해야 하는 일과, 배치 화면에서 바로 쓰는 말.
 * 나머지는 한 화면에서 잇따라 뜨지 않고 다음 화면이나 다음 계절을 기다린다.
 */
const URGENT: ReadonlySet<GuideId> = new Set<GuideId>([
  "rebellionFirst",
  "defenseFirst",
  "coalitionFirst",
  "heroDefenseFirst",
  "heroesFirst",
  "debtFirst",
  "vanguardFirst",
  "conquestChoice",
  "siegeFirst",
  "powerFirst",
  "deployColumns",
  "deployBoss",
  "deployOverlap",
]);

/** 배치 화면의 안내는 전장 위에 뜬다. 그 전투에 쓸 말만 하고 나머지는 나온 뒤에 한다(T157). */
const ON_DEPLOY: ReadonlySet<GuideId> = new Set<GuideId>([
  "rebellionFirst",
  "defenseFirst",
  "heroDefenseFirst",
  "powerFirst",
  "deployColumns",
  "deployBoss",
  "deployOverlap",
]);

/** 안내가 뜨는 화면. 화면 이름은 UI의 것이지만 여기서는 문자열로만 본다. */
export type GuideView =
  "hq" | "deploy" | "expedition" | "barracks" | "family" | "council" | "other";

export function guideState(state: GameState): GuideState {
  return state.guide ?? { seen: [], off: false };
}

export function guideSpeaker(id: GuideId): GuideSpeaker {
  return SPEAKER[id];
}

function seenSet(state: GameState): Set<string> {
  return new Set(guideState(state).seen);
}

/** 안내마다 계기. 화면과 상태만 본다. */
function triggered(
  id: GuideId,
  state: GameState,
  view: GuideView,
  seen: ReadonlySet<string>,
  content: Content,
): boolean {
  // 원정이 둘이면(5단계 T52) 전투를 기다리는 원정, 없으면 선포 순서가 앞선 원정을 본다.
  const exp = battleExpedition(state) ?? state.expeditions[0] ?? null;
  const reports = Object.values(state.intel);
  switch (id) {
    case "hqFirst":
      return view === "hq";
    case "rebellionFirst":
      return state.rebellions.length > 0;
    case "defenseFirst":
      return invasionPending(state);
    case "coalitionFirst":
      return state.coalition?.phase === "declared";
    case "heroDefenseFirst":
      return heroesPending(state);
    case "heroesFirst":
      return state.heroRaid?.phase === "declared";
    case "debtFirst":
      // 참모의 추천(staffAdvice)과 같은 기준: 계절 끝 정산 뒤의 잔액.
      return state.tribute + seasonSettleTotal(state, content) < 0;
    case "vanguardFirst":
      return vanguardPending(state) && view === "hq";
    case "conquestChoice":
      return exp?.phase === "conquest";
    case "siegeFirst":
      return exp?.phase === "siege";
    case "demonUp":
      return rankAtLeast(state.lord.rank, "demon", content);
    case "rankUp":
      return rankAtLeast(state.lord.rank, "fiend", content);
    case "powerFirst":
      return view === "deploy" && unlockedPowers(state, content).length > 0;
    case "workshopFirst":
      // 지을 수 있게 된 뒤 처음으로. 공물이 모이거나 다른 공사가 끝나기를 기다린다.
      return (
        (view === "hq" || view === "barracks") &&
        buildError(state, "workshop", content) === undefined
      );
    case "deployColumns":
      return view === "deploy";
    case "deployBoss":
      // 탈환전(T49)이 첫 우두머리 전투다.
      return (
        view === "deploy" &&
        (prologuePending(state) || (exp?.targetKind === "dungeon" && exp.phase === "battle"))
      );
    case "deployOverlap":
      return view === "deploy";
    case "cohesionLesson":
      return view === "expedition" && exp?.result?.won === false;
    case "cohesionUp":
      return view === "expedition" && exp?.result?.won === true;
    case "vassalFirst":
      return Object.values(state.territories).some((t) => t.status === "vassal");
    case "reportFirst":
      return reports.length > 0;
    case "reportStale":
      // 계절이 바뀌어 등급이 내려간 리포트(발각으로 낮게 찍힌 것은 빼려고 찍은 계절과 비교한다).
      return reports.some(
        (r) =>
          r.level < r.takenLevel &&
          (r.takenAt.year !== state.clock.year || r.takenAt.season !== state.clock.season),
      );
    case "kingdomWar":
      return view === "hq" && seen.has("rankUp") && rankAtLeast(state.lord.rank, "fiend", content);
    case "scoutSuggest":
      return (
        view === "hq" &&
        reports.length === 0 &&
        state.pendingScouts.length === 0 &&
        state.decisionsLeft > 0 &&
        openExpeditions(state).length === 0 &&
        Object.values(state.dungeons).some((d) => d.lastRewardAt !== null)
      );
    case "trainingPolicy":
      return (
        state.clock.year > content.campaign.start.year ||
        state.clock.season > 0 ||
        view === "barracks"
      );
    case "facilities":
      return view === "barracks";
    case "rankGoal":
      return state.lord.rank === "ember" && state.lord.level >= 3;
    case "familyFirst":
      // 탈환 뒤 가문 화면 첫 진입(캠페인 도입 4절).
      return view === "family" && state.family.some((m) => m.kingdomId === KEEP_ID);
    case "affinityFirst":
      return state.family.some(
        (m) =>
          m.joinedBy === "hostage" &&
          m.marriedAt === undefined &&
          m.affinity >= content.campaign.marriage.minAffinity,
      );
    // 5단계(T59): 시장이 열리는 흉마귀, 평의회 첫 화면(또는 과제를 고를 수 있는 봄의 본부), 첫 은퇴 장군, 두 전선의 상급 악마.
    case "marketFirst":
      return rankAtLeast(state.lord.rank, content.campaign.market.rank, content);
    case "councilFirst":
      return (
        !prologuePending(state) &&
        (view === "council" || (view === "hq" && annualPicksLeft(state) > 0))
      );
    case "staffFirst":
      return state.player.generals.some((g) => g.retired);
    case "secondFront":
      return rankAtLeast(state.lord.rank, "archdemon", content);
  }
}

/**
 * 지금 띄울 안내. 끄였거나 띄울 것이 없으면 undefined. GUIDE_IDS 순서가 우선순위다.
 * resting이면 이 화면에서 방금 하나를 읽었다. 미룰 수 없는 안내만 띄운다(T157).
 */
export function nextGuide(
  state: GameState,
  view: GuideView,
  content: Content,
  resting = false,
): GuideId | undefined {
  const g = guideState(state);
  if (g.off) return undefined;
  const seen = seenSet(state);
  return GUIDE_IDS.find(
    (id) =>
      !seen.has(id) &&
      (!resting || URGENT.has(id)) &&
      (view !== "deploy" || ON_DEPLOY.has(id)) &&
      triggered(id, state, view, seen, content),
  );
}

/**
 * 안내 글의 열쇠. 우두머리의 왕관은 탈환전에서만 배치 화면에 보인다(T102).
 * 던전에서는 싸움이 시작되어야 보이므로 다른 글로 말한다(T179).
 */
export function guideTextKey(state: GameState, id: GuideId): string {
  return id === "deployBoss" && !prologuePending(state)
    ? "tutorial.deployBossHidden"
    : `tutorial.${id}`;
}

function withGuide(state: GameState, guide: GuideState): GameState {
  return { ...state, guide };
}

/** 안내를 본 것으로 남긴다. */
export function markGuideSeen(state: GameState, id: GuideId): GameState {
  const g = guideState(state);
  if (g.seen.includes(id)) return state;
  return withGuide(state, { ...g, seen: [...g.seen, id] });
}

export function setGuideOff(state: GameState, off: boolean): GameState {
  return withGuide(state, { ...guideState(state), off });
}

/** 안내 다시 보기: 본 기록을 지우고 켠다. */
export function resetGuide(state: GameState): GameState {
  return withGuide(state, { seen: [], off: false });
}

/** 화자가 될 장군: 시작 가신 중 그 열의 현역, 없으면 아무 현역. 없으면 undefined. */
export function guideSpeakerGeneral(
  state: GameState,
  speaker: GuideSpeaker,
): GeneralState | undefined {
  const active = state.player.generals.filter((g) => !g.retired);
  const row = speaker === "front" ? "F" : "B";
  return (
    active.find((g) => g.origin === "retainer" && g.naturalRow === row) ??
    active.find((g) => g.origin === "retainer") ??
    active[0]
  );
}

export type GoalKey =
  | "goal.ember"
  | "goal.emberRest"
  | "goal.fiend"
  | "goal.fiendFirst"
  | "goal.demonFirst"
  | "goal.demonMiddle"
  | "goal.demonMore"
  | "goal.demonDone"
  | "goal.finaleWait"
  | "goal.finale"
  | "goal.rebellion"
  | "goal.defense"
  | "goal.coalition"
  | "goal.heroDefense"
  | "goal.heroes"
  | "goal.vanguard";

/**
 * 다음 상대로 권할 중견국(T164, Q-111): 선포할 수 있는 곳 가운데 가장 가까운 나라다.
 * 리포트의 전력 눈금이 우리 출전 부대보다 높은 나라는 권하지 않는다.
 * 하나를 차지한 뒤에도 권한다. 첫 나라에서 그치면 5~7년 차가 그대로 쉬웠다(98%).
 */
function middleGoal(state: GameState, content: Content): string | undefined {
  const middles = content.kingdoms.filter((k) => k.size === "middle").map((k) => k.id);
  const cells = new Set(Object.values(state.player.formation.cells));
  const ours = unitsGauge(
    state.player.units.filter((u) => cells.has(u.id)),
    content,
  );
  let best: string | undefined;
  let bestWeeks = Infinity;
  for (const id of middles) {
    if (!kingdomSizeOpen(state, id, content) || !isAdjacent(state, id, content)) continue;
    if ((state.intel[id]?.snapshot.powerGauge ?? 0) > ours) continue;
    const weeks = shortestPath(id, content)?.weeks ?? Infinity;
    if (weeks < bestWeeks) {
      best = id;
      bestWeeks = weeks;
    }
  }
  return best;
}

/** 이번 계절의 변방 던전 보상을 모두 받았는가(T168). 다시 깨면 경험이 줄고 공물은 없다(기획서 14장). */
function frontierRewarded(state: GameState, content: Content): boolean {
  return content.dungeons
    .filter((d) => d.kind === "frontier")
    .every((d) => {
      const at = state.dungeons[d.id]?.lastRewardAt;
      return at != null && at.year === state.clock.year && at.season === state.clock.season;
    });
}

/** 지금 목표 한 줄(캠페인 도입 4절 「지금 목표 줄」). 문자열 키와 인자. kingdomId는 목표로 삼는 왕국이다. */
export function currentGoal(
  state: GameState,
  content: Content,
): { key: GoalKey; params: Record<string, number>; kingdomId?: string } {
  if (state.rebellions.length > 0) return { key: "goal.rebellion", params: {} };
  const c = state.coalition;
  if (c !== undefined && invasionPending(state)) {
    return { key: "goal.defense", params: {}, kingdomId: c.target };
  }
  if (heroesPending(state)) return { key: "goal.heroDefense", params: {} };
  if (vanguardPending(state)) return { key: "goal.vanguard", params: {} };
  if (c?.phase === "declared") {
    return { key: "goal.coalition", params: {}, kingdomId: c.target };
  }
  if (state.heroRaid?.phase === "declared") return { key: "goal.heroes", params: {} };
  const level = state.lord.level;
  if (!rankAtLeast(state.lord.rank, "fiend", content)) {
    return {
      key: frontierRewarded(state, content) ? "goal.emberRest" : "goal.ember",
      params: { level, need: rankDef("fiend", content).level },
    };
  }
  if (!rankAtLeast(state.lord.rank, "demon", content)) {
    // 아직 왕국을 이기지 못했으면 변방 던전이 열려 있다(T172).
    if (!hasBeatenKingdom(state)) return { key: "goal.fiendFirst", params: {} };
    return { key: "goal.fiend", params: { level, need: rankDef("demon", content).level } };
  }
  const owned = Object.keys(state.territories).length;
  const middle = middleGoal(state, content);
  if (owned === 0 && middle === undefined) return { key: "goal.demonFirst", params: {} };
  // 엔딩 뒤에 속국이 독립해도 최종전을 다시 말하지 않는다(T108).
  const last = state.ending === undefined ? lastKingdom(state, content) : undefined;
  if (last !== undefined) {
    return isFinale(state, last, content)
      ? { key: "goal.finale", params: {}, kingdomId: last }
      : {
          key: "goal.finaleWait",
          params: { level, need: rankDef(content.campaign.levels.finaleRank, content).level },
          kingdomId: last,
        };
  }
  if (middle !== undefined) return { key: "goal.demonMiddle", params: {}, kingdomId: middle };
  const left = independentKingdoms(state, content).length;
  return left > 0
    ? { key: "goal.demonMore", params: { n: left } }
    : { key: "goal.demonDone", params: {} };
}
