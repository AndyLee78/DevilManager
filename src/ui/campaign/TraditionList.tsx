import { t } from "@content/text";
import { chronicleUnitNo, unitHistory } from "@game/chronicle";
import { sleepingAfterAssign, traditionStates } from "@game/traditions";
import type { GameState, UnitState } from "@game/types";
import { campaignContent } from "./campaignStore";
import { placeName, seasonText } from "./format";
import { traditionEffectText, traditionName, traditionNames, traditionWhy } from "./tradition";

/** 병영의 부대 전통(T125): 이름, 효과, 얻은 때와 까닭. 나중에 얻은 것이 위에 온다. */
export function TraditionList({ game, unit }: { game: GameState; unit: UnitState }) {
  const content = campaignContent();
  const no = chronicleUnitNo(game.chronicle, unit);
  const first = no === undefined ? undefined : unitHistory(game.chronicle, no).firstWin;
  const rows = traditionStates(unit, content).reverse();
  if (rows.length === 0 && first === undefined) {
    return <div className="small dim">{t("ui.tradition.none")}</div>;
  }
  return (
    <ul className="small tradition-list">
      {rows.map(({ tradition: x, awake, wakesAt }) => (
        <li key={`${x.id}-${x.kingdomId ?? ""}`} className={awake ? "" : "asleep"}>
          <b className={awake ? (x.id === "grudge" ? "red" : "gold") : "dim"}>
            {traditionName(x.id)}
          </b>{" "}
          {traditionEffectText(x, content)}
          {!awake && (
            <span className="tradition-wake">
              {" · "}
              {wakesAt === undefined
                ? t("ui.tradition.crowded", { n: content.campaign.traditions.wake.length })
                : t("ui.tradition.asleep", { c: wakesAt })}
            </span>
          )}
          <div className="tiny dim">{traditionWhy(x, unit, content)}</div>
        </li>
      ))}
      {first !== undefined && (
        <li>
          <b className="gold">{traditionName("firstBlood")}</b>{" "}
          {traditionEffectText({ id: "firstBlood" }, content)}
          <div className="tiny dim">
            {t("tradition.firstBlood.why", {
              when: seasonText(first.when),
              place: first.place === undefined ? t("ui.map.home") : placeName(first.place),
            })}
          </div>
        </li>
      )}
    </ul>
  );
}

/** 새 장군을 붙이면 연대가 내려가 잠들 전통. 없으면 아무것도 보이지 않는다. */
export function AssignSleepNote({ unit }: { unit: UnitState }) {
  const { cohesion, sleeping } = sleepingAfterAssign(unit, campaignContent());
  if (sleeping.length === 0) return null;
  return (
    <div className="tiny red">
      {t("ui.tradition.willSleep", {
        from: Math.round(unit.cohesion),
        to: Math.round(cohesion),
        list: traditionNames(sleeping),
      })}
    </div>
  );
}
