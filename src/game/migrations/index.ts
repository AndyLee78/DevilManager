import { fail, ok, type Result } from "../result";

/**
 * 세이브 마이그레이션(기술 설계서 8절). 2단계 T20은 틀만 둔다.
 * 버전 N의 세이브를 N+1로 올리는 함수를 MIGRATIONS[N]에 둔다. 지금은 1이 최신이라 비어 있다(1 → 1은 항등).
 */

export const CURRENT_SAVE_VERSION = 1;

type Migration = (raw: Record<string, unknown>) => Record<string, unknown>;

export const MIGRATIONS: Readonly<Record<number, Migration>> = {};

/** 읽은 JSON 객체를 최신 버전으로 올린다. 검증은 하지 않는다(parseSave가 한다). */
export function migrate(
  raw: unknown,
  migrations: Readonly<Record<number, Migration>> = MIGRATIONS,
  current: number = CURRENT_SAVE_VERSION,
): Result<Record<string, unknown>> {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return fail("saveCorrupt");
  }
  let data = raw as Record<string, unknown>;
  let version = data.saveVersion;
  if (typeof version !== "number" || !Number.isInteger(version) || version < 1) {
    return fail("saveCorrupt");
  }
  if (version > current) {
    return fail("saveTooNew");
  }
  while (version < current) {
    const step = migrations[version];
    if (step === undefined) {
      return fail("saveNoMigration");
    }
    data = { ...step(data), saveVersion: version + 1 };
    version += 1;
  }
  return ok(data);
}
