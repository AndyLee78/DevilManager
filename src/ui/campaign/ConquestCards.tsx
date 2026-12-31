import { useState } from "react";
import { nameText, t } from "@content/text";
import { claimant } from "@game/alliance";
import {
  conquestChoices,
  conquestNetIncome,
  conquestPreview,
  type ConquestChoice,
} from "@game/conquest";
import { conquestOutlook } from "@game/conquestOutlook";
import { seasonSettleTotal } from "@game/forecast";
import type { Expedition, GameState } from "@game/types";
import { campaignContent, useCampaignStore } from "./campaignStore";
import { money, placeName, signed } from "./format";

/**
 * 점령 선택(3단계 T34): 멸망과 속국 카드 두 장. 카드마다 계절 순수입 예상, 위협도 변화,
 * 왕국군과 장군의 처리. 고른 뒤 되돌릴 수 없다는 확인을 한 번 더 받는다.
 * 순수입 예상은 game/conquest의 conquestNetIncome이 계산한다(화면은 다시 계산하지 않는다).
 */

/** 늘 보이는 카드. 괴뢰 왕조는 고를 수 있을 때만 더한다(T149). */
const CHOICES: readonly ConquestChoice[] = ["ruin", "vassal"];

/** 속국과 같은 글을 쓰는 줄의 열쇠. 괴뢰 왕조는 왕만 다른 속국이다. */
const baseOf = (choice: ConquestChoice) => (choice === "ruin" ? "ruin" : "vassal");

const pct = (v: number) => Math.round(v * 1000) / 10;

/** 왕족 공급과 오래 두었을 때의 위험(T66). 두 카드가 같은 차례로 적는다. */
function LongTerm({
  game,
  kingdomId,
  choice,
}: {
  game: GameState;
  kingdomId: string;
  choice: ConquestChoice;
}) {
  const { royals, revolt, remnant } = conquestOutlook(game, kingdomId, choice, campaignContent());
  return (
    <>
      <li>
        {t(`ui.conquest.royals.${baseOf(choice)}`, {
          p: pct(royals.birthYearly),
          n: royals.court.seasons,
          gift: money(royals.court.gift),
        })}
        {royals.seen !== undefined && (
          <div className="tiny dim">
            {t("ui.conquest.royals.seen", { a: royals.seen.adults, m: royals.seen.minors })}
          </div>
        )}
        {choice === "ruin" && royals.kin.length > 0 && (
          <div className="tiny red">
            {t("ui.conquest.royals.kin", { list: royals.kin.map((n) => nameText(n)).join(", ") })}
          </div>
        )}
        {royals.princes !== undefined && (
          <div className="tiny dim">
            {t("ui.conquest.royals.sworn", { p: pct(royals.princes.sworn) })}
          </div>
        )}
        {royals.princes !== undefined && royals.princes.kin.length > 0 && (
          <div className="tiny red">
            {t("ui.conquest.royals.princeKin", {
              list: royals.princes.kin.map((n) => nameText(n)).join(", "),
              n: royals.princes.loss,
            })}
          </div>
        )}
      </li>
      <li>
        <span className="gold">{t("ui.conquest.long")}</span>
        {remnant !== undefined && (
          <div>
            {t("ui.conquest.long.remnant", {
              p: pct(remnant.yearly),
              k: pct(remnant.incomeMult),
            })}
          </div>
        )}
        {revolt !== undefined && (
          <>
            <div>
              {t(`ui.conquest.long.revolt${revolt.soonest === revolt.latest ? ".once" : ""}`, {
                a: revolt.soonest,
                b: revolt.latest,
                th: revolt.threshold,
              })}
            </div>
            <div className="red">{t("ui.conquest.long.lost")}</div>
          </>
        )}
      </li>
    </>
  );
}

export function ConquestCards({ exp, game }: { exp: Expedition; game: GameState }) {
  const conquer = useCampaignStore((s) => s.conquer);
  const [picked, setPicked] = useState<ConquestChoice | null>(null);
  const content = campaignContent();
  const c = content.campaign.conquest;
  const allowed = conquestChoices(game, exp.targetId);
  const cards = [...CHOICES, ...allowed.filter((x) => !CHOICES.includes(x))];
  const king = allowed.includes("puppet") ? claimant(game, exp.targetId) : undefined;
  const now = seasonSettleTotal(game, content);
  return (
    <div className="conquest">
      <div className="conquest-head">
        <span className="gold">
          {t("ui.conquest.title")} · {placeName(exp.targetId)}
        </span>{" "}
        <span className="tiny dim">{t("ui.conquest.sub")}</span>
        <div className="tiny dim">{t("ui.conquest.netNote")}</div>
      </div>
      <table className="conquest-table small">
        <thead>
          <tr>
            <th />
            <th>{t("ui.conquest.net")}</th>
            <th>{t("ui.conquest.threatHead")}</th>
          </tr>
        </thead>
        <tbody>
          {allowed.map((choice) => {
            const net = conquestNetIncome(game, choice, content);
            const { threat } = conquestPreview(exp.targetId, choice, content);
            return (
              <tr key={choice}>
                <th>{t(`ui.exp.conquest.${choice}`)}</th>
                <td>{net === undefined ? "—" : signed(net - now)}</td>
                <td>{signed(threat)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <div className={`conquest-cards${king === undefined ? "" : " conquest-cards-3"}`}>
        {cards.map((choice) => {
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
                <b className={net !== undefined && net >= now ? "green" : "red"}>
                  {net === undefined ? "—" : signed(net - now)}
                </b>
              </div>
              <div className="tiny dim">
                {net !== undefined &&
                  t("ui.conquest.netLine", { now: signed(now), next: signed(net) })}
              </div>
              {/* 고르는 단추를 긴 설명 위에 두어 휴대폰에서 끝까지 내리지 않게 한다(T152). */}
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
              <ul className="conquest-list small">
                {choice === "puppet" && king !== undefined && (
                  <li className="gold">
                    {t("ui.conquest.king", { name: nameText(king.name) })}
                    <div className="tiny red">{t("ui.conquest.kingGone")}</div>
                    <div className="tiny green">
                      {t("ui.conquest.kingCalm", {
                        n: c.puppet.unrest,
                        m: content.campaign.unrest.base,
                      })}
                    </div>
                  </li>
                )}
                {choice !== "puppet" && king !== undefined && (
                  <li className="green">
                    {t("ui.conquest.kingBack", { name: nameText(king.name) })}
                  </li>
                )}
                <li className="red">
                  {t("ui.conquest.threat", {
                    from: game.lord.threat,
                    to: game.lord.threat + p.threat,
                  })}
                  <div className="tiny dim">{t("ui.conquest.threatFloor", { n: p.floor })}</div>
                </li>
                <li>{t("ui.conquest.income", { n: money(p.seasonIncome) })}</li>
                {p.loot > 0 && (
                  <li className="gold">{t("ui.conquest.loot", { n: money(p.loot) })}</li>
                )}
                <li>{t(`ui.conquest.army.${baseOf(choice)}`)}</li>
                <li>
                  {t(`ui.conquest.generals.${baseOf(choice)}`, {
                    s: pct(c.generalFate.surrender),
                    e: pct(c.generalFate.exile),
                    v: pct(c.generalFate.vanish),
                  })}
                </li>
                {choice !== "ruin" && (
                  <li className="dim">
                    {t("ui.conquest.hostageHint", {
                      u: content.campaign.hostage.unrest,
                      th: content.campaign.hostage.threat,
                    })}
                  </li>
                )}
                <li className="dim">
                  {t(`ui.conquest.after.${baseOf(choice)}`, {
                    u: c.vassalStartUnrest,
                    tax: pct(choice === "puppet" ? c.puppet.tax : c.vassalTax),
                  })}
                </li>
                <LongTerm game={game} kingdomId={exp.targetId} choice={choice} />
              </ul>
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
