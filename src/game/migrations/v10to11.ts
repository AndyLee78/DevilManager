/**
 * 세이브 10 → 11(5단계 T58): 마계 평의회.
 * 평의회 시작값(신임 50, 과제 없음, 특전 없음)을 넣는다. 계절 과제는 다음 계절 첫머리에, 연간 과제는 다음 봄에 나온다.
 * 신임과 계절 과제는 16 → 17이 다시 지운다. 여기서는 그때의 모양 그대로 둔다.
 * 이미 평의회가 있는 세이브는 그대로라 두 번 적용해도 결과가 같다.
 */

type Raw = Record<string, unknown>;

export function migrateV10toV11(raw: Raw): Raw {
  const next = structuredClone(raw);
  if (!("council" in next)) {
    next.council = {
      trust: 50,
      season: null,
      offer: [],
      annual: [],
      perks: [],
      marks: [],
      last: [],
    };
  }
  return next;
}
