import type { currentGoal } from "@game/guide";
import { COALITION_ID } from "@game/muster";
import { HEROES_ID } from "@game/heroParty";
import { remnantKingdom } from "@game/territory";
import { t } from "@content/text";
import type { Clock } from "@game/types";
import { campaignContent } from "./campaignStore";

/** 「2년 차 · 봄 · 1주」. 주는 0부터 세므로 화면에는 1을 더한다. */
export function clockText(c: Clock): string {
  return t("ui.clock", { year: c.year, season: t(`season.${c.season}`), week: c.week + 1 });
}

/** 「2년 차 봄」. 주까지 적지 않는 연대기에 쓴다(T70). */
export function seasonText(c: Clock): string {
  return t("ui.chronicle.when", { year: c.year, season: t(`season.${c.season}`) });
}

/** 왕국·던전·본거지 이름. 정찰 대상인 연합군(T115)과 용사(T118)도 여기서 부른다. */
export function placeName(id: string): string {
  if (id === COALITION_ID) return t("ui.pill.coalition");
  if (id === HEROES_ID) return t("ui.pill.heroes");
  const remnant = remnantKingdom(id);
  if (remnant !== undefined) return t("dungeon.remnant", { kingdom: t(`kingdom.${remnant}`) });
  const kind = campaignContent().map.nodes.find((n) => n.id === id)?.kind;
  if (kind === "home") return t("ui.map.home");
  return kind === "dungeon" ? t(`dungeon.${id}`) : t(`kingdom.${id}`);
}

export function signed(n: number): string {
  const r = Math.round(n * 10) / 10;
  return r > 0 ? `+${r}` : r < 0 ? `−${Math.abs(r)}` : "0";
}

/** 공물 표시: 소수 첫째 자리까지. */
export function money(n: number): string {
  return String(Math.round(n * 10) / 10);
}

/** 부대의 능력. 장비(T129)가 있으면 「62 +1」처럼 따로 적는다. 모든 화면이 이 모양을 쓴다. */
export function abilityText(ability: number, gear = 0): string {
  return gear === 0 ? String(Math.round(ability)) : `${Math.round(ability)} +${gear}`;
}

/** 목표 줄의 글. 마지막 왕국(T107)이 있으면 이름을 넣는다. */
export function goalText(goal: ReturnType<typeof currentGoal>): string {
  const { kingdomId } = goal;
  return t(goal.key, {
    ...goal.params,
    ...(kingdomId === undefined ? {} : { kingdom: placeName(kingdomId) }),
  });
}
