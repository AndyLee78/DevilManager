import type { Content } from "@content/schema";
import { t } from "@content/text";
import { traitRow } from "@game/royals";
import type { TraitId } from "@game/types";

/** 깨어난 혈통 특성의 글(T147). 수는 전투(balance.bloodTraits)와 규칙(campaign.bloodline)에서 그대로 읽는다. */

function battleNumber(trait: TraitId, { bloodTraits: k }: Content["balance"]): number {
  switch (trait) {
    case "spear":
      return Math.round(k.spear.critChance * 100);
    case "fortress":
      return Math.round((1 - k.fortress.duelTakenMult) * 100);
    case "arcana":
      return k.arcana.powerMult;
    case "riding":
      return Math.round((k.riding.chargeMult - 1) * 100);
  }
}

export function bloodName(trait: TraitId): string {
  return t("ui.blood.name", { trait: t(`trait.${trait}`) });
}

/** 전투 효과. */
export function bloodEffectText(trait: TraitId, content: Content): string {
  return t(`ui.blood.effect.${trait}`, { n: battleNumber(trait, content.balance) });
}

/** 깨어나는 순간 장군이 얻는 것: 자연 적성, 비술은 정신. */
export function bloodGiftText(trait: TraitId, content: Content): string {
  return trait === "arcana"
    ? t("ui.blood.gift.mind", { n: content.campaign.bloodline.arcanaMind })
    : t("ui.blood.gift.row", { row: t(`row.${traitRow(trait, content)}`) });
}
