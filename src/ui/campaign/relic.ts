import type { Content } from "@content/schema";
import { t } from "@content/text";
import { relicEffect } from "@game/relics";
import { signed } from "./format";

/** 유물의 이름과 효과의 글(T132). 수는 전투에 싣는 값과 같은 곳(relicEffect)에서 읽는다. */

export function relicName(id: string): string {
  return t(`relic.${id}`);
}

function effectText(id: string, content: Content, form: "effect" | "short"): string {
  const effect = relicEffect(id, content);
  if (effect === undefined) return "";
  return "morale" in effect
    ? t(`ui.relic.${form}.morale`, { n: signed(effect.morale) })
    : t(`ui.relic.${form}.damage`, { n: `${signed(effect.damage * 100)}%` });
}

export const relicEffectText = (id: string, content: Content) => effectText(id, content, "effect");

/** 배치 카드의 짧은 줄. */
export const relicShortText = (id: string, content: Content) => effectText(id, content, "short");
