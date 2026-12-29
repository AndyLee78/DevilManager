import type { Content } from "@content/schema";
import { coalitionChance } from "./coalition";
import { knownRaid } from "./heroParty";
import { heroChance } from "./heroes";
import { isWary } from "./intel";
import { addNews } from "./news";
import { territoryKind } from "./territory";
import type { GameState } from "./types";
import { unrestOutlook } from "./vassal";

/**
 * 위협도(기획서 21.1절, Q-053). 0~100. 정복이 올리고 해마다 봄에 준다.
 *
 * 봄의 순서: 줄어듦 → 속국이 한 해 내내 잠잠했으면 더 줄어듦 → 가진 땅의 바닥까지 올림.
 * 바닥은 봄에만 맞춘다. 그래서 바닥보다 낮은 옛 세이브도 연 직후에는 그대로다.
 */

const MAX = 100;
const SEASONS = 4;

function clamp(v: number): number {
  return Math.max(0, Math.min(MAX, v));
}

/** 위협도를 올리거나 내린다. 문턱을 넘으면 소식으로 알린다(T115). state를 직접 바꾼다. */
export function addThreat(state: GameState, amount: number, content: Content): void {
  setThreat(state, clamp(state.lord.threat + amount), content);
}

/** 위협도를 내린다(용사 격퇴, T117). 가진 땅의 바닥 아래로는 내리지 않는다. state를 직접 바꾼다. */
export function easeThreat(state: GameState, amount: number, content: Content): void {
  setThreat(state, easedThreat(state, amount, content), content);
}

/** 그만큼 줄이면 될 위협도. 화면이 미리 보일 때도 읽는다. */
export function easedThreat(state: GameState, amount: number, content: Content): number {
  const now = state.lord.threat;
  return Math.max(Math.min(now, threatFloor(state, content)), now - amount);
}

function setThreat(state: GameState, next: number, content: Content): void {
  const before = state.lord.threat;
  state.lord.threat = next;
  const { wary, coalition, hero } = content.campaign.threat;
  const c = state.clock;
  for (const [key, at] of [
    ["wary", wary.at],
    ["coalition", coalition.at],
    ["hero", hero.at],
  ] as const) {
    if (before >= at || next < at) continue;
    addNews(
      state,
      [
        {
          id: `news-${c.year}-${c.season}-${c.week}-threat-${key}`,
          when: { ...c },
          kind: "war",
          textKey: `news.war.threat.${key}`,
          params: {},
          confirmed: true,
          wrong: false,
        },
      ],
      c,
    );
  }
}

/** 가진 땅의 바닥: 멸망 영지와 속국의 수로 정한다. */
export function threatFloor(state: Pick<GameState, "territories">, content: Content): number {
  const f = content.campaign.threat.floor;
  let sum = 0;
  for (const t of Object.values(state.territories)) {
    const kind = territoryKind(t);
    sum += kind === "ruined" ? f.ruin : f[kind];
  }
  return clamp(sum);
}

function calmNow(unrests: readonly number[], content: Content): boolean {
  if (unrests.length === 0) return false;
  const avg = unrests.reduce((a, b) => a + b, 0) / unrests.length;
  return avg < content.campaign.threat.calm.unrestBelow;
}

function vassalIds(state: GameState): string[] {
  return Object.values(state.territories)
    .filter((t) => t.status === "vassal")
    .map((t) => t.kingdomId);
}

/** 계절 끝, 불만 판정 다음: 속국 불만의 평균이 낮았던 계절을 센다. state를 직접 바꾼다. */
export function markCalmSeason(state: GameState, content: Content): void {
  const unrests = vassalIds(state).map((id) => state.territories[id]!.unrest ?? 0);
  if (calmNow(unrests, content)) state.lord.calmSeasons = (state.lord.calmSeasons ?? 0) + 1;
}

function springThreat(state: GameState, calm: boolean, content: Content): number {
  const t = content.campaign.threat;
  const eased = state.lord.threat - t.yearlyDecay - (calm ? t.calm.amount : 0);
  return Math.max(threatFloor(state, content), clamp(eased));
}

/** 해마다 봄. state를 직접 바꾼다. */
export function settleThreat(state: GameState, content: Content): void {
  const calm = (state.lord.calmSeasons ?? 0) >= SEASONS;
  setThreat(state, springThreat(state, calm, content), content);
  delete state.lord.calmSeasons;
}

export interface ThreatOutlook {
  now: number;
  /** 지금대로 봄을 맞을 때의 값. 그사이의 점령과 반란은 넣지 않는다. */
  next: number;
  decay: number;
  /** 속국이 한 해 내내 잠잠해서 더 줄어드는 몫. 올해 이미 놓쳤으면 0. */
  calm: number;
  floor: number;
  wary: boolean;
  /** 지금대로면 다음 봄에 연합군이 생길 확률. 이미 있거나 생길 수 없으면 0(T115). */
  coalition: number;
  /** 지금대로면 다음 봄에 용사가 떠날 확률(T118). 연합군이 생기면 그해에는 오지 않는다. */
  heroes: number;
}

/** 본부에 보이는 위협도의 내역. */
export function threatOutlook(state: GameState, content: Content): ThreatOutlook {
  const t = content.campaign.threat;
  const unrests = vassalIds(state).map((id) => unrestOutlook(state, id, content).next);
  const calm = (state.lord.calmSeasons ?? 0) >= state.clock.season && calmNow(unrests, content);
  const next = springThreat(state, calm, content);
  return {
    now: state.lord.threat,
    next,
    decay: t.yearlyDecay,
    calm: calm ? t.calm.amount : 0,
    floor: threatFloor(state, content),
    wary: isWary(state.lord, content),
    coalition: coalitionChance(state, content, next),
    // 떠난 것을 아직 모르는 원정이 있어도 없는 것처럼 센다. 확률이 0이 되면 그것으로 들킨다.
    heroes: heroChance({ ...state, heroRaid: knownRaid(state) }, content, next),
  };
}
