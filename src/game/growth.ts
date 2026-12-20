import type { Content } from "@content/schema";
import type { StatId } from "@engine/battle/types";
import { eduRate, focusBonus } from "./education";
import type { Child, Clock, EduPolicy, GameState, GeneralState, Upbringing } from "./types";

/**
 * 성장 이력(T68, 개선 기획서 I-08): 출생 → 교육 → 적성 발현 → 성년을 한 사람의 차례로 엮는다.
 * 아이와, 성년이 되어 장군이 된 자식(GeneralState.upbringing)이 같은 함수를 쓴다.
 * 시드는 읽지 않는다. 보이는 것은 받은 교육과 공개된 계수뿐이다.
 */

export type GrowthStat = StatId | "lead" | "neg";

export type GrowthStep =
  | { kind: "born"; at: Clock }
  /** 같은 방침이 이어진 구간. policy가 null이면 방치한 해다. */
  | { kind: "school"; from: number; to: number; policy: EduPolicy | null; gains: GrowthGain[] }
  /** row가 없으면 아직 오지 않았다. */
  | { kind: "aptitude"; age: number; year: number; row?: Child["aptitude"] }
  | { kind: "adult"; age: number; year: number; done: boolean };

export interface GrowthGain {
  stat: GrowthStat;
  amount: number;
}

export interface Growth {
  steps: GrowthStep[];
  /** 교육받은 해와 교육기 전체. */
  taught: number;
  schoolYears: number;
  /** 지금까지의 교육으로 성년 때 살아나는 잠재력의 비율. */
  potential: number;
  /** 지금까지 쌓인 방침 보너스(0인 능력은 뺀다). */
  bonus: GrowthGain[];
}

type Raised = Pick<Upbringing, "bornAt" | "education" | "aptitude">;

/** age: 지금 나이(성년이 된 사람은 성년 나이). year: 그 나이가 된 해를 세는 기준 해. */
function build(rec: Raised, age: number, year: number, done: boolean, content: Content): Growth {
  const e = content.campaign.education;
  const [lo, hi] = e.ages;
  const yearAt = (a: number) => year + (a - age);
  const byAge = new Map((rec.education ?? []).map((x) => [x.age, x.policy]));

  const school: Extract<GrowthStep, { kind: "school" }>[] = [];
  for (let a = lo; a <= Math.min(hi, age - 1); a += 1) {
    const policy = byAge.get(a) ?? null;
    const last = school.at(-1);
    // 적성 발현은 그 나이의 봄이므로 그해의 교육보다 먼저다. 구간을 거기서 나눈다.
    if (last?.policy === policy && a !== e.aptitudeAge) last.to = a;
    else school.push({ kind: "school", from: a, to: a, policy, gains: [] });
  }
  for (const s of school) {
    if (s.policy === null) continue;
    const policy = s.policy;
    const years = Array.from({ length: s.to - s.from + 1 }, (_, i) => ({
      age: s.from + i,
      policy,
    }));
    s.gains = gains(years, content);
  }

  const aptitude: GrowthStep = {
    kind: "aptitude",
    age: e.aptitudeAge,
    year: yearAt(e.aptitudeAge),
    ...(rec.aptitude === undefined ? {} : { row: rec.aptitude }),
  };
  const education = rec.education ?? [];
  return {
    steps: [
      { kind: "born", at: rec.bornAt },
      ...school.filter((s) => s.from < e.aptitudeAge),
      aptitude,
      ...school.filter((s) => s.from >= e.aptitudeAge),
      { kind: "adult", age: e.adultAge, year: yearAt(e.adultAge), done },
    ],
    taught: education.length,
    schoolYears: hi - lo + 1,
    potential: e.base + e.perRate * eduRate({ education }, content),
    bonus: gains(education, content),
  };
}

function gains(education: NonNullable<Child["education"]>, content: Content): GrowthGain[] {
  return (Object.entries(focusBonus({ education }, content)) as [GrowthStat, number][])
    .filter(([, amount]) => amount > 0)
    .map(([stat, amount]) => ({ stat, amount }));
}

/** 아이의 지금까지와 앞으로 올 적성 발현·성년의 해. */
export function childGrowth(
  state: Pick<GameState, "clock">,
  child: Pick<Child, "age" | "bornAt" | "education" | "aptitude">,
  content: Content,
): Growth {
  return build(child, child.age, state.clock.year, false, content);
}

/** 가문 출신 장군의 성년까지. 세이브 14까지 성년이 된 장군은 기록이 없어 undefined. */
export function generalGrowth(g: GeneralState, content: Content): Growth | undefined {
  const u = g.upbringing;
  if (u === undefined) return undefined;
  return build(u, content.campaign.education.adultAge, u.grownAt.year, true, content);
}
