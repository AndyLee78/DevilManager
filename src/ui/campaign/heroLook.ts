import type { Content } from "@content/schema";
import { heroMember, heroParty } from "@game/heroParty";
import type { Band, IntelReport } from "@game/types";
import type { HeroLook } from "@render/art/hero";
import { t } from "@content/text";
import { campaignContent } from "./campaignStore";

/** 용사(T118)의 도트 그림이 입는 색: 직업, 밝은 겉옷, 파티의 색, 머리색. 데이터에서 읽는다. */
export function heroLook(id: string, content: Content): HeroLook | undefined {
  const m = heroMember(id, content);
  const p = heroParty(id, content);
  if (m === undefined || p === undefined) return undefined;
  return { job: m.job, coat: p.coat, accent: p.accent, hair: m.hair };
}

/** 용사 id → 생김새. 전투 화면에 넘긴다. */
export function heroLooks(ids: readonly string[], content: Content): Record<string, HeroLook> {
  return Object.fromEntries(
    ids.flatMap((id) => {
      const look = heroLook(id, content);
      return look === undefined ? [] : [[id, look]];
    }),
  );
}

/** 용사의 직업 이름. */
export function heroJobText(id: string): string {
  const job = heroMember(id, campaignContent())?.job;
  return job === undefined ? "" : t(`hero.job.${job}`);
}

/** 지금 믿을 등급이 2 이상일 때만 아는 능력 구간. */
export function heroBands(report: IntelReport | undefined): Map<string, Band> {
  const snap = report?.snapshot;
  if (report === undefined || report.level < 2 || snap === undefined || !("generals" in snap)) {
    return new Map();
  }
  return new Map(snap.generals.map((g) => [g.name, g.abilityBand]));
}
