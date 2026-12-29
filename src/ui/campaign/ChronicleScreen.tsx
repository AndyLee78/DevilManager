import { useState } from "react";
import { nameText, t } from "@content/text";
import { chronicleName, goneUnits } from "@game/chronicle";
import type { ChronicleEvent, ChronicleKind, GameState } from "@game/types";
import { Win } from "@ui/theme/Win";
import { useCampaignStore } from "./campaignStore";
import { placeName, seasonText } from "./format";
import { UnitHistoryView } from "./UnitHistoryView";

/** 연대기(T70, 개선 기획서 I-10): 전쟁, 가문, 부대의 사건을 해마다 묶어 새것부터 보인다. */

const GROUPS = ["war", "family", "army"] as const;
type Group = (typeof GROUPS)[number];

const RECENT_YEARS = 3;

const GROUP_OF: Record<ChronicleKind, Group> = {
  reclaimed: "war",
  fieldWon: "war",
  fieldLost: "war",
  siegeWon: "war",
  siegeLost: "war",
  ruined: "war",
  vassal: "war",
  puppet: "war",
  rebellionWon: "war",
  rebellionLost: "war",
  independence: "war",
  coalitionWon: "war",
  coalitionLost: "war",
  heroesWon: "war",
  heroesLost: "war",
  landLost: "war",
  landRegained: "war",
  finale: "war",
  married: "family",
  allied: "family",
  allianceBroken: "family",
  born: "family",
  grown: "family",
  retired: "army",
  tradition: "army",
  relic: "army",
  firstWin: "army",
  unitSold: "army",
  unitLeft: "army",
};

function EventLine({ e, game }: { e: ChronicleEvent; game: GameState }) {
  const names = (list: number[] | undefined) =>
    (list ?? []).map((no) => nameText(chronicleName(game.chronicle, no)));
  const people = names(e.people);
  const units = names(e.units);
  const battle =
    e.place !== undefined && units.length > 0 && e.kind !== "firstWin" && e.kind !== "tradition";
  return (
    <li>
      <span className="tiny dim chron-season">{t(`season.${e.when.season}`)}</span>
      <div>
        {t(`chronicle.${e.kind}`, {
          place: e.place === undefined ? "" : placeName(e.place),
          a: people[0] ?? "",
          b: people[1] ?? "",
          units: units.join(" · "),
          relic: e.relic === undefined ? "" : t(`relic.${e.relic}`),
          tradition: e.tradition === undefined ? "" : t(`tradition.${e.tradition}`),
        })}
        {battle && (
          <div className="tiny dim">
            {t("ui.chronicle.units", { n: units.length })}
            {people.length > 0 && <> · {t("ui.chronicle.led", { list: people.join(", ") })}</>}
          </div>
        )}
      </div>
    </li>
  );
}

export function ChronicleScreen({ game }: { game: GameState }) {
  const replayEnding = useCampaignStore((s) => s.replayEnding);
  const [group, setGroup] = useState<Group | null>(null);
  // 휴대폰에서는 최근 몇 해만 펴고 나머지는 단추로 편다(T100). 가리는 일은 campaign.css가 한다.
  const [all, setAll] = useState(false);
  const c = game.chronicle;
  const shown = c.events.filter((e) => group === null || GROUP_OF[e.kind] === group).reverse();
  const years = [...new Set(shown.map((e) => e.when.year))];
  const gone = goneUnits(c);
  return (
    <div className="chronicle">
      <Win title={t("ui.camp.nav.chronicle")} sub={t("ui.chronicle.sub", { n: c.events.length })}>
        {game.ending !== undefined && (
          <button type="button" className="chron-ending" onClick={replayEnding}>
            {t("ui.ending.replay", { ending: t(`ending.${game.ending.kind}`) })}
          </button>
        )}
        <div className="chron-filter">
          {[null, ...GROUPS].map((g) => (
            <button
              key={g ?? "all"}
              type="button"
              className={g === group ? "active" : ""}
              aria-pressed={g === group}
              onClick={() => {
                setGroup(g);
              }}
            >
              {t(`ui.chronicle.group.${g ?? "all"}`)}
            </button>
          ))}
        </div>
        {shown.length === 0 && <div className="small dim">{t("ui.chronicle.none")}</div>}
        {years.map((y, i) => (
          <section key={y} className={!all && i >= RECENT_YEARS ? "chron-old" : undefined}>
            <h4 className="gold chron-year">{t("ui.chronicle.year", { year: y })}</h4>
            <ul className="chron-list small">
              {shown
                .filter((e) => e.when.year === y)
                .map((e) => (
                  <EventLine key={e.id} e={e} game={game} />
                ))}
            </ul>
          </section>
        ))}
        {!all && years.length > RECENT_YEARS && (
          <button
            type="button"
            className="chron-more"
            onClick={() => {
              setAll(true);
            }}
          >
            {t("ui.chronicle.more", { n: years.length - RECENT_YEARS })}
          </button>
        )}
        {c.since !== undefined && (
          <div className="tiny dim">{t("ui.chronicle.since", { when: seasonText(c.since) })}</div>
        )}
      </Win>
      <Win title={t("ui.chronicle.gone")} sub={String(gone.length)}>
        {gone.length === 0 ? (
          <div className="small dim">{t("ui.chronicle.noGone")}</div>
        ) : (
          gone.map((n) => (
            <details key={n.no} className="small">
              <summary>{nameText(n.name)}</summary>
              <UnitHistoryView chronicle={c} no={n.no} />
            </details>
          ))
        )}
      </Win>
    </div>
  );
}
