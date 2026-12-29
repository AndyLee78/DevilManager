/**
 * 왕자의 신상(T143, 세이브 26)과 리포트의 왕자 칸을 뺀 복사본. 버전 25까지의 코드가 남긴 세이브와 견줄 때 쓴다.
 * 명부의 나머지(id, 성별, 나이)와 다른 칸은 그대로라 달라지면 드러난다.
 */
export function withoutPrinces<T>(value: T): T {
  const next = structuredClone(value) as {
    kingdoms: Record<string, { royals: { prince?: unknown }[] }>;
  };
  for (const k of Object.values(next.kingdoms)) for (const r of k.royals) delete r.prince;
  return withoutReportPrinces(next as T);
}

/** 리포트(지난 리포트도)의 왕자 칸(T144)만 뺀 복사본. 그 전의 코드가 찍은 리포트에는 없는 칸이다. */
export function withoutReportPrinces<T>(value: T): T {
  return JSON.parse(
    JSON.stringify(value, (key, v: unknown) => (key === "adultPrinces" ? undefined : v)),
  ) as T;
}
