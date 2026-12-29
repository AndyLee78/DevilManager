import { BloodMark } from "./BloodMark";
import { nameText, t } from "@content/text";
import type { StatId } from "@engine/battle/types";
import { activeGenerals, canLead, isSlacking } from "@game/generals";
import { generalGrowth } from "@game/growth";
import { generalSlots } from "@game/levels";
import type { GameState, GeneralState } from "@game/types";
import { Portrait } from "@ui/theme/Portrait";
import { Win } from "@ui/theme/Win";
import { campaignContent } from "./campaignStore";
import { placeName } from "./format";
import { GrowthHistory } from "./GrowthHistory";
import { CommandRecord, SuccessionPanel } from "./SuccessionPanel";

/**
 * 장군 명부(3단계 T34): 나이, 8능력, 통솔, 적응 남은 주, 출신(가신/투항/각성/가문), 은퇴 목록.
 * 가문 자식은 어머니를 함께 보인다(4단계 T46).
 * 값은 GameState를 그대로 보인다. 다시 계산하지 않는다.
 */

const STATS: readonly StatId[] = ["hp", "def", "thr", "atk", "crit", "mind", "spd", "sup"];

/** 가문 자식의 어머니: 장군 id는 아이 id(`{어머니 id}-c{n}`)를 그대로 쓴다. */
function motherName(g: GeneralState, game: GameState): string | undefined {
  if (g.origin !== "family") return undefined;
  const motherId = g.id.replace(/-c\d+$/, "");
  return game.family.find((m) => m.id === motherId)?.profile.name;
}

function Origin({ g, game }: { g: GeneralState; game: GameState }) {
  const mother = motherName(g, game);
  const content = campaignContent();
  return (
    <span className={`origin origin-${g.origin}`}>
      {t(`origin.${g.origin}`)}
      {mother !== undefined && (
        <span className="tiny dim"> · {t("ui.roster.parents", { mother })}</span>
      )}
      {g.loyalty !== undefined && (
        <span className="tiny dim"> · {t("ui.roster.loyalty", { n: g.loyalty })}</span>
      )}
      {!g.retired && isSlacking(g, content) && (
        <span className="tiny red"> · {t("ui.roster.slacking")}</span>
      )}
      {(g.homeland !== undefined || g.traits !== undefined) && (
        <div className="tiny dim">
          {[
            ...(g.homeland === undefined
              ? []
              : [t("ui.roster.homeland", { kingdom: placeName(g.homeland) })]),
            ...(g.traits === undefined ? [] : [g.traits.map((x) => t(`trait.${x}`)).join("·")]),
          ].join(" · ")}
        </div>
      )}
      {g.bloodTrait !== undefined && (
        <div className="tiny">
          <BloodMark trait={g.bloodTrait} effect />
        </div>
      )}
      {!g.retired && !canLead(g, content) && (
        <div className="tiny gold">
          {t("ui.roster.hostage", { n: content.campaign.prince.hostageLeadAbove })}
        </div>
      )}
    </span>
  );
}

/** 가문 출신이 자란 기록(T68). 기록이 없는 장군에게는 아무것도 보이지 않는다. */
function Raised({ g }: { g: GeneralState }) {
  const growth = generalGrowth(g, campaignContent());
  if (growth === undefined) return null;
  return (
    <details>
      <summary className="tiny">{t("ui.growth.title")}</summary>
      <GrowthHistory growth={growth} />
    </details>
  );
}

export function RosterScreen({ game }: { game: GameState }) {
  const content = campaignContent();
  const active = activeGenerals(game.player.generals);
  const retired = game.player.generals.filter((g) => g.retired);
  const unitOf = new Map(
    game.player.units
      .filter((u) => u.generalId !== undefined)
      .map((u) => [u.generalId!, nameText(u.name)]),
  );
  return (
    <div className="roster">
      <Win
        title={t("ui.roster.title")}
        sub={t("ui.roster.sub", { n: active.length, slots: generalSlots(game, content) })}
      >
        {active.length === 0 ? (
          <div className="small dim">{t("ui.roster.none")}</div>
        ) : (
          <table className="table roster-table">
            <thead>
              <tr>
                <th />
                <th>{t("ui.roster.col.name")}</th>
                <th className="num">{t("ui.roster.col.age")}</th>
                {STATS.map((s) => (
                  <th key={s} className="num">
                    {t(`stat.${s}`)}
                  </th>
                ))}
                <th className="num">{t("ui.roster.col.lead")}</th>
                <th className="num">{t("ui.roster.col.adapt")}</th>
                <th>{t("ui.roster.col.origin")}</th>
                <th>{t("ui.roster.col.unit")}</th>
              </tr>
            </thead>
            <tbody>
              {active.map((g) => (
                <tr key={g.id}>
                  <td>
                    <Portrait id={g.portraitId} size="sm" />
                  </td>
                  <td className="gold">{nameText(g.name)}</td>
                  <td className="num">{g.age}</td>
                  {STATS.map((s) => (
                    <td key={s} className="num">
                      {Math.round(g.stats[s])}
                    </td>
                  ))}
                  <td className="num">{Math.round(g.lead)}</td>
                  <td className={`num${g.adaptWeeksLeft > 0 ? " gold" : " faint"}`}>
                    {g.adaptWeeksLeft > 0
                      ? t("ui.roster.adaptWeeks", { n: g.adaptWeeksLeft })
                      : "—"}
                  </td>
                  <td className="origin-cell">
                    <Origin g={g} game={game} />
                    <Raised g={g} />
                    <CommandRecord g={g} game={game} />
                  </td>
                  <td>{unitOf.get(g.id) ?? <span className="faint">—</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Win>
      <SuccessionPanel game={game} />
      <Win title={t("ui.roster.retired")} sub={String(retired.length)} className="roster-retired">
        {retired.length === 0 ? (
          <div className="small dim">{t("ui.roster.noRetired")}</div>
        ) : (
          <ul className="small roster-retired-list">
            {retired.map((g) => (
              <li key={g.id}>
                <Portrait id={g.portraitId} size="sm" /> <span>{nameText(g.name)}</span>{" "}
                <span className="dim">
                  {t("ui.roster.col.age")} {g.age} · <Origin g={g} game={game} />
                </span>
                <Raised g={g} />
                <CommandRecord g={g} game={game} />
              </li>
            ))}
          </ul>
        )}
      </Win>
    </div>
  );
}
