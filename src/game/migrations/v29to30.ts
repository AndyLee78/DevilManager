/** 세이브 29 → 30: 덤(T153). 받은 덤이 없다. 바꿀 것이 없다. */
export function migrateV29toV30(raw: Record<string, unknown>): Record<string, unknown> {
  return structuredClone(raw);
}
