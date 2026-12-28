import type { Content, TraditionId } from "@content/schema";
import { nameText, t } from "@content/text";
import type { BattleResult } from "@engine/battle/types";
import { traditionsToCome } from "@game/battleOutcome";
import { chronicleName } from "@game/chronicle";
import { traditionValue } from "@game/traditions";
import type { GameState, UnitState, UnitTradition } from "@game/types";
import { placeName, seasonText, signed } from "./format";

/** 전통의 이름, 까닭, 효과의 글(T125). 수는 전투에 싣는 값과 같은 곳(traditionValue)에서 읽는다. */

export function traditionName(id: TraditionId): string {
  return t("ui.tradition.name", { name: t(`tradition.${id}`) });
}

export function traditionNames(list: readonly UnitTradition[]): string {
  return list.map((x) => traditionName(x.id)).join(", ");
}

/** 그 전통의 값. 사기와 연대는 부호를 붙이고, 피해는 %로 쓴다. */
function valueText(id: TraditionId, content: Content): string {
  const v = traditionValue(id, content);
  if (id === "heroHunter" || id === "vengeance") return `${signed(v * 100)}%`;
  return id === "oldFlag" ? String(v) : signed(v);
}

export function traditionEffectText(
  { id, kingdomId }: Pick<UnitTradition, "kingdomId"> & { id: TraditionId },
  content: Content,
): string {
  return t(`tradition.${id}.effect`, {
    n: valueText(id, content),
    kingdom: kingdomId === undefined ? "" : placeName(kingdomId),
  });
}

/** 배치 카드의 짧은 줄. 이번 적에게 듣는 것만 쓰므로 상대는 적지 않는다. */
export function traditionShortText(id: UnitTradition["id"], content: Content): string {
  return t(`tradition.${id}.short`, { n: valueText(id, content) });
}

/** 얻은 때와 까닭. 「오래된 깃발」은 10년을 채웠는지, 장군의 은퇴였는지를 창설한 해로 가른다. */
export function traditionWhy(x: UnitTradition, unit: UnitState, content: Content): string {
  const { years } = content.campaign.traditions.oldFlag;
  const byYears = unit.since !== undefined && x.at.year - unit.since >= years;
  const key =
    x.id === "oldFlag" && !byYears ? "tradition.oldFlag.whyRetired" : `tradition.${x.id}.why`;
  return t(key, {
    when: seasonText(x.at),
    place: x.place === undefined ? "" : placeName(x.place),
    y: years,
  });
}

/** 결과 창에 이름을 모두 적는 부대 수. 넘으면 첫 부대와 나머지의 수로 줄인다. 화면 배치의 수다. */
const NAMED = 2;

/** 이 결과를 반영하면 새로 생길 전통의 줄(T125). 첫 공성에서는 열한 부대가 한꺼번에 얻는다. */
export function earnedLines(
  game: GameState,
  result: BattleResult,
  content: Content,
): { name: string; units: string }[] {
  return traditionsToCome(game, result, content).map(({ event, after }) => {
    const names = (event.units ?? []).map((no) => nameText(chronicleName(after.chronicle, no)));
    return {
      name: traditionName(event.tradition ?? "firstBlood"),
      units:
        names.length > NAMED
          ? t("ui.tradition.more", { list: names[0]!, n: names.length - 1 })
          : names.join(" · "),
    };
  });
}
