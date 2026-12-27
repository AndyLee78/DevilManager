/**
 * 세이브 21 → 22: 권능(T121). `lord.powers`와 `lord.powersSealedUntil`은 장전을 고르거나 용사에게 진 뒤에만
 * 있으므로 옛 세이브에 더할 것이 없다. 장전은 먼저 열린 권능으로 채워진다. 지난 패배로 봉인하지는 않는다.
 */

type Raw = Record<string, unknown>;

export function migrateV21toV22(raw: Raw): Raw {
  return structuredClone(raw);
}
