import { t } from "@content/text";
import { staffAdvice } from "@game/staffAdvice";
import type { GameState } from "@game/types";
import { Win } from "@ui/theme/Win";
import { campaignContent, useCampaignStore } from "./campaignStore";
import { money } from "./format";

/** 참모의 추천(T67): 빚(Q-052), 후임과 보충. 추천만 하고 아무것도 바꾸지 않는다. 권할 것이 없으면 보이지 않는다. */
export function StaffAdvicePanel({ game }: { game: GameState }) {
  const setScreen = useCampaignStore((s) => s.setScreen);
  const { debt, successors, reinforce } = staffAdvice(game, campaignContent());
  const units = successors.length + (reinforce === undefined ? 0 : 1);
  const count = units + (debt === undefined ? 0 : 1);
  if (count === 0) return null;
  return (
    <Win
      title={t("ui.staff.advice")}
      sub={t("ui.hq.newsCount", { n: count })}
      help={t("ui.staff.advice.note")}
      className="staff-advice"
    >
      {debt !== undefined && (
        <div className="news-item small">
          <span className="pill">{t("ui.staff.advice.debt")}</span>{" "}
          <span className="red">
            {t("ui.staff.advice.debtNow", {
              n: money(debt.endBalance),
              coh: -campaignContent().campaign.economy.bankruptCohPerSeason,
            })}
          </span>{" "}
          {t(debt.canSell ? "ui.staff.advice.debtSell" : "ui.staff.advice.debtDungeon")}
          {debt.canSell && (
            <div>
              <button
                type="button"
                onClick={() => {
                  setScreen("market");
                }}
              >
                {t("ui.staff.advice.toMarket")}
              </button>
            </div>
          )}
        </div>
      )}
      {successors.map(({ unit, leaving, successor }) => (
        <div key={unit.id} className="news-item small">
          <span className="pill">{t("ui.staff.advice.successor")}</span>{" "}
          {t(leaving === undefined ? "ui.staff.advice.vacant" : "ui.staff.advice.leaving", {
            unit: unit.name,
            general: leaving?.general.name ?? "",
            heir: successor.general.name,
            n: Math.round(successor.ability),
          })}
        </div>
      ))}
      {reinforce !== undefined && (
        <div className="news-item small">
          <span className="pill">{t("ui.staff.advice.reinforce")}</span>{" "}
          {t("ui.staff.advice.short", {
            n: reinforce.short,
            troop: t(`troop.${reinforce.troop}`),
            cost: reinforce.cost,
          })}
          {reinforce.block !== undefined && (
            <span className="red"> {t(`error.${reinforce.block}`)}</span>
          )}
        </div>
      )}
      {units > 0 && (
        <button
          type="button"
          onClick={() => {
            setScreen("barracks");
          }}
        >
          {t("ui.succession.toBarracks")}
        </button>
      )}
    </Win>
  );
}
