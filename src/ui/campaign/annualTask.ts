import type { AnnualTaskId } from "@content/schema";
import { t } from "@content/text";
import { campaignContent } from "./campaignStore";

/** 과제 문장의 인자. 수치는 데이터에서 읽는다. */
function taskParams(): Record<string, string | number> {
  const g = campaignContent().campaign.council.goals;
  return {
    vet: g.veteranCohesion,
    vets: g.veterans,
    threat: g.lowThreat,
    treasury: g.treasury,
    sea: t(`culture.${g.seaCulture}`),
  };
}

/** 연간 과제의 문장. 평의회와 본부의 소식이 함께 쓴다. */
export function annualTaskText(id: AnnualTaskId): string {
  return t(`council.annual.${id}`, taskParams());
}
