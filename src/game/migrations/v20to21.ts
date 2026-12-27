/**
 * 세이브 20 → 21: 용사 원정(T117). `GameState.heroRaid`와 `fallenHeroes`는 용사가 온 뒤에만 있으므로 옛 세이브에
 * 더할 것이 없다. 버전만 올려, 용사를 모르는 옛 코드가 새 세이브를 열지 않게 한다.
 */

type Raw = Record<string, unknown>;

export function migrateV20toV21(raw: Raw): Raw {
  return structuredClone(raw);
}
