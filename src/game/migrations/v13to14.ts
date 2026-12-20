/**
 * 세이브 13 → 14: 왕국마다 바로 앞 리포트(T64, 개선 기획서 I-04).
 * 13까지는 지난 리포트를 남기지 않았으므로 빈 기록에서 시작한다. 다음에 새로 찍을 때부터 비교할 수 있다.
 */

type Raw = Record<string, unknown>;

export function migrateV13toV14(raw: Raw): Raw {
  return { ...structuredClone(raw), prevIntel: {} };
}
