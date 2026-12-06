/**
 * 세이브 4 → 5(4단계 T39): 빈 가문, 구애 없음. 이미 있는 칸은 그대로 둔다.
 */

type Raw = Record<string, unknown>;

export function migrateV4toV5(raw: Raw): Raw {
  return {
    ...raw,
    family: Array.isArray(raw.family) ? raw.family : [],
    courtship: raw.courtship ?? null,
  };
}
