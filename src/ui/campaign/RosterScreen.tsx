import { t } from "@content/text";
import type { StatId } from "@engine/battle/types";
import { activeGenerals } from "@game/generals";
import { generalSlots } from "@game/levels";
import type { GameState, GeneralState } from "@game/types";
import { Portrait } from "@ui/theme/Portrait";
import { Win } from "@ui/theme/Win";
import { campaignContent } from "./campaignStore";

/**
 * 장군 명부(3단계 T34): 나이, 8능력, 통솔, 적응 남은 주, 출신(가신/투항/각성), 은퇴 목록.
 * 값은 GameState를 그대로 보인다. 다시 계산하지 않는다.
 */

const STATS: readonly StatId[] = ["hp", "def", "thr", "atk", "crit", "mind", "spd", "sup"];

function Origin({ g }: { g: GeneralState }) {
  return (
    <span className={`origin origin-${g.origin}`}>
      {t(`origin.${g.origin}`)}
      {g.loyalty !== undefined && (
        <span className="tiny dim"> · {t("ui.roster.loyalty", { n: g.loyalty })}</span>
      )}
    </span>
  );
}

export function RosterScreen({ game }: { game: GameState }) {
  const content = campaignContent();
  const active = activeGenerals(game.player.generals);
  const retired = game.player.generals.filter((g) => g.retired);
  const unitOf = new Map(
    game.player.units.filter((u) => u.generalId !== undefined).map((u) => [u.generalId!, u.name]),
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
                  <td className="gold">{g.name}</td>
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
                  <td>
                    <Origin g={g} />
                  </td>
                  <td>{unitOf.get(g.id) ?? <span className="faint">—</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Win>
      <Win title={t("ui.roster.retired")} sub={String(retired.length)} className="roster-retired">
        {retired.length === 0 ? (
          <div className="small dim">{t("ui.roster.noRetired")}</div>
        ) : (
          <ul className="small roster-retired-list">
            {retired.map((g) => (
              <li key={g.id}>
                <Portrait id={g.portraitId} size="sm" /> <span>{g.name}</span>{" "}
                <span className="dim">
                  {t("ui.roster.col.age")} {g.age} · <Origin g={g} />
                </span>
              </li>
            ))}
          </ul>
        )}
      </Win>
    </div>
  );
}
