import type { Content } from "@content/schema";

/**
 * 세이브 2 → 3(4단계 T37, 데이터 명세 10.2).
 * - 군주 출신: 출신이 없던 세이브는 lineageLegacy(철뿔)로 둔다. 철뿔의 시작 보정(병영 +1)은 주지 않는다.
 * - 그림자의 무료 첫 정찰: 없음.
 * 이미 있는 칸은 건드리지 않으므로 두 번 적용해도 결과가 같다.
 */

type Raw = Record<string, unknown>;

function isRecord(v: unknown): v is Raw {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

export function migrateV2toV3(raw: Raw, content: Content): Raw {
  if (!isRecord(raw.lord)) return raw;
  return {
    ...raw,
    lord: {
      lineage: content.campaign.lineageLegacy,
      freeScout: false,
      ...raw.lord,
    },
  };
}
