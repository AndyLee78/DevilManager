/** 세이브 28 → 29: 괴뢰 왕조(T149). 왕좌를 요구하는 사람도 괴뢰 왕조도 없다. 바꿀 것이 없다. */
export function migrateV28toV29(raw: Record<string, unknown>): Record<string, unknown> {
  return structuredClone(raw);
}
