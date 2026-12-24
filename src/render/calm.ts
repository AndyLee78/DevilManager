let query: MediaQueryList | null = null;

/** 기기의 「동작 줄이기」가 켜져 있는가. */
export function prefersCalm(): boolean {
  query ??= window.matchMedia("(prefers-reduced-motion: reduce)");
  return query.matches;
}
