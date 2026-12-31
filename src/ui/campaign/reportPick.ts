import { clockIndex } from "@game/facilities";
import type { Clock, IntelReport } from "@game/types";

type Taken = Pick<IntelReport, "takenAt">;

/** 구조 상수: 한 계절보다 큰 수면 된다. */
const week = (c: Clock): number => clockIndex(c) * 100 + c.week;

/**
 * 리포트 화면이 처음 펼 곳(T167). 고른 곳이 리포트를 볼 수 있는 곳이면 그곳이고,
 * 던전처럼 볼 수 없는 곳을 골라 두었으면 다가오는 적(urgent), 그다음 가장 최근에 찍은 곳이다.
 */
export function reportToOpen(
  selected: string | null,
  targets: readonly string[],
  urgent: string | undefined,
  reportOf: (id: string) => Taken | undefined,
): string {
  if (selected !== null && targets.includes(selected)) return selected;
  if (urgent !== undefined) return urgent;
  let best: { id: string; at: number } | undefined;
  for (const id of targets) {
    const report = reportOf(id);
    if (report === undefined) continue;
    const at = week(report.takenAt);
    if (best === undefined || at > best.at) best = { id, at };
  }
  return best?.id ?? targets[0]!;
}
