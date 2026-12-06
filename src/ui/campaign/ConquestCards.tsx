import { useState } from "react";
import { t } from "@content/text";
import {
  conquestChoices,
  conquestNetIncome,
  conquestPreview,
  type ConquestChoice,
} from "@game/conquest";
import { seasonSettleTotal } from "@game/forecast";
import type { Expedition, GameState } from "@game/types";
import { campaignContent, useCampaignStore } from "./campaignStore";
import { money, placeName, signed } from "./format";

/**
 * 점령 선택(3단계 T34): 멸망과 속국 카드 두 장. 카드마다 계절 순수입 예상, 위협도 변화,
 * 왕국군과 장군의 처리. 고른 뒤 되돌릴 수 없다는 확인을 한 번 더 받는다.
 * 순수입 예상은 game/conquest의 conquestNetIncome이 계산한다(화면은 다시 계산하지 않는다).
 */

const CHOICES: readonly ConquestChoice[] = ["ruin", "vassal"];

export function ConquestCards({ exp, game }: { exp: Expedition; game: GameState }) {
  const conquer = useCampaignStore((s) => s.conquer);
  const [picked, setPicked] = useState<ConquestChoice | null>(null);
  const content = campaignContent();
  const c = content.campaign.conquest;
  const allowed = conquestChoices(game, exp.targetId);
  const now = seasonSettleTotal(game, content);
  const pct = (v: number) => Math.round(v * 1000) / 10;
  return (
    <div className="conquest">
      <div className="conquest-head">
        <span className="gold">
          {t("ui.conquest.title")} · {placeName(exp.targetId)}
        </span>{" "}
        <span className="tiny dim">{t("ui.conquest.sub")}</span>
      </div>
      <div className="conquest-cards">
        {CHOICES.map((choice) => {
          const ok = allowed.includes(choice);
          const p = conquestPreview(exp.targetId, choice, content);
          const net = conquestNetIncome(game, choice, content);
          return (
            <div
              key={choice}
              className={`conquest-card conquest-card-${choice}${picked === choice ? " selected" : ""}${
                ok ? "" : " off"
              }`}
            >
              <h4>{t(`ui.exp.conquest.${choice}`)}</h4>
              <div className="conquest-net">
                {t("ui.conquest.net")}{" "}
                <b className={net !== undefined && net >= 0 ? "green" : "red"}>
                  {net === undefined ? "—" : signed(net)}
                </b>
              </div>
              <div className="tiny dim">
                {net !== undefined &&
                  t("ui.conquest.netLine", { now: signed(now), next: signed(net) })}{" "}
                · {t("ui.conquest.netNote")}
              </div>
              <ul className="conquest-list small">
                <li className="red">
                  {t("ui.conquest.threat", {
                    from: game.lord.threat,
                    to: game.lord.threat + p.threat,
                  })}
                </li>
                <li>{t("ui.conquest.income", { n: money(p.seasonIncome) })}</li>
                {p.loot > 0 && (
                  <li className="gold">{t("ui.conquest.loot", { n: money(p.loot) })}</li>
                )}
                <li>{t(`ui.conquest.army.${choice}`)}</li>
                <li>
                  {t(`ui.conquest.generals.${choice}`, {
                    s: pct(c.generalFate.surrender),
                    e: pct(c.generalFate.exile),
                    v: pct(c.generalFate.vanish),
                  })}
                </li>
                {choice === "vassal" && (
                  <li className="dim">
                    {t("ui.conquest.hostageHint", {
                      u: content.campaign.hostage.unrest,
                      th: content.campaign.hostage.threat,
                    })}
                  </li>
                )}
                <li className="dim">
                  {t(`ui.conquest.after.${choice}`, {
                    p: pct(content.campaign.unrest.remnantYearly),
                    u: c.vassalStartUnrest,
                    tax: pct(c.vassalTax),
                  })}
                </li>
              </ul>
              {!ok && <div className="tiny red">{t("ui.conquest.betrayed")}</div>}
              <button
                type="button"
                disabled={!ok || picked !== null}
                autoFocus={choice === allowed[0] && picked === null}
                onClick={() => {
                  setPicked(choice);
                }}
              >
                {t("ui.conquest.pick")}
              </button>
            </div>
          );
        })}
      </div>
      {picked !== null && (
        <div className="confirm-box small">
          <div className="red">
            {t("ui.conquest.confirm", { choice: t(`ui.exp.conquest.${picked}`) })}
          </div>
          <div className="confirm-actions">
            <button
              type="button"
              autoFocus
              onClick={() => {
                conquer(picked);
              }}
            >
              {t("ui.conquest.yes")}
            </button>
            <button
              type="button"
              onClick={() => {
                setPicked(null);
              }}
            >
              {t("ui.conquest.no")}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
