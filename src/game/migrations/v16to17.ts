/**
 * 세이브 16 → 17: 평의회의 계절 과제와 신임을 없앤다(T73, Q-041).
 * 신임, 이번 계절 과제, 지난 계절 과제의 판정, 계절 과제만 쓰던 기준값과 전투 표시를 지운다.
 * 올해의 연간 과제(신임 80으로 둘을 골랐으면 둘 다)와 가진 특전은 그대로다. 두 번 적용해도 결과가 같다.
 */

type Raw = Record<string, unknown>;

export function migrateV16toV17(raw: Raw): Raw {
  const out = structuredClone(raw);
  const c = out.council as Raw;
  delete c.trust;
  delete c.season;
  c.annual = (c.annual as Raw[]).map((a) => {
    const base = { ...(a.base as Raw) };
    delete base.below60;
    delete base.unrest;
    return { ...a, base };
  });
  c.marks = (c.marks as Raw[]).filter((m) => m.mark === "middleWin");
  c.last = (c.last as Raw[])
    .filter((r) => r.kind !== "season")
    .map((r) => ({ id: r.id, done: r.done }));
  return out;
}
