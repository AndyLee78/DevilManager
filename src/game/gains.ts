import type { Content } from "@content/schema";
import { levelForXp, rankForLevel, xpProgress } from "./levels";
import type { GameState, LedgerEntry, LedgerKind, RankId } from "./types";

/**
 * 방금 얻은 것(T158). 앞뒤 상태를 견주어 읽기만 한다. 규칙과 수치를 바꾸지 않고 세이브에 넣지 않는다.
 * 큰 싸움의 보상과 레벨이 조용히 지나가지 않게 화면이 이 결과를 보여 준다.
 */

export interface Gains {
  /** 싸움과 점령으로 들어온 공물. 같은 때 나간 유지비는 세지 않는다. */
  tribute: number;
  xp: number;
  /** 지금 레벨의 경험 막대, 받기 전과 뒤. 레벨은 계절 끝에 정하므로 need를 넘을 수 있다. */
  bar: { from: number; to: number; need: number };
  /** 이 경험으로 계절 끝에 닿는 레벨. 지금보다 높을 때만. */
  level?: number;
  /** 그때 오를 등급. 바뀔 때만. */
  rank?: RankId;
  /** 연대가 오른 부대 수. */
  bonded: number;
}

export interface LevelUp {
  from: number;
  to: number;
  /** 다음 등급과 남은 레벨. 마왕이면 없다. */
  next?: { rank: RankId; left: number };
}

function isReward(kind: LedgerKind): boolean {
  return kind.startsWith("reward.") || kind === "conquest.loot";
}

/** 새로 적힌 전리품의 합. 내역은 계절 끝에만 줄어드니 같은 계절 안에서만 부른다. */
export function rewardBetween(prev: readonly LedgerEntry[], next: readonly LedgerEntry[]): number {
  return next
    .slice(prev.length)
    .reduce((sum, e) => (isReward(e.kind) && e.amount > 0 ? sum + e.amount : sum), 0);
}

function sameSeason(a: GameState, b: GameState): boolean {
  return a.clock.year === b.clock.year && a.clock.season === b.clock.season;
}

/** 한 계절 안에서 경험이나 전리품을 얻었으면 그 내용. 계절이 넘어간 정산은 세지 않는다. */
export function gainsBetween(
  prev: GameState,
  next: GameState,
  content: Content,
): Gains | undefined {
  if (prev.seed !== next.seed || !sameSeason(prev, next)) return undefined;
  const tribute = rewardBetween(prev.log, next.log);
  const xp = next.lord.xp - prev.lord.xp;
  if (tribute <= 0 && xp <= 0) return undefined;
  const { into, need } = xpProgress(next, content);
  const level = levelForXp(next.lord.xp, content);
  const rank = rankForLevel(level, content).id;
  const before = new Map(prev.player.units.map((u) => [u.id, u.cohesion]));
  return {
    tribute,
    xp,
    bar: { from: into - xp, to: into, need },
    ...(level > next.lord.level ? { level } : {}),
    ...(level > next.lord.level && rank !== next.lord.rank ? { rank } : {}),
    bonded: next.player.units.filter((u) => u.cohesion > (before.get(u.id) ?? u.cohesion)).length,
  };
}

/** 등급은 그대로인데 레벨만 올랐으면 그 내용. 등급이 오르면 의식(RankUp)이 알린다. */
export function levelUpBetween(
  prev: GameState,
  next: GameState,
  content: Content,
): LevelUp | undefined {
  if (prev.seed !== next.seed || prev.lord.rank !== next.lord.rank) return undefined;
  if (next.lord.level <= prev.lord.level) return undefined;
  const up = content.campaign.levels.ranks.find((r) => r.level > next.lord.level);
  return {
    from: prev.lord.level,
    to: next.lord.level,
    ...(up === undefined ? {} : { next: { rank: up.id, left: up.level - next.lord.level } }),
  };
}
