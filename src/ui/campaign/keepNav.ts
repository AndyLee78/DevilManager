/**
 * 거점 화면(6단계 K1)의 방향키 이동. 그림 위 장소 사이에서 그 방향으로 가장 가까운 곳을 고른다.
 * 좌표는 keep.json의 백분율이고, 화면이 16:9라 가로 거리를 그 비율로 늘려 잰다.
 */

export type KeepDir = "left" | "right" | "up" | "down";

export interface KeepPoint {
  id: string;
  x: number;
  y: number;
}

/** 16:9 화면에서 가로 1%가 세로 1%보다 긴 만큼. 화면 비율이라 구조 상수다. */
const ASPECT = 16 / 9;

/** 그 방향으로 가장 가까운 장소. 그 방향에 장소가 없으면 undefined. 옆으로 벗어난 거리는 두 배로 친다. */
export function nearestPlace(
  points: readonly KeepPoint[],
  fromId: string,
  dir: KeepDir,
): string | undefined {
  const from = points.find((p) => p.id === fromId);
  if (from === undefined) return points[0]?.id;
  let best: { id: string; score: number } | undefined;
  for (const p of points) {
    if (p.id === fromId) continue;
    const dx = (p.x - from.x) * ASPECT;
    const dy = p.y - from.y;
    const along = dir === "left" ? -dx : dir === "right" ? dx : dir === "up" ? -dy : dy;
    const across = dir === "left" || dir === "right" ? Math.abs(dy) : Math.abs(dx);
    if (along <= 0) continue;
    const score = along + 2 * across;
    if (best === undefined || score < best.score) best = { id: p.id, score };
  }
  return best?.id;
}
