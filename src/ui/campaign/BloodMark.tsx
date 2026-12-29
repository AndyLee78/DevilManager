import type { TraitId } from "@game/types";
import { bloodEffectText, bloodName } from "./blood";
import { campaignContent } from "./campaignStore";

/** 깨어난 피의 표시(T147): 핏방울과 이름. 유물의 마름모, 전통의 「」와 모양이 다르다. */
export function BloodMark({ trait, effect = false }: { trait: TraitId; effect?: boolean }) {
  return (
    <span className="blood-line">
      <i className="blood-mark" aria-hidden="true" /> {bloodName(trait)}
      {effect && <> · {bloodEffectText(trait, campaignContent())}</>}
    </span>
  );
}
