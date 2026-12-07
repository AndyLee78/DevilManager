/**
 * 세이브 8 → 9(5단계 T54): 망명 장군과 용병 계약.
 * 시장에 망명 장군 매물 칸(`market.exiles`)을 빈 목록으로 넣는다. 용병 계약(`UnitState.mercenary`),
 * 매물의 계약(`MarketListing.contract`), 장군 출신 `exile`은 없던 값이라 옮길 것이 없다.
 * 이미 옮긴 세이브는 그대로라 두 번 적용해도 결과가 같다.
 */

type Raw = Record<string, unknown>;

function isRecord(v: unknown): v is Raw {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

export function migrateV8toV9(raw: Raw): Raw {
  const next = structuredClone(raw);
  const market = isRecord(next.market) ? next.market : { listings: [], disbanded: [] };
  if (!("exiles" in market)) market.exiles = [];
  next.market = market;
  return next;
}
