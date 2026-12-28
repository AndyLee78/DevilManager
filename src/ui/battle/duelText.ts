import { t } from "@content/text";
import type { Content } from "@content/schema";
import type { DuelCue, UnitSnapshot } from "@render/battle/timeline";
import type { DuelText } from "@render/duel/DuelPainter";
import { parseCell } from "@render/layout";

/** 결투 장면에 적을 글. 이름이 없으면 병종으로 부르고, 효과의 수는 밸런스에서 읽는다(기획서 13.2절). */
export function duelText(
  cue: Pick<DuelCue, "a" | "b" | "cell" | "result" | "rout" | "deceived">,
  units: readonly UnitSnapshot[],
  duel: Pick<Content["balance"]["duel"], "initiativeBonus" | "lossHpRatio" | "drawHpRatio">,
  names: { general?: (id: string) => string; unit?: (id: string) => string | undefined },
): DuelText {
  const name = (id: string): string => {
    const u = units.find((x) => x.id === id);
    const general = u?.generalId === undefined ? undefined : names.general?.(u.generalId);
    return general ?? names.unit?.(id) ?? (u === undefined ? id : t(`troop.${u.troop}`));
  };
  const pct = (ratio: number) => ({ pct: Math.round(ratio * 100) });
  const { row, lane } = parseCell(cue.cell);
  let outcome = t("ui.duelStage.draw", pct(duel.drawHpRatio));
  if (cue.result === "aWin") {
    outcome = cue.rout ? t("ui.duelStage.rout") : t("ui.duelStage.win", pct(duel.initiativeBonus));
  } else if (cue.result === "bWin") {
    outcome = cue.rout ? t("ui.duelStage.routed") : t("ui.duelStage.loss", pct(duel.lossHpRatio));
  }
  if (cue.deceived !== undefined) {
    outcome = t("ui.duelStage.deceived", pct(duel.drawHpRatio));
  }
  return {
    title: t("ui.duelStage.title"),
    a: name(cue.a),
    b: name(cue.b),
    place: t("ui.duelStage.place", { lane, row: t(`row.${row}`) }),
    outcome,
  };
}
