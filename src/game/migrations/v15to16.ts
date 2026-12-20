/**
 * 세이브 15 → 16: 연대기(T70, 개선 기획서 I-10).
 * 지난 사건은 되살릴 수 없으므로 빈 연대기에서 시작하고, 언제부터 적었는지(since)를 남긴다.
 * 있던 부대는 첫 승리를 이미 거뒀는지 알 수 없어 거둔 것으로 둔다(거짓 「첫 승리」를 막는다).
 * 지금 지휘관은 언제부터인지 모르는 재임(from 없음)으로 연다.
 */

type Raw = Record<string, unknown>;

export function migrateV15toV16(raw: Raw): Raw {
  const out = structuredClone(raw);
  const player = out.player as { units: Raw[]; generals: Raw[] };
  const names: Raw[] = [];
  const add = (entry: Raw): number => {
    names.push({ no: names.length + 1, ...entry });
    return names.length;
  };
  const tenures: Raw[] = [];
  for (const u of player.units) {
    const unit = add({ kind: "unit", id: u.id, name: u.name, firstWinDone: true });
    const g = player.generals.find((x) => x.id === u.generalId);
    if (g === undefined) continue;
    tenures.push({ unit, general: add({ kind: "person", id: g.id, name: g.name }) });
  }
  out.chronicle = { since: out.clock, events: [], names, tenures };
  return out;
}
