import { t } from "@content/text";
import { detectChance, scoutCost, scoutMayBeLate, type ScoutMode } from "@game/intel";
import { HEROES_ID } from "@game/heroParty";
import { COALITION_ID } from "@game/muster";
import { campaignContent, useCampaignStore } from "./campaignStore";
import { placeName } from "./format";

/** 정찰을 보내기 전의 확인. 지도의 왕국과 연합군(T115)이 함께 쓴다. */
export function ScoutConfirm({
  id,
  mode,
  onDone,
}: {
  id: string;
  mode: ScoutMode;
  onDone: () => void;
}) {
  const scout = useCampaignStore((s) => s.scout);
  const game = useCampaignStore((s) => s.game);
  const content = campaignContent();
  const spec = content.campaign.intel[mode];
  const cost = game === null ? spec.cost : scoutCost(game, mode, content);
  const result =
    mode === "scout"
      ? t("ui.scout.resultGain", {
          n: content.campaign.intel.scout.levelGain,
          max: content.campaign.intel.scout.maxLevel,
        })
      : t("ui.scout.resultSet", { n: content.campaign.intel.force.setLevel });
  return (
    <div className="confirm-box small">
      <div className="gold">
        {t("ui.scout.summary", {
          target: placeName(id),
          mode: t(`scout.mode.${mode}`),
          cost,
        })}
      </div>
      <div>
        {t("ui.scout.arrive", { a: spec.arriveWeeks[0], b: spec.arriveWeeks[1] })} · {result} ·{" "}
        <span className="red">
          {t("ui.scout.detect", {
            n: Math.round(detectChance(game ?? { family: [] }, spec.detect, id, content) * 100),
          })}
        </span>
      </div>
      {game !== null && scoutMayBeLate(game, id, mode, content) && (
        <div className="red">
          {t("ui.scout.late", { n: content.campaign.season.weeks - game.clock.week })}
        </div>
      )}
      <div className="tiny dim">
        {t(id === COALITION_ID || id === HEROES_ID ? "ui.coalition.scoutNote" : "ui.scout.note")}
      </div>
      <div className="confirm-actions">
        <button
          type="button"
          autoFocus
          onClick={() => {
            if (scout(id, mode)) onDone();
          }}
        >
          {t("ui.scout.confirm")}
        </button>
        <button type="button" onClick={onDone}>
          {t("ui.scout.cancel")}
        </button>
      </div>
    </div>
  );
}
