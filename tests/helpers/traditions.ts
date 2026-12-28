/**
 * 부대 전통(T124, 세이브 23)이 더한 칸을 뺀 복사본. 버전 22까지의 코드가 남긴 세이브와 견줄 때 쓴다.
 * 창설 연도, 전통, 이탈한 때, 연대기의 전통 사건만 뺀다. 연대나 승패가 달라지면 그대로 드러난다.
 */
export function withoutTraditions<T>(value: T): T {
  const strip = (v: unknown): unknown => {
    if (Array.isArray(v)) {
      return v.filter((x) => (x as { kind?: unknown } | null)?.kind !== "tradition").map(strip);
    }
    if (typeof v !== "object" || v === null) return v;
    const unit = "troop" in v && "foundStat" in v;
    return Object.fromEntries(
      Object.entries(v)
        .filter(([k]) => !(unit && ["since", "traditions", "routs"].includes(k)))
        .map(([k, x]) => [k, strip(x)]),
    );
  };
  return strip(value) as T;
}
