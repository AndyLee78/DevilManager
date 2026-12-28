/**
 * 세이브 24 → 25: 용사의 유물(T131). 유물이 없으면 칸도 없으므로 더할 것이 없다.
 * 이미 격퇴한 용사의 유물은 지어내지 않는다. 그 파티가 다시 와서 격퇴하면 그때 얻는다.
 */
export function migrateV24toV25(raw: Record<string, unknown>): Record<string, unknown> {
  return structuredClone(raw);
}
