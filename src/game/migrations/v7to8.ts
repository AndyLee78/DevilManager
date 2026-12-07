/**
 * 세이브 7 → 8(5단계 T53): 이적 시장.
 * 빈 시장(매물·해산 부대 없음)을 넣는다. 매물은 다음 계절이 바뀔 때 처음 뽑힌다.
 * 7까지 멸망한 왕국의 부대는 이미 사라졌으므로 해산 부대로 되살리지 않는다.
 * 이미 시장이 있는 세이브는 그대로라 두 번 적용해도 결과가 같다.
 */

type Raw = Record<string, unknown>;

export function migrateV7toV8(raw: Raw): Raw {
  const next = structuredClone(raw);
  if (!("market" in next)) next.market = { listings: [], disbanded: [] };
  return next;
}
