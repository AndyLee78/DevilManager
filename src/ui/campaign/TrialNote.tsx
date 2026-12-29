import { nameText, t } from "@content/text";
import { trialOutlook } from "@game/trial";
import type { GameState, GeneralState } from "@game/types";
import { bloodEffectText } from "./blood";
import { campaignContent } from "./campaignStore";

/**
 * 시련 던전에 들어가기 전에 알리는 것(T147): 한 해 한 번, 병사의 각성, 혈통 각성을 판정받을 장군과 확률.
 * 지도, 원정, 배치 화면이 함께 쓴다. unitIds는 출전할 부대다.
 */
export function TrialNote({ game, unitIds }: { game: GameState; unitIds: readonly string[] }) {
  const content = campaignContent();
  const o = trialOutlook(game, unitIds, content);
  const trait = t(`trait.${o.trait}`);
  const names = (list: readonly GeneralState[]) => list.map((g) => nameText(g.name)).join(", ");
  return (
    <div className="trial-note small">
      <div className="dim">{t("ui.trial.once")}</div>
      <div className="dim">{t("ui.trial.soldier", { m: o.soldierMult })}</div>
      {!o.bloodOpen ? (
        <div className="dim">{t("ui.trial.bloodLater", { rank: t(`rank.${o.bloodRank}`) })}</div>
      ) : (
        <>
          {o.ready.length > 0 && (
            <div className="trial-ready">
              <i className="blood-mark" aria-hidden="true" />{" "}
              {t("ui.trial.bloodReady", {
                p: Math.round(o.chance * 100),
                trait,
                names: names(o.ready),
              })}
              <div>{t("ui.trial.effect", { effect: bloodEffectText(o.trait, content) })}</div>
            </div>
          )}
          {o.others.length > 0 && (
            <div className="dim">{t("ui.trial.bloodOthers", { names: names(o.others) })}</div>
          )}
          {o.ready.length + o.others.length === 0 && (
            <div className="dim">{t("ui.trial.bloodNone", { trait })}</div>
          )}
        </>
      )}
    </div>
  );
}
