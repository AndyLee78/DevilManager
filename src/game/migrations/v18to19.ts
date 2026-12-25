/**
 * 세이브 18 → 19: 엔딩(T108). `GameState.ending`은 최종전에서 이긴 뒤에만 생기므로 옛 세이브에 더할 것이 없다.
 * 버전만 올려, 엔딩을 모르는 옛 코드가 새 세이브를 열지 않게 한다.
 */

type Raw = Record<string, unknown>;

export function migrateV18toV19(raw: Raw): Raw {
  return structuredClone(raw);
}
