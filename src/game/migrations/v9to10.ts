/**
 * 세이브 9 → 10(5단계 T57): 참모와 위임.
 * 빈 참모 칸(자리 없음, 위임 꺼짐, 보고 없음)을 넣는다. 위임이 꺼져 있으면 전과 결과가 같다.
 * 이미 칸이 있는 세이브는 그대로라 두 번 적용해도 결과가 같다.
 */

type Raw = Record<string, unknown>;

export function migrateV9toV10(raw: Raw): Raw {
  const next = structuredClone(raw);
  if (!("staff" in next)) next.staff = { seats: {}, delegate: {}, report: [] };
  return next;
}
