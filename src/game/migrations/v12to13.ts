/**
 * 세이브 12 → 13: 부부의 시간(2026-12-07 개정, 기획서 16장).
 * 새 칸 `coupleTime`은 없음(이번 계절에 쓰지 않았다)으로 시작하므로 옮길 값이 없다.
 * 예전 규칙(해마다 판정)으로 이미 태어난 아이와 배우자는 그대로 둔다.
 */

type Raw = Record<string, unknown>;

export function migrateV12toV13(raw: Raw): Raw {
  const next = structuredClone(raw);
  delete next.coupleTime;
  return next;
}
