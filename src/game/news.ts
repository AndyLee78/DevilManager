import type { Content } from "@content/schema";
import type { Rng } from "@engine/rng";
import { TACTIC_IDS } from "./formation";
import { kingdomContext, tacticWeights } from "./kingdomAi";
import { isRuined } from "./territory";
import type { Clock, GameState, NewsItem, TacticId } from "./types";

/**
 * 소식(2단계 T18). 기획서 11.4절.
 * 2단계에는 첩보관이 없어 모든 소식이 소문이고, rumorWrong 확률로 틀린다.
 * 이적(transfer)과 인물(person)은 2단계에 일어나지 않아 만들지 않는다.
 */

/** 소식은 최근 4계절분만 둔다(데이터 명세 8.4). */
const KEEP_SEASONS = 4;

function seasonIndex(c: Clock): number {
  return c.year * 4 + c.season;
}

/** 틀린 소문이 가리킬 왕국. 멸망한 곳은 빼되(T157), 남는 곳이 없으면 모두에서 고른다. 난수는 늘 한 번 쓴다. */
function otherKingdom(state: GameState, ids: readonly string[], not: string, rng: Rng): string {
  const alive = ids.filter((id) => !isRuined(state, id));
  return pickOther(alive.some((id) => id !== not) ? alive : ids, not, rng);
}

function pickOther<T>(items: readonly T[], not: T, rng: Rng): T {
  const others = items.filter((x) => x !== not);
  return others[rng.int(0, others.length - 1)]!;
}

/** 그 왕국의 문화 성향에서 가장 큰 전술. 플레이어 배치에 맞선 평가(Q-037)는 넣지 않는다. */
export function trendTactic(state: GameState, kingdomId: string, content: Content): TacticId {
  const w = tacticWeights(
    state.kingdoms[kingdomId]!,
    kingdomContext(state, kingdomId, content),
    content,
  );
  let best: TacticId = TACTIC_IDS[0]!;
  for (const t of TACTIC_IDS) if (w[t] > w[best]) best = t;
  return best;
}

interface Draft {
  kind: NewsItem["kind"];
  textKey: string;
  params: Record<string, string | number>;
  /** 틀린 소문으로 바꾸는 법. */
  falsify: (rng: Rng) => Record<string, string | number>;
}

function drafts(state: GameState, content: Content): { events: Draft[]; trends: Draft[] } {
  const kingdomIds = content.kingdoms.map((k) => k.id);
  const dungeonIds = content.dungeons.map((d) => d.id);
  // 틀린 소문은 시련 던전(T147)으로 잘못 퍼지지 않는다. 군주의 혈족만 드나드는 곳이다.
  const rumored = content.dungeons.filter((d) => d.kind !== "trial").map((d) => d.id);
  const now = seasonIndex(state.clock);

  const events: Draft[] = [];
  for (const b of state.battleHistory) {
    if (seasonIndex(b.when) !== now) continue;
    if (kingdomIds.includes(b.kingdomId)) {
      events.push({
        kind: "war",
        textKey: b.won ? "news.war.playerWon" : "news.war.playerLost",
        params: { kingdom: b.kingdomId },
        falsify: (rng) => ({ kingdom: otherKingdom(state, kingdomIds, b.kingdomId, rng) }),
      });
    } else if (dungeonIds.includes(b.kingdomId)) {
      events.push({
        kind: "dungeon",
        textKey: b.won ? "news.dungeon.cleared" : "news.dungeon.held",
        params: { dungeon: b.kingdomId },
        falsify: (rng) => ({ dungeon: pickOther(rumored, b.kingdomId, rng) }),
      });
    }
  }

  // 멸망한 왕국은 소식에서 빠진다(T32).
  const trends: Draft[] = kingdomIds
    .filter((id) => state.kingdoms[id] !== undefined && !isRuined(state, id))
    .map((id) => {
      const tactic = trendTactic(state, id, content);
      return {
        kind: "trend" as const,
        textKey: "news.trend",
        params: { kingdom: id, tactic },
        falsify: (rng: Rng) => ({ kingdom: id, tactic: pickOther(TACTIC_IDS, tactic, rng) }),
      };
    });
  return { events, trends };
}

/**
 * 이번 계절 끝의 소식 3~6줄. 실제 사건(전쟁, 던전)을 먼저 싣고 경향으로 채운다.
 * 소식의 때는 그 소식이 들어오는 다음 계절의 시작이다.
 */
export function generateNews(
  state: GameState,
  content: Content,
  rng: Rng,
  arrivesAt: Clock,
): NewsItem[] {
  const n = content.campaign.news;
  const want = rng.int(n.perSeason[0], n.perSeason[1]);
  const { events, trends } = drafts(state, content);
  const shuffled = [...trends];
  for (let i = shuffled.length - 1; i > 0; i -= 1) {
    const j = rng.int(0, i);
    [shuffled[i], shuffled[j]] = [shuffled[j]!, shuffled[i]!];
  }
  const chosen = [...events, ...shuffled].slice(0, want);
  return chosen.map((d, i) => {
    const wrong = rng.chance(n.rumorWrong);
    return {
      id: `news-${arrivesAt.year}-${arrivesAt.season}-${i + 1}`,
      when: { ...arrivesAt },
      kind: d.kind,
      textKey: d.textKey,
      params: wrong ? d.falsify(rng) : d.params,
      confirmed: false,
      wrong,
    };
  });
}

/** 왕국을 처음 이겨 변방 던전이 닫혔다(T172). 소문이 아니라 겪은 일이다. */
export function frontierClosedNews(now: Clock): NewsItem {
  return {
    id: `frontier-closed-${now.year}-${now.season}-${now.week}`,
    when: { ...now },
    kind: "dungeon",
    textKey: "news.dungeon.frontierClosed",
    params: {},
    confirmed: true,
    wrong: false,
  };
}

/** 새 소식을 더하고 최근 4계절분만 남긴다. state를 직접 바꾼다. */
export function addNews(state: GameState, items: NewsItem[], now: Clock) {
  state.news.push(...items);
  const cur = seasonIndex(now);
  state.news = state.news.filter((x) => cur - seasonIndex(x.when) < KEEP_SEASONS);
}
