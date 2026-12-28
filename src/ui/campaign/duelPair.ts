import { nameText, t } from "@content/text";
import type { DuelForecast, DuelMark } from "@game/duelForecast";
import { heroJobText } from "./heroLook";

/** 화면에 보이는 결투. 「기만」으로 고른 곳(T126)은 유불리 대신 그렇게 적는다. */
export type ShownDuel = Omit<DuelForecast, "mark"> & { mark: DuelMark | "deceived" };

/** 「F3 우리 대 적 (장군)」. 결투 줄과 기만 고르기가 함께 쓴다. */
export function duelPairText(d: ShownDuel, unitName: (id: string) => string | undefined): string {
  return t("ui.duel.pair", {
    cell: d.cell,
    our: nameText(unitName(d.ourUnitId) ?? d.ourUnitId),
    enemy:
      d.hero === undefined
        ? t(d.enemyHasGeneral ? "ui.duel.withGeneral" : "ui.duel.noGeneral", {
            troop: t(`troop.${d.enemyTroop}`),
          })
        : `${heroJobText(d.hero)} ${nameText(d.hero)}`,
  });
}
