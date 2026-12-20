/**
 * 세이브 14 → 15: 가문 출신 장군의 자란 기록(T68, 개선 기획서 I-08).
 * 14까지는 성년 의식 때 교육 기록을 버렸으므로 이미 장군이 된 자식에게는 되살릴 것이 없다.
 * 이름표(upbringing)가 없는 채로 두고, 앞으로 성년이 되는 아이부터 남는다.
 */

type Raw = Record<string, unknown>;

export function migrateV14toV15(raw: Raw): Raw {
  return structuredClone(raw);
}
