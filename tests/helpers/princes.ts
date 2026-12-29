/**
 * 왕자의 신상(T143, 세이브 26)을 뺀 복사본. 버전 25까지의 코드가 남긴 세이브와 견줄 때 쓴다.
 * 명부의 나머지(id, 성별, 나이)와 다른 칸은 그대로라 달라지면 드러난다.
 */
export function withoutPrinces<T>(value: T): T {
  const next = structuredClone(value) as {
    kingdoms: Record<string, { royals: { prince?: unknown }[] }>;
  };
  for (const k of Object.values(next.kingdoms)) for (const r of k.royals) delete r.prince;
  return next as T;
}
