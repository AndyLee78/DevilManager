import type { Content } from "@content/schema";
import { fail, ok, type Result } from "../result";
import { migrateV1toV2 } from "./v1to2";
import { migrateV2toV3 } from "./v2to3";
import { migrateV3toV4 } from "./v3to4";
import { migrateV4toV5 } from "./v4to5";
import { migrateV5toV6 } from "./v5to6";
import { migrateV6toV7 } from "./v6to7";
import { migrateV7toV8 } from "./v7to8";
import { migrateV8toV9 } from "./v8to9";
import { migrateV9toV10 } from "./v9to10";
import { migrateV10toV11 } from "./v10to11";
import { migrateV11toV12 } from "./v11to12";
import { migrateV12toV13 } from "./v12to13";
import { migrateV13toV14 } from "./v13to14";
import { migrateV14toV15 } from "./v14to15";
import { migrateV15toV16 } from "./v15to16";
import { migrateV16toV17 } from "./v16to17";
import { migrateV17toV18 } from "./v17to18";
import { migrateV18toV19 } from "./v18to19";
import { migrateV19toV20 } from "./v19to20";
import { migrateV20toV21 } from "./v20to21";
import { migrateV21toV22 } from "./v21to22";
import { migrateV22toV23 } from "./v22to23";
import { migrateV23toV24 } from "./v23to24";
import { migrateV24toV25 } from "./v24to25";
import { migrateV25toV26 } from "./v25to26";
import { migrateV26toV27 } from "./v26to27";
import { migrateV27toV28 } from "./v27to28";
import { migrateV28toV29 } from "./v28to29";
import { migrateV29toV30 } from "./v29to30";

/**
 * 세이브 마이그레이션(기술 설계서 8절).
 * 버전 N의 세이브를 N+1로 올리는 함수를 MIGRATIONS[N]에 둔다. 단계 함수는 순수하다.
 * 콘텐츠(계수)는 읽기만 한다.
 */

export const CURRENT_SAVE_VERSION = 30;

export type Migration = (raw: Record<string, unknown>, content: Content) => Record<string, unknown>;

export const MIGRATIONS: Readonly<Record<number, Migration>> = {
  1: migrateV1toV2,
  2: migrateV2toV3,
  3: migrateV3toV4,
  4: migrateV4toV5,
  5: migrateV5toV6,
  6: migrateV6toV7,
  7: migrateV7toV8,
  8: migrateV8toV9,
  9: migrateV9toV10,
  10: migrateV10toV11,
  11: migrateV11toV12,
  12: migrateV12toV13,
  13: migrateV13toV14,
  14: migrateV14toV15,
  15: migrateV15toV16,
  16: migrateV16toV17,
  17: migrateV17toV18,
  18: migrateV18toV19,
  19: migrateV19toV20,
  20: migrateV20toV21,
  21: migrateV21toV22,
  22: migrateV22toV23,
  23: migrateV23toV24,
  24: migrateV24toV25,
  25: migrateV25toV26,
  26: migrateV26toV27,
  27: migrateV27toV28,
  28: migrateV28toV29,
  29: migrateV29toV30,
};

/** 읽은 JSON 객체를 최신 버전으로 올린다. 검증은 하지 않는다(parseSave가 한다). */
export function migrate(
  raw: unknown,
  content: Content,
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
    data = { ...step(data, content), saveVersion: version + 1 };
    version += 1;
  }
  return ok(data);
}
