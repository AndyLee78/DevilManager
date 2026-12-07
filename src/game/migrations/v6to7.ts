/**
 * 세이브 6 → 7(5단계 T52): 2개 전선.
 * - 원정 하나(`expedition`, 없으면 null)를 원정 목록(`expeditions`)으로 옮긴다.
 * - 원정마다 출전 편성을 갖는다. 6까지는 본거지 출전 편성(player.formation)이 곧 원정 편성이었으므로
 *   그 칸에서 이 원정의 출전 부대만 옮기고, 예비대는 원정의 예비대다. 본거지 편성으로 나간 원정(home)이다.
 * 이미 옮긴 세이브(expedition 칸이 없음)는 그대로라 두 번 적용해도 결과가 같다.
 */

type Raw = Record<string, unknown>;

function isRecord(v: unknown): v is Raw {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

export function migrateV6toV7(raw: Raw): Raw {
  const next = structuredClone(raw);
  if (!("expedition" in next)) return next;
  const exp = next.expedition;
  delete next.expedition;
  if (!isRecord(exp)) {
    next.expeditions = [];
    return next;
  }
  const units = Array.isArray(exp.units) ? (exp.units as string[]) : [];
  const reserves = Array.isArray(exp.reserves) ? (exp.reserves as string[]) : [];
  const player = isRecord(next.player) ? next.player : {};
  const formation = isRecord(player.formation) ? player.formation : {};
  const cellsIn = isRecord(formation.cells) ? formation.cells : {};
  const sortie = new Set(units);
  const cells: Raw = {};
  for (const [cell, id] of Object.entries(cellsIn)) {
    if (typeof id === "string" && sortie.has(id)) cells[cell] = id;
  }
  next.expeditions = [{ ...exp, formation: { cells, reserves: [...reserves] }, home: true }];
  return next;
}
