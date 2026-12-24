import { t } from "@content/text";
import { seasonForecast } from "@game/forecast";
import { frontLimit, xpProgress } from "@game/levels";
import { vanguardError, vanguardPending } from "@game/vanguard";
import { vassalTaxRate } from "@game/vassal";
import { lineageDef } from "@game/lineage";
import { territoryIncome } from "@game/territory";
import { openExpeditions } from "@game/expeditionRoster";
import type { Expedition, GameState } from "@game/types";
import { Bar, MenuItem, Win } from "@ui/theme/Win";
import { PortraitZoom } from "./PortraitZoom";
import { CourtshipBox } from "./FamilyPanels";
import { campaignContent, useCampaignStore } from "./campaignStore";
import { clockText, money, placeName, signed } from "./format";
import { GuideToggles } from "./Guide";
import { StaffAdvicePanel } from "./StaffAdvicePanel";
import { StaffReport } from "./StaffScreen";

/**
 * 본부(2단계 T21): 소식, 수지, 큰 결정, 기다리는 일, 계절 끝내기.
 * 3단계 T34: 군주(레벨·경험 막대, 등급, 위협도 숫자), 영지 목록과 수입, 공사 상태.
 */

/** 위협도는 숫자만 보인다. 3단계에서는 반응이 없다(작업 지시서 T34). */
function Lord({ game }: { game: GameState }) {
  const setScreen = useCampaignStore((s) => s.setScreen);
  const select = useCampaignStore((s) => s.select);
  const content = campaignContent();
  const xp = xpProgress(game, content);
  const income = new Map(territoryIncome(game, content));
  const territories = Object.values(game.territories).sort((a, b) =>
    a.kingdomId.localeCompare(b.kingdomId),
  );
  const build = game.construction;
  return (
    <Win title={t("ui.hq.lord")} sub={t(`rank.${game.lord.rank}`)} className="hq-lord">
      <div className="hq-lord-grid">
        <div className="hq-lord-who">
          <PortraitZoom
            id={game.lord.portraitId}
            label={t("ui.hq.lord")}
            caption={
              <>
                <b className="gold">{t(`rank.${game.lord.rank}`)}</b>{" "}
                <span className="small dim">{t(`lineage.${game.lord.lineage}`)}</span>
              </>
            }
          />
          <div className="hq-lord-stats small">
            <div>
              <span className="gold hq-rank">{t(`rank.${game.lord.rank}`)}</span>{" "}
              {t("ui.hq.lordLevel", { n: game.lord.level })}
            </div>
            <Bar ratio={xp.into / xp.need} color="var(--gold)" />
            <div className="tiny dim">
              {t("ui.hq.xp", { into: Math.round(xp.into), need: xp.need })}
              {xp.into >= xp.need && <span className="gold"> · {t("ui.hq.xpReady")}</span>}
            </div>
            <div>
              {t("ui.hq.threat")} <span className="red hq-threat">{game.lord.threat}</span>
            </div>
            <div className="tiny dim">
              {t("ui.hq.lineage", {
                lineage: t(`lineage.${game.lord.lineage}`),
                trait: t(`trait.${lineageDef(game.lord.lineage, content).trait}`),
              })}
            </div>
          </div>
        </div>
        <div className="small">
          <div className="dim">{t("ui.hq.territories")}</div>
          {territories.length === 0 && <div className="tiny dim">{t("ui.hq.noTerritory")}</div>}
          {territories.map((tr) => (
            <button
              key={tr.kingdomId}
              type="button"
              className="link-button hq-territory"
              onClick={() => {
                select(tr.kingdomId);
                setScreen("territory");
              }}
            >
              <span className={`swatch territory-${tr.status}`} />
              {placeName(tr.kingdomId)} · {t(`territory.${tr.status}`)} ·{" "}
              <span className="gold">
                {t("ui.hq.territoryIncome", { n: money(income.get(tr.kingdomId) ?? 0) })}
              </span>
              {tr.status === "vassal" && (
                <span
                  className={
                    (tr.unrest ?? 0) >= content.campaign.unrest.rebelThreshold ? "red" : "dim"
                  }
                >
                  {" "}
                  · {t("ui.map.unrest")} {tr.unrest ?? 0}
                </span>
              )}
              {tr.status === "vassal" && (
                <span
                  className={
                    vassalTaxRate(game, tr.kingdomId, content) > content.campaign.conquest.vassalTax
                      ? "red"
                      : "dim"
                  }
                >
                  {" "}
                  ·{" "}
                  {t("ui.hq.tax", {
                    n: Math.round(vassalTaxRate(game, tr.kingdomId, content) * 100),
                  })}
                </span>
              )}
              {tr.remnantDungeonId !== undefined && (
                <span className="red"> · {t("ui.hq.territoryRemnant")}</span>
              )}
            </button>
          ))}
        </div>
        <div className="small">
          <div className="dim">{t("ui.hq.construction")}</div>
          {build === null ? (
            <div className="tiny dim">{t("ui.hq.noConstruction")}</div>
          ) : (
            <div>
              {t("ui.hq.constructionLine", {
                facility: t(`facility.${build.kind}`),
                when: clockText(build.doneAt),
              })}
            </div>
          )}
        </div>
      </div>
      <GuideToggles game={game} />
    </Win>
  );
}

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
            k === "kingdom" || k === "dungeon" || k === "other" || k === "loser"
              ? placeName(String(v))
              : k === "tactic"
                ? t(`tactic.${v}`)
                : k === "row"
                  ? t(`row.${v}`)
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
      <div className="hq-ledger-total">
        {t("ui.hq.total")} <b className="gold">{signed(f.total)}</b>
      </div>
      <div className="small dim hq-ledger-foot">
        {t("ui.hq.endBalance")} <span className="gold">{money(f.endBalance)}</span> ·{" "}
        {t("ui.hq.expeditionNote")}
      </div>
      <details className="small">
        <summary>{t("ui.hq.ledgerLines")}</summary>
        <table className="table">
          <tbody>
            {f.lines.map((l) => (
              <tr key={`${l.kind}-${l.booked}`}>
                <td>{t(`ledger.${l.kind}`)}</td>
                <td className="num">{signed(l.amount)}</td>
                <td className="tiny dim">
                  {l.count !== undefined && l.count > 0 && !l.booked
                    ? `${t("ui.hq.count", { n: l.count })} `
                    : ""}
                  {l.booked ? t("ui.hq.booked") : t("ui.hq.atSeasonEnd")}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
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
      important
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
      <div className="menu">
        <MenuItem
          onClick={() => {
            setScreen("barracks");
          }}
        >
          {t("ui.hq.build")} <span className="tiny dim">· {t("ui.hq.buildAt")}</span>
        </MenuItem>
      </div>
    </Win>
  );
}

function ExpeditionBoxes({ game }: { game: GameState }) {
  const open = openExpeditions(game).length;
  return (
    <>
      {open > 0 && (
        <div className="tiny dim">
          {t("ui.hq.fronts", { n: open, max: frontLimit(game, campaignContent()) })}
        </div>
      )}
      {game.expeditions.map((exp) => (
        <ExpeditionBox key={exp.targetId} exp={exp} />
      ))}
    </>
  );
}

function ExpeditionBox({ exp }: { exp: Expedition }) {
  const setScreen = useCampaignStore((s) => s.setScreen);
  const name = placeName(exp.targetId);
  const text =
    exp.phase === "done"
      ? `${name} · ${
          exp.result === undefined
            ? t("ui.exp.retreated")
            : exp.result.won
              ? t("ui.exp.won")
              : t("ui.exp.lost")
        }`
      : t("ui.exp.status", {
          target: name,
          phase: t(`phase.${exp.phase}`),
          n: exp.weeksLeftInPhase,
        });
  return (
    <div className="small exp-box">
      <span className="pill">{t("ui.pill.expedition")}</span> {text}
      <div className="exp-actions">
        <button
          type="button"
          onClick={() => {
            setScreen("expedition");
          }}
        >
          {t("ui.camp.nav.expedition")}
        </button>
      </div>
    </div>
  );
}

/** 반란 주둔 전투(3단계 T33). 다 치르기 전에는 다른 일을 하지 않는다. */
function RebellionBox({ game }: { game: GameState }) {
  const setScreen = useCampaignStore((s) => s.setScreen);
  const r = game.rebellions[0];
  if (r === undefined) return null;
  return (
    <div className="rebellion-box">
      <span className="pill red">{t("ui.pill.rebellion")}</span>{" "}
      <span className="red">
        {t("ui.hq.rebellion", {
          kingdom: placeName(r.kingdomId),
          n: game.territories[r.kingdomId]?.garrison.length ?? 0,
        })}
      </span>
      <button
        type="button"
        autoFocus
        onClick={() => {
          setScreen("deploy");
        }}
      >
        {t("ui.hq.rebellionFight")}
      </button>
    </div>
  );
}

/** 이웃 왕국의 선발대(T75). 싸우지 않고 계절을 넘겨도 된다. */
function VanguardBox({ game }: { game: GameState }) {
  const setScreen = useCampaignStore((s) => s.setScreen);
  if (!vanguardPending(game)) return null;
  const error = vanguardError(game);
  return (
    <div className="vanguard-box">
      <span className="pill gold">{t("ui.pill.vanguard")}</span>{" "}
      <span>
        {t("ui.hq.vanguard", {
          kingdom: placeName(campaignContent().campaign.vanguard.kingdom),
        })}
      </span>
      <button
        type="button"
        disabled={error !== undefined}
        onClick={() => {
          setScreen("deploy");
        }}
      >
        {t("ui.hq.vanguardFight")}
      </button>
      {error !== undefined && <div className="tiny dim">{t(`error.${error}`)}</div>}
    </div>
  );
}

/** 계절 끝내기. 본부와 거점(6단계 K1)이 같이 쓴다. 열린 원정이나 반란이 있으면 막힌다. */
export function EndSeason({ game }: { game: GameState }) {
  const endSeason = useCampaignStore((s) => s.endSeason);
  const rebellion = game.rebellions.length > 0;
  const open = openExpeditions(game).length > 0 || rebellion;
  return (
    <div className="hq-end">
      {open && (
        <div className="tiny dim">
          {t(rebellion ? "ui.hq.endSeasonRebellion" : "ui.hq.endSeasonBlocked")}
        </div>
      )}
      {!open && vanguardPending(game) && (
        <div className="tiny gold">{t("ui.hq.endSeasonVanguard")}</div>
      )}
      <div className="menu">
        <MenuItem disabled={open} onClick={endSeason}>
          {t("ui.hq.endSeason")}
        </MenuItem>
      </div>
    </div>
  );
}

function Waiting({ game }: { game: GameState }) {
  const rebellion = game.rebellions.length > 0;
  const empty =
    game.pendingScouts.length === 0 &&
    game.expeditions.length === 0 &&
    game.construction === null &&
    game.courtship === null &&
    !vanguardPending(game) &&
    !rebellion;
  return (
    <Win title={t("ui.hq.waiting")} className="hq-waiting">
      <div className="small waiting-list">
        {empty && <div className="dim">{t("ui.hq.nothingWaiting")}</div>}
        <RebellionBox game={game} />
        <VanguardBox game={game} />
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
        {game.construction !== null && (
          <div>
            <span className="pill">{t("ui.pill.build")}</span>{" "}
            {t("ui.hq.waitBuild", { facility: t(`facility.${game.construction.kind}`) })}
          </div>
        )}
        <ExpeditionBoxes game={game} />
        <CourtshipBox game={game} />
      </div>
      <EndSeason game={game} />
    </Win>
  );
}

export function HqScreen({ game }: { game: GameState }) {
  return (
    <div className="hq">
      <Lord game={game} />
      <News game={game} />
      <StaffReport game={game} />
      <StaffAdvicePanel game={game} />
      <Ledger game={game} />
      <Decisions game={game} />
      <Waiting game={game} />
    </div>
  );
}
