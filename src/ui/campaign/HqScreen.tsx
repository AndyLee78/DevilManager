import { t } from "@content/text";
import { seasonForecast } from "@game/forecast";
import type { GameState } from "@game/types";
import { MenuItem, Win } from "@ui/theme/Win";
import { campaignContent, useCampaignStore } from "./campaignStore";
import { money, placeName, signed } from "./format";

/** 본부(2단계 T21): 소식, 수지, 큰 결정, 기다리는 일, 계절 끝내기. */

function News({ game }: { game: GameState }) {
  const now = game.clock;
  const items = game.news.filter((n) => n.when.year === now.year && n.when.season === now.season);
  return (
    <Win
      title={t("ui.hq.news")}
      sub={t("ui.hq.newsCount", { n: items.length })}
      className="hq-news"
    >
      {items.length === 0 && <div className="small dim">{t("ui.hq.noNews")}</div>}
      {items.map((n) => {
        const params: Record<string, string> = {};
        for (const [k, v] of Object.entries(n.params)) {
          params[k] =
            k === "kingdom" || k === "dungeon"
              ? placeName(String(v))
              : k === "tactic"
                ? t(`tactic.${v}`)
                : String(v);
        }
        return (
          <div key={n.id} className="news-item">
            <span className="pill">{t(`news.kind.${n.kind}`)}</span>{" "}
            <span className={n.confirmed ? "pill ok" : "pill rumor"}>
              {n.confirmed ? t("news.confirmed") : t("news.rumor")}
            </span>{" "}
            <span>{t(n.textKey, params)}</span>
          </div>
        );
      })}
    </Win>
  );
}

function Ledger({ game }: { game: GameState }) {
  const f = seasonForecast(game, campaignContent());
  return (
    <Win title={t("ui.hq.ledger")} sub={t("ui.hq.ledgerSub")} className="hq-ledger">
      <table className="table">
        <tbody>
          {f.lines.map((l) => (
            <tr key={`${l.kind}-${l.booked}`}>
              <td>{t(`ledger.${l.kind}`)}</td>
              <td className="num">{signed(l.amount)}</td>
              <td className="tiny dim">
                {l.count !== undefined && l.count > 0 && !l.booked
                  ? t("ui.hq.count", { n: l.count })
                  : ""}{" "}
                {l.booked ? t("ui.hq.booked") : t("ui.hq.atSeasonEnd")}
              </td>
            </tr>
          ))}
          <tr>
            <td>{t("ui.hq.total")}</td>
            <td className="num gold">{signed(f.total)}</td>
            <td />
          </tr>
        </tbody>
      </table>
      <div className="small dim hq-ledger-foot">
        {t("ui.hq.endBalance")} <span className="gold">{money(f.endBalance)}</span> ·{" "}
        {t("ui.hq.expeditionNote")}
      </div>
    </Win>
  );
}

function Decisions({ game }: { game: GameState }) {
  const setScreen = useCampaignStore((s) => s.setScreen);
  const pass = useCampaignStore((s) => s.pass);
  const none = game.decisionsLeft <= 0;
  return (
    <Win
      title={t("ui.hq.decisions")}
      sub={t("ui.hq.decisionsSub", { n: campaignContent().campaign.season.decisions })}
      className="hq-decisions"
    >
      <div className="menu">
        <MenuItem
          disabled={none}
          onClick={() => {
            setScreen("map");
          }}
        >
          {t("ui.hq.scout")} <span className="tiny dim">· {t("ui.hq.scoutHint")}</span>
        </MenuItem>
        <MenuItem
          disabled={none}
          onClick={() => {
            setScreen("map");
          }}
        >
          {t("ui.hq.expedition")} <span className="tiny dim">· {t("ui.hq.expeditionHint")}</span>
        </MenuItem>
        <MenuItem disabled={none} onClick={pass}>
          {t("ui.hq.pass")} <span className="tiny dim">· {t("ui.hq.passHint")}</span>
        </MenuItem>
      </div>
    </Win>
  );
}

function ExpeditionBox({ game }: { game: GameState }) {
  const advance = useCampaignStore((s) => s.advance);
  const exp = game.expedition;
  if (exp === null) return null;
  const name = placeName(exp.targetId);
  if (exp.phase === "done") {
    const res =
      exp.result === undefined
        ? t("ui.exp.retreated")
        : exp.result.won
          ? t("ui.exp.won")
          : t("ui.exp.lost");
    return (
      <div className="small exp-box">
        <span className="pill">{t("ui.pill.expedition")}</span> {name} · {res}
      </div>
    );
  }
  const arrived = exp.phase === "battle";
  return (
    <div className="small exp-box">
      <span className="pill">{t("ui.pill.expedition")}</span>{" "}
      {t("ui.exp.status", {
        target: name,
        phase: t(`phase.${exp.phase}`),
        n: exp.weeksLeftInPhase,
      })}
      <div className="exp-actions">
        {!arrived && (
          <button
            type="button"
            onClick={() => {
              advance("continue");
            }}
          >
            {t("ui.exp.continue")}
          </button>
        )}
        {arrived && exp.targetKind === "kingdom" && (
          <button
            type="button"
            onClick={() => {
              advance("confirmScout");
            }}
          >
            {t("ui.exp.confirm")}
          </button>
        )}
        {arrived && (
          <button type="button" disabled>
            {t("ui.exp.fight")}
          </button>
        )}
        <button
          type="button"
          onClick={() => {
            advance("retreat");
          }}
        >
          {t("ui.exp.retreat")}
        </button>
      </div>
      {arrived && <div className="tiny dim">{t("ui.exp.fightLater")}</div>}
    </div>
  );
}

function Waiting({ game }: { game: GameState }) {
  const endSeason = useCampaignStore((s) => s.endSeason);
  const open = game.expedition !== null && game.expedition.phase !== "done";
  const empty = game.pendingScouts.length === 0 && game.expedition === null;
  return (
    <Win title={t("ui.hq.waiting")} className="hq-waiting">
      <div className="small waiting-list">
        {empty && <div className="dim">{t("ui.hq.nothingWaiting")}</div>}
        {game.pendingScouts.map((p) => (
          <div key={p.kingdomId}>
            <span className="pill">{t("ui.pill.scout")}</span>{" "}
            {t("ui.hq.waitScout", {
              target: placeName(p.kingdomId),
              mode: t(`scout.mode.${p.kind}`),
              week: p.arriveWeek + 1,
            })}
          </div>
        ))}
        <ExpeditionBox game={game} />
      </div>
      <div className="hq-end">
        {open && <div className="tiny dim">{t("ui.hq.endSeasonBlocked")}</div>}
        <div className="menu">
          <MenuItem disabled={open} onClick={endSeason}>
            {t("ui.hq.endSeason")}
          </MenuItem>
        </div>
      </div>
    </Win>
  );
}

export function HqScreen({ game }: { game: GameState }) {
  return (
    <div className="hq">
      <News game={game} />
      <Ledger game={game} />
      <Decisions game={game} />
      <Waiting game={game} />
    </div>
  );
}
