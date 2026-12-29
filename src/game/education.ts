import { awakenBlood, fixesRow } from "./bloodline";
import { chronicle } from "./chronicle";
import type { Content } from "@content/schema";
import type { Row, StatBlock, StatId } from "@engine/battle/types";
import type { Rng } from "@engine/rng";
import { tutorCount } from "./family";
import { gainXp } from "./levels";
import { assignPortraits } from "./portraits";
import { fail, ok, type Result } from "./result";
import type { Child, Clock, EduPolicy, GameState, GeneralState, NewsItem } from "./types";

/**
 * 교육, 적성 발현, 성년 의식(4단계 T44, 기획서 8.3절).
 * - 교육 방침: 교육기(6~17세) 아이마다 하나, 교육 슬롯만큼. 큰 결정을 쓰지 않는다. 바꾸기 전까지 이어진다.
 * - 해마다 봄: 지난 한 해의 교육 기록 → 나이 +1 → 보이는 범위 축소 → 12세 적성 발현 → 18세 성년 의식.
 * - 성년 의식: 성년 능력 = 시드 × (base + perRate × 이행률) + 방침 보너스. 장군(origin "family")이 되고
 *   가문의 아이 목록에서 빠진다. 군주 경험 + lordXp. 배속 규칙(연대 −12, 적응 12주)은 3단계 그대로다.
 * state를 직접 바꾸는 함수와 복사본을 돌려주는 함수가 섞여 있다(각 함수 주석).
 */

const STATS: readonly StatId[] = ["hp", "def", "thr", "atk", "crit", "mind", "spd", "sup"];
const ROWS: readonly Row[] = ["F", "M", "B"];
/** 교육 방침이 가리키는 열. 통솔·교섭은 열 집계에서 뺀다. 구조 대응이다. */
const POLICY_ROW: Partial<Record<EduPolicy, Row>> = { front: "F", middle: "M", back: "B" };

/** 교육 슬롯: slots + 가정교사 시설 × slotsPerTutor. */
export function eduSlots(state: Pick<GameState, "player">, content: Content): number {
  const e = content.campaign.education;
  return e.slots + tutorCount(state) * e.slotsPerTutor;
}

export function inSchoolAge(age: number, content: Content): boolean {
  const [lo, hi] = content.campaign.education.ages;
  return age >= lo && age <= hi;
}

/** 아이의 교육 방침을 정하거나(policy) 거둔다(null). 복사본을 돌려준다. */
export function setEducation(
  state: GameState,
  childId: string,
  policy: EduPolicy | null,
  content: Content,
): Result<GameState> {
  const children = state.children ?? [];
  const child = children.find((c) => c.id === childId);
  if (child === undefined) return fail("unknownChild");
  if (policy !== null) {
    if (!inSchoolAge(child.age, content)) return fail("notSchoolAge");
    const taken = children.filter((c) => c.id !== childId && c.eduPolicy !== undefined).length;
    if (taken >= eduSlots(state, content)) return fail("eduSlots");
  }
  const next = structuredClone(state);
  const c = next.children!.find((x) => x.id === childId)!;
  if (policy === null) delete c.eduPolicy;
  else c.eduPolicy = policy;
  return ok(next);
}

/** 방침 보너스: 받은 해마다 그 방침의 능력 + focusBonus. */
export function focusBonus(
  child: Pick<Child, "education">,
  content: Content,
): StatBlock & { lead: number; neg: number } {
  const e = content.campaign.education;
  const out = Object.fromEntries([...STATS, "lead", "neg"].map((s) => [s, 0])) as StatBlock & {
    lead: number;
    neg: number;
  };
  for (const { policy } of child.education ?? []) {
    if (policy === "lead" || policy === "neg") out[policy] += e.focusBonus;
    else for (const s of e.policyStats[policy]) out[s] += e.focusBonus;
  }
  return out;
}

/** 이행률: 교육받은 해 / 교육기 해 수. */
export function eduRate(child: Pick<Child, "education">, content: Content): number {
  const [lo, hi] = content.campaign.education.ages;
  return (child.education ?? []).length / (hi - lo + 1);
}

/** 성년 능력. */
export function adultStats(
  child: Child,
  content: Content,
): { stats: StatBlock; lead: number; neg: number } {
  const e = content.campaign.education;
  const cap = content.campaign.birth.statCap;
  const mult = e.base + e.perRate * eduRate(child, content);
  const bonus = focusBonus(child, content);
  const one = (seed: number, b: number) => Math.min(cap, seed * mult + b);
  const stats = Object.fromEntries(
    STATS.map((s) => [s, one(child.seed.stats[s], bonus[s])]),
  ) as StatBlock;
  return { stats, lead: one(child.seed.lead, bonus.lead), neg: one(child.seed.neg, bonus.neg) };
}

/** 혈통 특성이 가리키는 열: 같은 특성 출신의 군주 프로필 병종의 자연 열. 특성이 없으면 undefined. */
export function lineageRow(child: Child, content: Content): Row | "flank" | undefined {
  const trait = child.traits[0];
  if (trait === undefined) return undefined;
  const l = content.campaign.lineages.find((x) => x.trait === trait);
  return content.troops.find((t) => t.id === l?.profileTroop)?.natural;
}

/** 6~11세에 가장 많이 받은 열. 같으면 그중 무작위, 열 방침을 받은 적이 없으면 undefined. */
function mostTaughtRow(child: Child, content: Content, rng: Rng): Row | undefined {
  const age = content.campaign.education.aptitudeAge;
  const count: Record<Row, number> = { F: 0, M: 0, B: 0 };
  for (const e of child.education ?? []) {
    const row = POLICY_ROW[e.policy];
    if (row !== undefined && e.age < age) count[row] += 1;
  }
  const best = Math.max(...ROWS.map((r) => count[r]));
  if (best === 0) return undefined;
  const tied = ROWS.filter((r) => count[r] === best);
  return tied[rng.int(0, tied.length - 1)];
}

/**
 * 적성 발현. 가장 많이 받은 열 taught, 혈통 열 lineage, 나머지 무작위(전열·중열·후열).
 * 측면은 혈통 「기마」의 혈통 열로만 나온다. 고른 갈래에 열이 없으면 다음 갈래로 넘어간다(Q-028).
 */
export function rollAptitude(child: Child, content: Content, rng: Rng): Row | "flank" {
  // 깨어난 피(T146)는 혈통 열의 자연 적성이 정해져 있다. 비술은 열을 정하지 않는다.
  if (child.bloodTrait !== undefined && fixesRow(child.bloodTrait)) {
    return lineageRow(child, content)!;
  }
  const a = content.campaign.education.aptitude;
  const u = rng.uniform(0, 1);
  const random = () => ROWS[rng.int(0, ROWS.length - 1)]!;
  if (u < a.taught) {
    return mostTaughtRow(child, content, rng) ?? lineageRow(child, content) ?? random();
  }
  if (u < a.taught + a.lineage) return lineageRow(child, content) ?? random();
  return random();
}

function personNews(key: string, child: Child, when: GameState["clock"], extra = {}): NewsItem {
  return {
    id: `news-${when.year}-${when.season}-${key}-${child.id}`,
    when: { ...when },
    kind: "person",
    textKey: `news.person.${key}`,
    params: { name: child.name, ...extra },
    confirmed: true,
    wrong: false,
  };
}

/** 성년 의식: 장군이 된 모습. 자란 기록은 장군에게 남는다(T68). */
export function comingOfAge(child: Child, content: Content, now: Clock): GeneralState {
  const e = content.campaign.education;
  const { stats, lead, neg } = adultStats(child, content);
  const apt = child.aptitude ?? "F";
  const general: GeneralState = {
    id: child.id,
    name: child.name,
    age: child.age,
    stats,
    lead,
    neg,
    naturalRow: apt === "flank" ? e.flankRow : apt,
    origin: "family",
    sex: child.sex,
    ...(child.traits.length === 0 ? {} : { traits: [...child.traits] }),
    adaptWeeksLeft: 0,
    retired: false,
    upbringing: {
      bornAt: { ...child.bornAt },
      ...(child.education === undefined ? {} : { education: structuredClone(child.education) }),
      ...(child.aptitude === undefined ? {} : { aptitude: child.aptitude }),
      grownAt: { ...now },
    },
  };
  if (child.bloodTrait !== undefined) awakenBlood(general, child.bloodTrait, content);
  return general;
}

/**
 * 해마다 봄(왕족 명부 다음, 출생 앞). state를 직접 바꾼다. 아이마다 rng를 갈라 쓴다.
 * 소식은 그 계절에 들어온 확인된 사실이다.
 */
export function yearlyEducation(state: GameState, content: Content, rng: Rng): NewsItem[] {
  const e = content.campaign.education;
  const now = state.clock;
  const news: NewsItem[] = [];
  const grown: Child[] = [];
  for (const child of state.children ?? []) {
    if (child.eduPolicy !== undefined && inSchoolAge(child.age, content)) {
      child.education = [...(child.education ?? []), { age: child.age, policy: child.eduPolicy }];
    }
    child.age += 1;
    child.shownRange = Math.max(0, child.shownRange - e.shownStep);
    if (!inSchoolAge(child.age, content)) delete child.eduPolicy;
    if (child.age === e.aptitudeAge && child.aptitude === undefined) {
      child.aptitude = rollAptitude(child, content, rng.fork(child.id));
      news.push(personNews("aptitude", child, now, { row: child.aptitude }));
    }
    if (child.age >= e.adultAge) grown.push(child);
  }
  if (grown.length === 0) return news;
  const ids = new Set(grown.map((c) => c.id));
  state.children = (state.children ?? []).filter((c) => !ids.has(c.id));
  for (const child of grown) {
    state.player.generals.push(comingOfAge(child, content, now));
    gainXp(state, e.lordXp);
    news.push(personNews("comingOfAge", child, now));
    chronicle(state, "grown", { people: [child] });
  }
  assignPortraits(state, content);
  return news;
}

/** 화면용 아이. 시드는 보이는 범위의 칸(폭 2 × shownRange, 최소 1)으로만 준다. */
export interface ChildView {
  id: string;
  name: string;
  sex: Child["sex"];
  age: number;
  traits: Child["traits"];
  bloodTrait?: Child["bloodTrait"];
  personal?: Child["personal"];
  aptitude?: Child["aptitude"];
  eduPolicy?: EduPolicy;
  eduYears: number;
  seedBand: Record<StatId | "lead" | "neg", [number, number]>;
}

export function projectChild(child: Child): ChildView {
  const w = Math.max(1, 2 * child.shownRange);
  const band = (v: number): [number, number] => {
    const lo = Math.floor(v / w) * w;
    return [lo, lo + w];
  };
  const seedBand = Object.fromEntries([
    ...STATS.map((s) => [s, band(child.seed.stats[s])]),
    ["lead", band(child.seed.lead)],
    ["neg", band(child.seed.neg)],
  ]) as ChildView["seedBand"];
  return {
    id: child.id,
    name: child.name,
    sex: child.sex,
    age: child.age,
    traits: [...child.traits],
    ...(child.bloodTrait === undefined ? {} : { bloodTrait: child.bloodTrait }),
    ...(child.personal === undefined ? {} : { personal: child.personal }),
    ...(child.aptitude === undefined ? {} : { aptitude: child.aptitude }),
    ...(child.eduPolicy === undefined ? {} : { eduPolicy: child.eduPolicy }),
    eduYears: (child.education ?? []).length,
    seedBand,
  };
}
