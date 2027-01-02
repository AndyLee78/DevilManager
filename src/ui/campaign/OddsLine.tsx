import { t } from "@content/text";
import type { Odds, OddsMark } from "@game/odds";
import { WordText } from "./Words";

/** 떠나기 전과 배치 화면에서 보이는 승산(T172). 모르면 모른다고 한다. */
const COLOR: Record<OddsMark, string> = {
  good: "green",
  even: "gold",
  bad: "red",
  unknown: "red",
};

function gauge(odds: Odds): string {
  return odds.theirs === undefined
    ? t("ui.odds.gaugeOurs", { ours: odds.ours.toFixed(1) })
    : t(odds.noisy === true ? "ui.odds.gaugeNoisy" : "ui.odds.gauge", {
        ours: odds.ours.toFixed(1),
        theirs: odds.theirs,
      });
}

export function OddsLines({
  odds,
  frontier = false,
}: {
  odds: Odds;
  /** 변방 던전이 아직 열려 있어 먼저 힘을 기를 수 있다. */
  frontier?: boolean;
}) {
  return (
    <div className={`odds odds-${odds.mark}`}>
      <div className={COLOR[odds.mark]}>{t(`ui.odds.${odds.mark}`)}</div>
      <div className="tiny">
        <WordText text={gauge(odds)} words={["power"]} />
      </div>
      {odds.generals !== undefined && (
        <div className="tiny dim">{t("ui.odds.generals", { n: odds.generals })}</div>
      )}
      {frontier && odds.mark === "bad" && <div>{t("ui.odds.frontier")}</div>}
    </div>
  );
}
