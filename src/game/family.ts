import type { Content } from "@content/schema";
import { isRuined } from "./territory";
import { fail, ok, type Result } from "./result";
import { stewardEfficiency } from "./staffCore";
import type { AuraId, Clock, FamilyMember, FamilyPolicy, GameState, NewsItem } from "./types";

/**
 * 가문 생활(4단계 T41, 기획서 15.4절).
 * - 계절 방침: 한 사람마다 선물·공동 행사(Q-026: 둘을 함께 고를 수 있다), 둘 다 없으면 머무름.
 *   가문 전체 축제는 켜고 끈다. 비용은 계절 끝에 낸다. 큰 결정을 쓰지 않는다.
 * - 공동 행사는 군주가 그 계절 원정에 나가 있지 않을 때만 열린다. 비용 event.cost, 친밀 event.gain.
 *   정치 효과(2026-12-07 개정): 행사가 열린 사람의 출신 나라마다 한 번. 속국이면 불만 event.unrest,
 *   독립국이면 그 계절 리포트가 낡지 않는다. 멸망했거나 왕국이 아니면(첫 볼모의 성채) 효과가 없다.
 *   어느 나라가 받는지는 settleFamily가 돌려주고, 계절 처리 안에서만 쓴다(세이브에 넣지 않는다).
 * - 방치: 군주가 neglectSeasons 계절 연속 원정에 나가 있으면 모든 사람 neglect.
 * - 원한: 머무름 grudge.stay, 선물·공동 행사의 친밀 × grudge.mult. 축제, 방치, 정치 효과는 그대로.
 *   친밀이 grudge.prideAt 이상이 되면 원한이 「비틀린 긍지」로 바뀐다.
 * - 오라: 가문에 있는 사람의 오라를 모은다. 같은 오라 두 번째부터 × auraRepeatMult(원한 없는 사람을 먼저 센다).
 */

export const AURA_IDS: readonly AuraId[] = [
  "finance",
  "training",
  "scouting",
  "morale",
  "craft",
  "command",
];

/**
 * 오라 효과의 합. 받는 쪽이 각 계산 지점에서 읽는다.
 * finance: 본거지 수입 배율 가산(0.08 = +8%), training: 훈련 상승량 배율 가산,
 * scouting: 발각 확률 가산(-0.05 = -5%p), morale: 시작 사기, craft: 창설 능력, command: 승리 연대.
 */
export type FamilyAuras = Record<AuraId, number>;

export function familyAuras(state: Pick<GameState, "family">, content: Content): FamilyAuras {
  const f = content.campaign.family;
  const out = Object.fromEntries(AURA_IDS.map((a) => [a, 0])) as FamilyAuras;
  for (const aura of AURA_IDS) {
    // 원한 없는 사람을 먼저 센다(안정 정렬이라 같은 쪽 안에서는 가문에 든 순서).
    const members = state.family
      .filter((m) => m.profile.aura === aura)
      .sort((a, b) => Number(a.grudge === true) - Number(b.grudge === true));
    members.forEach((m, i) => {
      const value = f.auras[aura][m.grudge === true ? 1 : 0];
      out[aura] += i === 0 ? value : value * f.auraRepeatMult;
    });
  }
  return out;
}

/** 저택 등급(T45). 없으면 1. */
export function manorLevel(state: Pick<GameState, "player">): number {
  return state.player.facilities.manor ?? 1;
}

/** 저택 등급의 끝: 배우자 정원 표의 길이. */
export function manorMax(content: Content): number {
  return content.campaign.marriage.spousesByManor.length;
}

/** 가정교사 시설 수(T45). 없으면 0. */
export function tutorCount(state: Pick<GameState, "player">): number {
  return state.player.facilities.tutors ?? 0;
}

/** 계절 가문 유지비(양수): 배우자·후보 × member + 아이 × child + 가정교사 × tutor. */
export function familyUpkeep(
  state: Pick<GameState, "player" | "family" | "children">,
  content: Content,
): number {
  const u = content.campaign.manor.upkeep;
  return (
    u.member * state.family.length +
    u.child * (state.children ?? []).length +
    u.tutor * tutorCount(state)
  );
}

/** 본거지 수입: 기본 수입 × (1 + 재정 오라), 정수로 반올림. */
export function homeIncome(state: Pick<GameState, "family">, content: Content): number {
  return Math.round(
    content.campaign.economy.homeIncome * (1 + familyAuras(state, content).finance),
  );
}

/** 전투 입력의 시작 사기 보정: 등급 오라 + 사기 오라. */
export function startMoraleBonus(
  state: Pick<GameState, "family">,
  rankBonus: number,
  content: Content,
): number {
  return rankBonus + familyAuras(state, content).morale;
}

/** 한 사람의 계절 방침을 정한다. */
export function setFamilyPolicy(
  state: GameState,
  memberId: string,
  policy: FamilyPolicy,
): Result<GameState> {
  if (!state.family.some((m) => m.id === memberId)) return fail("unknownFamilyMember");
  const next = structuredClone(state);
  const member = next.family.find((m) => m.id === memberId)!;
  if (policy.gift || policy.event) member.policy = { ...policy };
  else delete member.policy;
  return ok(next);
}

/** 가문 축제를 켜거나 끈다. */
export function setFestival(state: GameState, on: boolean): GameState {
  const next = structuredClone(state);
  if (on) next.festival = true;
  else delete next.festival;
  return next;
}

/** 공동 행사의 정치 효과를 받는 나라인가: 왕국이고(첫 볼모의 성채는 아니다) 멸망하지 않았다. */
function eventTarget(state: GameState, kingdomId: string): boolean {
  return state.kingdoms[kingdomId] !== undefined && !isRuined(state, kingdomId);
}

/** 군주가 이번 계절 원정에 나가 있는가(계절 끝 기준, 끝난 원정 포함. Q-026 4). */
export function lordAway(state: GameState): boolean {
  return state.expeditions.length > 0;
}

/**
 * 이번 계절 끝에 방치로 친밀이 깎이면 군주가 몇 계절째 나가 있는지(T183). 아니면 undefined.
 * leaving은 지금 원정을 떠난다고 보고 묻는 것이다(선포 창).
 */
export function neglectStreak(
  state: GameState,
  content: Content,
  leaving = false,
): number | undefined {
  if (state.family.length === 0 || (!leaving && !lordAway(state))) return undefined;
  const streak = (state.awaySeasons ?? 0) + 1;
  return streak >= content.campaign.family.neglectSeasons ? streak : undefined;
}

/**
 * 공동 행사가 열릴 사람들의 출신 나라(정치 효과를 받는 나라만, 중복 없이 정렬).
 * 계절 끝 전의 전망용이다. 공물이 모자라 열리지 못하는 경우는 보지 않는다.
 */
export function plannedEventKingdoms(state: GameState): string[] {
  if (lordAway(state)) return [];
  const ids = state.family
    .filter((m) => m.policy?.event === true && eventTarget(state, m.kingdomId))
    .map((m) => m.kingdomId);
  return [...new Set(ids)].sort();
}

/** 이번 계절 방침의 예정 비용(공물이 모자라는 경우는 보지 않는다). 가문 화면이 읽는다. */
export function plannedFamilyCosts(
  state: GameState,
  content: Content,
): { gift: number; event: number; festival: number } {
  const f = content.campaign.family;
  const count = (pred: (m: FamilyMember) => boolean) => state.family.filter(pred).length;
  return {
    gift: count((m) => m.policy?.gift === true) * f.gift.cost,
    event: lordAway(state) ? 0 : count((m) => m.policy?.event === true) * f.event.cost,
    festival: state.festival === true && state.family.length > 0 ? f.festival.cost : 0,
  };
}

/**
 * 계절 끝에 실제로 낼 방침 비용. tribute는 정산을 마친 공물이다. settleFamily와 같은 차례와 같은 규칙이라, 모자라면
 * 그 몫은 내지 않는다. 예상 수지가 읽는다(T133).
 */
export function duePolicyCosts(
  state: GameState,
  content: Content,
  tribute: number,
): { gift: number; event: number; festival: number } {
  const f = content.campaign.family;
  const due = { gift: 0, event: 0, festival: 0 };
  if (state.family.length === 0) return due;
  let left = tribute;
  const take = (kind: keyof typeof due): void => {
    const { cost } = f[kind];
    if (left < cost) return;
    due[kind] += cost;
    left -= cost;
  };
  if (state.festival === true) take("festival");
  for (const m of state.family) {
    if (m.policy?.gift === true) take("gift");
    if (m.policy?.event === true && !lordAway(state)) take("event");
  }
  return due;
}

function pay(
  state: GameState,
  kind: "family.gift" | "family.festival" | "family.event",
  amount: number,
) {
  state.tribute -= amount;
  state.log.push({ when: { ...state.clock }, kind, amount: -amount });
}

/** 계절 끝 가문 정산의 결과. eventKingdoms: 공동 행사의 정치 효과를 받는 나라(정렬). */
export interface FamilySettlement {
  news: NewsItem[];
  eventKingdoms: string[];
}

/**
 * 계절 끝(공물 정산과 경험 다음, 구애 앞). state를 직접 바꾼다.
 * 군주가 원정에 나가 있던 계절은 이 계절 끝에 원정(끝난 것 포함)이 남아 있는 계절이다.
 * 비용은 공물이 모자라면 내지 않고 그 행동은 일어나지 않는다(선물을 못 하면 머무름).
 * 한 사람이 선물과 공동 행사를 함께 걸었으면 선물을 먼저 낸다.
 * 원한이 비틀린 긍지로 바뀌면 다음 계절(arrives) 소식을 돌려준다.
 */
export function settleFamily(state: GameState, content: Content, arrives: Clock): FamilySettlement {
  const f = content.campaign.family;
  const away = lordAway(state);
  const streak = away ? (state.awaySeasons ?? 0) + 1 : 0;
  if (streak > 0) state.awaySeasons = streak;
  else delete state.awaySeasons;
  if (state.family.length === 0) return { news: [], eventKingdoms: [] };
  const neglected = streak >= f.neglectSeasons;

  const festival = state.festival === true && state.tribute >= f.festival.cost;
  if (festival) pay(state, "family.festival", f.festival.cost);

  let gifts = 0;
  let events = 0;
  const eventKingdoms = new Set<string>();
  const news: NewsItem[] = [];
  // 위임한 집사의 효율(5단계 T57): 선물·공동 행사의 친밀 상승량에 곱한다.
  const steward = stewardEfficiency(state, content);
  for (const m of state.family) {
    const mult = actMult(m, steward, content);
    let delta = 0;
    let acted = false;
    if (m.policy?.gift === true && state.tribute - gifts - events >= f.gift.cost) {
      gifts += f.gift.cost;
      delta += f.gift.gain * mult;
      acted = true;
    }
    if (m.policy?.event === true && !away && state.tribute - gifts - events >= f.event.cost) {
      events += f.event.cost;
      delta += f.event.gain * mult;
      acted = true;
      if (eventTarget(state, m.kingdomId)) eventKingdoms.add(m.kingdomId);
    }
    if (!acted) delta += m.grudge === true ? f.grudge.stay : f.stay;
    if (festival) delta += f.festival.gain;
    if (neglected) delta += f.neglect;
    m.affinity = Math.min(f.affinityMax, Math.max(0, m.affinity + delta));
    if (m.grudge === true && m.affinity >= f.grudge.prideAt) {
      delete m.grudge;
      m.twistedPride = true;
      news.push(prideNews(m, arrives));
    }
  }
  if (gifts > 0) pay(state, "family.gift", gifts);
  if (events > 0) pay(state, "family.event", events);
  return { news, eventKingdoms: [...eventKingdoms].sort() };
}

function prideNews(m: FamilyMember, when: Clock): NewsItem {
  return {
    id: `news-${when.year}-${when.season}-twistedPride-${m.id}`,
    when: { ...when },
    kind: "person",
    textKey: "news.person.twistedPride",
    params: { kingdom: m.kingdomId, name: m.profile.name },
    confirmed: true,
    wrong: false,
  };
}

function actMult(m: FamilyMember, steward: number, content: Content): number {
  return (m.grudge === true ? content.campaign.family.grudge.mult : 1) * steward;
}

/** 이 사람에게 선물·공동 행사를 하면 오르는 친밀(원한 배수와 집사 효율을 곱한 값). 화면 단추가 쓴다. */
export function actGains(
  state: GameState,
  m: FamilyMember,
  content: Content,
): { gift: number; event: number } {
  const f = content.campaign.family;
  const mult = actMult(m, stewardEfficiency(state, content), content);
  return { gift: f.gift.gain * mult, event: f.event.gain * mult };
}

/**
 * 계절 끝 친밀 전망(가문 화면의 행동 단추): 사본에 settleFamily를 돌려 사람마다 계절 끝 친밀을 돌려준다.
 * 원한, 집사 효율, 축제, 방치, 원정 중 공동 행사가 모두 정산 그대로 들어간다.
 * plannedEventKingdoms처럼 공물이 모자라 행동이 빠지는 경우는 보지 않는다.
 */
export function affinityForecast(state: GameState, content: Content): Record<string, number> {
  const copy = structuredClone(state);
  copy.tribute = Number.MAX_SAFE_INTEGER;
  settleFamily(copy, content, copy.clock);
  return Object.fromEntries(copy.family.map((m) => [m.id, m.affinity]));
}
