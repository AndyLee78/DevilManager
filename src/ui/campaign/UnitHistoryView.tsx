import { nameText, t } from "@content/text";
import { chronicleName, unitHistory } from "@game/chronicle";
import type { ChronicleState } from "@game/types";
import { placeName, seasonText } from "./format";
import { traditionName } from "./tradition";

/** 부대 역사(T70): 첫 승리, 역대 지휘관, 왕국과의 전투. 병영과 연대기가 함께 쓴다. */

export function UnitHistoryView({
  chronicle,
  no,
}: {
  chronicle: ChronicleState;
  /** 연대기 번호. 아직 아무 일도 없었으면 undefined. */
  no: number | undefined;
}) {
  const h = no === undefined ? undefined : unitHistory(chronicle, no);
  if (
    h === undefined ||
    (h.firstWin === undefined &&
      h.commanders.length === 0 &&
      h.battles.length === 0 &&
      h.traditions.length === 0)
  ) {
    return <div className="small dim">{t("ui.history.none")}</div>;
  }
  return (
    <div className="small unit-history">
      {h.firstWin !== undefined && (
        <div>
          {t("ui.history.firstWin", {
            when: seasonText(h.firstWin.when),
            place: h.firstWin.place === undefined ? t("ui.map.home") : placeName(h.firstWin.place),
          })}
        </div>
      )}
      {h.traditions.length > 0 && (
        <>
          <div className="tiny dim">{t("ui.history.traditions")}</div>
          <ul>
            {h.traditions.map((e) => (
              <li key={e.id}>
                {traditionName(e.tradition!)}{" "}
                <span className="tiny dim">
                  {seasonText(e.when)}
                  {e.place !== undefined && <> · {placeName(e.place)}</>}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
      {h.commanders.length > 0 && (
        <>
          <div className="tiny dim">{t("ui.history.commanders")}</div>
          <ol>
            {h.commanders.map((x, i) => (
              <li key={i} className={x.to === undefined ? "gold" : ""}>
                {nameText(chronicleName(chronicle, x.general))}{" "}
                <span className="tiny dim">
                  {x.from === undefined ? t("ui.history.before") : seasonText(x.from)} ~{" "}
                  {x.to === undefined ? t("ui.history.now") : seasonText(x.to)}
                  {x.end !== undefined && <> · {t(`ui.history.end.${x.end}`)}</>}
                </span>
              </li>
            ))}
          </ol>
        </>
      )}
      {h.battles.length > 0 && (
        <>
          <div className="tiny dim">{t("ui.history.battles", { n: h.battles.length })}</div>
          <ul>
            {[...h.battles].reverse().map((e) => (
              <li key={e.id}>
                <span className="tiny dim">{seasonText(e.when)}</span>{" "}
                {t(`chronicle.${e.kind}`, { place: placeName(e.place!) })}
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
