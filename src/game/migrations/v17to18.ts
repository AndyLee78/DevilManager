import type { Content } from "@content/schema";
import { defaultLordPortrait } from "../portraits";
import type { LineageId } from "../types";

/**
 * 세이브 17 → 18: 군주의 얼굴(T84). 옛 세이브는 게임 시드로 혈족 안에서 한 장을 정한다.
 * rng를 쓰지 않는다. 이미 있으면 그대로라 두 번 적용해도 결과가 같다.
 */

type Raw = Record<string, unknown>;

export function migrateV17toV18(raw: Raw, content: Content): Raw {
  const out = structuredClone(raw);
  const lord = out.lord as Raw;
  lord.portraitId ??= defaultLordPortrait(out.seed as number, lord.lineage as LineageId, content);
  return out;
}
