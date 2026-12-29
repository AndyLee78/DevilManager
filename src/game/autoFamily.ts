import type { Content } from "@content/schema";
import type { Row, StatId } from "@engine/battle/types";
import { compatibility, type CompatGrade } from "./compat";
import { coupleTimeReady } from "./coupleTime";
import { courtshipBlock } from "./courtship";
import { eduSlots, inSchoolAge, lineageRow, setEducation } from "./education";
import { buildCost, buildError } from "./facilities";
import { seasonSettleTotal } from "./forecast";
import { setFamilyPolicy } from "./family";
import { canLead } from "./generals";
import { hostageMode, takeHostage } from "./hostage";
import { generalSlots } from "./levels";
import { marriageBlock, spouseCap, spouseCount } from "./marriage";
import { adultPrinces } from "./princes";
import type { Result } from "./result";
import { applyDecision } from "./season";
import type { Child, Clock, EduPolicy, FamilyMember, GameState } from "./types";

/**
 * 세대 넘기기(4단계 T47, 개발 도구): 세월 넘기기의 가문 자동 방침과 가문 연대기.
 * 군사 방침(autoplay.ts)과 따로 고른다. 판정과 수치는 game 함수가 계산하고, 여기서는 고르기만 한다.
 *
 * 가문 방침
 * - courtship85: 「구애 위주」. 성년 공주에게 구애하고(정보가 모자라면 위력 정찰부터), 친밀 85가 되면 혼인한다.
 * - hostage40: 「볼모 위주」. 속국과 야전 승리에서 볼모를 받고, 친밀이 혼인 하한(40)을 넘자마자 혼인한다.
 * - hostage85: 「볼모·85 대기」. 볼모 위주와 같이 들이되, 친밀 85까지 기다려 혼인한다(T48 비교용).
 * - neglect: 「가문 방치」. 가문에 아무것도 하지 않는다(방침 없음, 혼인 없음).
 * 방치가 아니면 가문 모두에게 선물과 공동 행사를 건다. 새 사람은 배우자 정원이 빌 때만 들인다.
 * 부부의 시간(2026-12-07 개정): 방치가 아니면 군사 결정과 원정을 마친 뒤, 원정이 남지 않았고 결정이 남았으면
 * 막히지 않은 배우자 중 상성 → 친밀이 높은 순으로 한 명에게 쓴다(coupleTimeDecide).
 *
 * 교육 방침
 * - focus: 「아이마다 자연 열 하나에 집중」. 혈통 열(측면·없음이면 시드가 가장 높은 열)의 방침을
 *   교육기 동안 바꾸지 않는다. 슬롯이 모자라면 나이 많은 아이부터.
 *   교육기를 마치지 않은 아이(갓난아이 포함)가 슬롯보다 많으면 가정교사 시설을 미리 짓는다(Q-038 E·H안).
 *   공사가 비었고, 지은 뒤 공물이 다음 계절 정산 적자를 버틸 만할 때만(군사 방침의 훈련 시설과 같은 기준).
 * - neglect: 교육 방침을 주지 않는다.
 */

export type AutoFamily = "courtship85" | "hostage40" | "hostage85" | "neglect";
export const AUTO_FAMILIES: readonly AutoFamily[] = [
  "courtship85",
  "hostage40",
  "hostage85",
  "neglect",
];
export type AutoEducation = "focus" | "neglect";
export const AUTO_EDUCATIONS: readonly AutoEducation[] = ["focus", "neglect"];

export interface AutoFamilyOptions {
  family: AutoFamily;
  education: AutoEducation;
  /**
   * 측정용(Q-038 D안): 친밀이 이 값보다 낮은 배우자에게는 부부의 시간을 쓰지 않는다.
   * 없으면 막히지 않은 배우자 누구에게나 쓴다(기본).
   */
  coupleMinAffinity?: number;
}

/** 3단계 세월 넘기기와 같은 동작(가문에 손대지 않는다). */
export const NO_FAMILY: AutoFamilyOptions = { family: "neglect", education: "neglect" };

/** 「구애 위주」「볼모·85 대기」가 혼인을 기다리는 친밀. 개발 도구 방침의 정의다(작업 지시서 T47·T48). */
const WAIT_AFFINITY = 85;

const ROW_POLICY: Record<Row, EduPolicy> = { F: "front", M: "middle", B: "back" };
const ROWS: readonly Row[] = ["F", "M", "B"];

function orElse(r: Result<GameState>, fallback: GameState): GameState {
  return r.ok ? r.state : fallback;
}

/** 혼인을 기다리는 친밀. */
function marryAt(policy: AutoFamily, content: Content): number {
  return policy === "hostage40" ? content.campaign.marriage.minAffinity : WAIT_AFFINITY;
}

/** 새 사람을 들일 자리: 배우자 정원 − (가문 사람 + 진행 중인 구애). */
function room(state: GameState, content: Content): number {
  const courting = state.courtship !== null && state.courtship.target !== "prince";
  return spouseCap(state, content) - state.family.length - (courting ? 1 : 0);
}

/** 그 왕국의 성년 공주 id(실제 명부, 개발 도구). */
function princesses(state: GameState, kingdomId: string): string[] {
  return (state.kingdoms[kingdomId]?.royals ?? [])
    .filter((r) => r.sex === "f" && r.profile !== undefined)
    .map((r) => r.id)
    .sort();
}

function kingdomIds(state: GameState): string[] {
  return Object.keys(state.kingdoms).sort();
}

/** 가문 모두에게 선물과 공동 행사. */
function careForAll(state: GameState): GameState {
  let next = state;
  for (const m of state.family) {
    if (m.policy?.gift === true && m.policy.event) continue;
    next = orElse(setFamilyPolicy(next, m.id, { gift: true, event: true }), next);
  }
  return next;
}

function marryReady(state: GameState, policy: AutoFamily, content: Content): GameState {
  let next = state;
  const at = marryAt(policy, content);
  const ready = state.family.filter((m: FamilyMember) => m.affinity >= at).map((m) => m.id);
  for (const id of ready) {
    if (next.decisionsLeft <= 0) break;
    if (marriageBlock(next, id, content) !== undefined) continue;
    next = orElse(applyDecision(next, { kind: "marriage", memberId: id }, content), next);
  }
  return next;
}

/**
 * 구애를 시작한다. 정보가 모자라 막힌 곳뿐이면 그중 첫 왕국에 위력 정찰을 보낸다.
 * 보통 정찰(등급 2)은 계절 끝에 도착해 다음 계절 첫머리에 낡아 1이 되므로, 등급 3을 찍는 위력 정찰을 쓴다.
 */
function startCourting(state: GameState, content: Content): GameState {
  if (state.courtship !== null || state.decisionsLeft <= 0 || room(state, content) <= 0) {
    return state;
  }
  let needIntel: string | undefined;
  for (const kingdomId of kingdomIds(state)) {
    for (const royalId of princesses(state, kingdomId)) {
      const block = courtshipBlock(state, kingdomId, royalId, content);
      if (block === undefined) {
        return orElse(
          applyDecision(state, { kind: "courtship", kingdomId, royalId }, content),
          state,
        );
      }
      if (block === "courtshipIntel") needIntel ??= kingdomId;
    }
  }
  if (needIntel === undefined) return state;
  return orElse(
    applyDecision(state, { kind: "scout", kingdomId: needIntel, mode: "force" }, content),
    state,
  );
}

/**
 * 장군 자리가 비었으면 왕자와 충성 교섭을 한다(T143). 자리를 구애와 나눠 쓰므로, 가문에 아무도 없으면 구애가 먼저다.
 * 왕자 때문에 정찰을 보내지는 않는다.
 */
function startSwearing(state: GameState, content: Content): GameState {
  if (state.courtship !== null || state.decisionsLeft <= 0 || state.family.length === 0) {
    return state;
  }
  const ready = state.player.generals.filter((g) => canLead(g, content)).length;
  if (ready >= generalSlots(state, content)) return state;
  for (const kingdomId of kingdomIds(state)) {
    for (const { id: royalId } of adultPrinces(state, kingdomId)) {
      if (courtshipBlock(state, kingdomId, royalId, content) !== undefined) continue;
      return orElse(
        applyDecision(state, { kind: "courtship", kingdomId, royalId }, content),
        state,
      );
    }
  }
  return state;
}

/** 볼모를 받을 수 있는 순간(mode)인 왕국에서, 자리가 있으면 첫 성년 공주를 받는다. */
function takeHostages(state: GameState, kingdoms: string[], content: Content): GameState {
  let next = state;
  for (const kingdomId of kingdoms) {
    if (room(next, content) <= 0) break;
    if (hostageMode(next, kingdomId, content) === undefined) continue;
    const royalId = princesses(next, kingdomId)[0];
    if (royalId === undefined) continue;
    next = orElse(takeHostage(next, kingdomId, royalId, content), next);
  }
  return next;
}

/** 집중할 열: 혈통 열, 측면이거나 없으면 그 방침 능력의 시드 합이 가장 큰 열(같으면 앞 열). */
export function focusRow(child: Child, content: Content): Row {
  const lineage = lineageRow(child, content);
  if (lineage !== undefined && lineage !== "flank") return lineage;
  const stats = content.campaign.education.policyStats;
  const score = (row: Row) =>
    stats[ROW_POLICY[row] as keyof typeof stats].reduce(
      (s: number, id: StatId) => s + child.seed.stats[id],
      0,
    );
  let best: Row = ROWS[0]!;
  for (const r of ROWS) if (score(r) > score(best)) best = r;
  return best;
}

/** 교육기를 마치지 않은 아이 수(갓난아이 포함). 교육기 전에 시설을 세워 둔다(Q-038 H안). */
function schoolDemand(state: GameState, content: Content): number {
  const hi = content.campaign.education.ages[1];
  return (state.children ?? []).filter((c) => c.age <= hi).length;
}

/** 교육 자리가 모자랄 참이면 가정교사 시설을 짓는다(Q-038 E안). */
export function buildTutor(state: GameState, content: Content): GameState {
  if (schoolDemand(state, content) <= eduSlots(state, content)) return state;
  if (buildError(state, "tutor", content) !== undefined) return state;
  const deficit = Math.max(0, -seasonSettleTotal(state, content));
  if (state.tribute - buildCost(state, "tutor", content) < deficit) return state;
  return orElse(applyDecision(state, { kind: "build", facility: "tutor" }, content), state);
}

function teach(state: GameState, content: Content): GameState {
  let next = state;
  const waiting = (state.children ?? [])
    .filter((c) => c.eduPolicy === undefined && inSchoolAge(c.age, content))
    .sort((a, b) => b.age - a.age || a.id.localeCompare(b.id));
  for (const c of waiting) {
    const taken = (next.children ?? []).filter((x) => x.eduPolicy !== undefined).length;
    if (taken >= eduSlots(next, content)) break;
    next = orElse(setEducation(next, c.id, ROW_POLICY[focusRow(c, content)], content), next);
  }
  return next;
}

/** 계절 첫머리, 군사 결정 앞의 가문 결정. 혼인과 구애가 큰 결정을 먼저 쓴다. */
export function familyDecide(
  state: GameState,
  opts: AutoFamilyOptions,
  content: Content,
): GameState {
  let next = state;
  if (opts.family !== "neglect") {
    next = careForAll(next);
    next = marryReady(next, opts.family, content);
    next = startSwearing(next, content);
    if (opts.family === "courtship85") next = startCourting(next, content);
    else next = takeHostages(next, kingdomIds(next), content);
  }
  if (opts.education === "focus") next = teach(buildTutor(next, content), content);
  return next;
}

const GRADE_ORDER: Record<CompatGrade, number> = { high: 2, mid: 1, low: 0 };

/** 계절의 마지막 가문 결정: 남은 결정 하나로 부부의 시간. 방치면 쓰지 않는다. */
export function coupleTimeDecide(
  state: GameState,
  opts: AutoFamilyOptions,
  content: Content,
): GameState {
  if (opts.family === "neglect" || state.decisionsLeft <= 0) return state;
  const score = (m: FamilyMember) => GRADE_ORDER[compatibility(state, m, content).grade];
  const min = opts.coupleMinAffinity;
  const ready = coupleTimeReady(state, content)
    .map((id) => state.family.find((m) => m.id === id)!)
    .filter((m) => min === undefined || m.affinity >= min)
    .sort((a, b) => score(b) - score(a) || b.affinity - a.affinity || a.id.localeCompare(b.id));
  const pick = ready[0];
  if (pick === undefined) return state;
  return orElse(applyDecision(state, { kind: "coupleTime", memberId: pick.id }, content), state);
}

/** 야전에서 이긴 직후(배상을 받은 그 자리): 「볼모 위주」는 배상 대신 볼모를 받는다. */
export function familyAfterBattle(
  state: GameState,
  opts: AutoFamilyOptions,
  content: Content,
): GameState {
  // 세월 넘기기는 전선 하나만 쓰므로 방금 싸운 원정은 목록의 첫째다.
  const exp = state.expeditions[0];
  const hostages = opts.family === "hostage40" || opts.family === "hostage85";
  if (!hostages || exp === undefined || exp.targetKind !== "kingdom") return state;
  return takeHostages(state, [exp.targetId], content);
}

/**
 * 한 계절의 가문 연대기. 구애 성사(계절 끝), 출생과 성년(봄 첫머리)은 계절을 마친 뒤의 일이라
 * 그때의 시계 seen에 둔다. 혼인과 볼모는 그 계절 안의 일이다.
 */
export interface AutoFamilySeason {
  seen: Clock;
  joined: { name: string; kingdomId: string; by: FamilyMember["joinedBy"] }[];
  married: string[];
  born: { name: string; mother: string }[];
  /** 성년이 되어 장군이 된 자식. avg는 8능력 평균. */
  grown: { name: string; mother: string; row: Row; avg: number; lead: number }[];
  members: number;
  spouses: number;
  children: number;
}

const STATS: readonly StatId[] = ["hp", "def", "thr", "atk", "crit", "mind", "spd", "sup"];

export function familyChange(before: GameState, after: GameState): AutoFamilySeason {
  const was = new Map(before.family.map((m) => [m.id, m]));
  const name = (id: string) =>
    after.family.find((m) => m.id === id)?.profile.name ?? was.get(id)?.profile.name ?? id;
  const hadChild = new Set((before.children ?? []).map((c) => c.id));
  const motherOf = new Map(
    [...(before.children ?? []), ...(after.children ?? [])].map((c) => [c.id, c.motherId]),
  );
  const hadGeneral = new Set(before.player.generals.map((g) => g.id));
  return {
    seen: { ...after.clock },
    joined: after.family
      .filter((m) => !was.has(m.id))
      .map((m) => ({ name: m.profile.name, kingdomId: m.kingdomId, by: m.joinedBy })),
    married: after.family
      .filter((m) => m.marriedAt !== undefined && was.get(m.id)?.marriedAt === undefined)
      .map((m) => m.profile.name),
    born: (after.children ?? [])
      .filter((c) => !hadChild.has(c.id))
      .map((c) => ({ name: c.name, mother: name(c.motherId) })),
    grown: after.player.generals
      .filter((g) => g.origin === "family" && !hadGeneral.has(g.id))
      .map((g) => ({
        name: g.name,
        mother: name(motherOf.get(g.id) ?? ""),
        row: g.naturalRow,
        avg: STATS.reduce((s, id) => s + g.stats[id], 0) / STATS.length,
        lead: g.lead,
      })),
    members: after.family.length,
    spouses: spouseCount(after),
    children: (after.children ?? []).length,
  };
}
