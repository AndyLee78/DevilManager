/**
 * 세이브 19 → 20: 연합군(T114). `GameState.coalition`과 `occupied`는 연합군이 생긴 뒤에만 있으므로 옛 세이브에
 * 더할 것이 없다. 버전만 올려, 연합군을 모르는 옛 코드가 새 세이브를 열지 않게 한다.
 */

type Raw = Record<string, unknown>;

export function migrateV19toV20(raw: Raw): Raw {
  return structuredClone(raw);
}
