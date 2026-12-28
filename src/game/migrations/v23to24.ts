/** 세이브 23 → 24: 공방과 병종 장비(T128). 공방이 없으면 칸도 없으므로 더할 것이 없다. */
export function migrateV23toV24(raw: Record<string, unknown>): Record<string, unknown> {
  return structuredClone(raw);
}
