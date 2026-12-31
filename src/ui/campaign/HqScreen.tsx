import { annualTaskText } from "./annualTask";
import { useId, useState } from "react";
import { t } from "@content/text";
import { seasonForecast } from "@game/forecast";
import { frontLimit, xpProgress } from "@game/levels";
import { vanguardError, vanguardPending } from "@game/vanguard";
import { vassalTaxRate } from "@game/vassal";
import { lineageDef } from "@game/lineage";
import { territoryIncome, taxRates, territoryKind } from "@game/territory";
import { threatOutlook } from "@game/threat";
import { openExpeditions } from "@game/expeditionRoster";
import type { Expedition, GameState } from "@game/types";
import { HelpButton } from "@ui/theme/Help";
import { Bar, MenuItem, Win } from "@ui/theme/Win";
import { PortraitZoom } from "./PortraitZoom";
import { coalitionWaiting } from "@game/coalitionView";
import { knownRaid } from "@game/heroParty";
import { homeBattleError } from "@game/homeBattle";
import { powersSealedUntil, unlockedPowers } from "@game/powers";
import { CoalitionBox } from "./CoalitionPanels";
import { HeroesBox } from "./HeroesPanels";
import { loyaltyRisks, type LoyaltyRisk } from "@game/princes";
import { AllianceBox } from "./AlliancePanel";
import { CourtshipBox } from "./FamilyPanels";
import { campaignContent, useCampaignStore } from "./campaignStore";
import { clockText, money, placeName, seasonText, signed } from "./format";
import { GuideToggles } from "./Guide";
import { StaffAdvicePanel } from "./StaffAdvicePanel";
import { StaffReport } from "./StaffScreen";
import { Part, Parts } from "./Parts";
import { SpendConfirm } from "./SpendConfirm";
import { Word } from "./Words";

/**
 * 본부(2단계 T21): 소식, 수지, 큰 결정, 기다리는 일. 「계절 끝내기」는 위 띠에 있다(T99).
 * 3단계 T34: 군주(레벨·경험 막대, 등급, 위협도 숫자), 영지 목록과 수입, 공사 상태.
 */

/** 위협도와 그 내역(T112). 대륙의 반응은 게임에 있는 것만 적는다. */
function Threat({ game }: { game: GameState }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const content = campaignContent();
  const o = threatOutlook(game, content);
  const { wary, coalition, hero } = content.campaign.threat;
  const { at, detect } = wary;
  const p = Math.round(detect * 100);
  return (
    <div>
      <div className="hq-threat-row">
        {t("ui.hq.threat")} <span className="red hq-threat">{o.now}</span>{" "}
        <span className="tiny dim">→ {t("ui.hq.threatNext", { n: o.next })}</span>{" "}
        <HelpButton
          open={open}
          controls={id}
          label={t("ui.hq.threatWhy")}
          onToggle={() => {
            setOpen(!open);
          }}
        />
      </div>
      <div className={`tiny ${o.wary ? "red" : "dim"}`}>
        {o.wary ? t("ui.hq.threatWary", { p }) : t("ui.hq.threatWaryAt", { at, p })}
      </div>
      {/* 연합군의 문턱(T115). 이미 결성되었으면 기다리는 일에 있다. 문턱을 넘고도 생길 수 없으면(남은 나라가 하나) 적지 않는다. */}
      {game.coalition === undefined &&
        game.ending === undefined &&
        (o.coalition > 0 || o.next < coalition.at) && (
          <div className={`tiny ${o.coalition > 0 ? "red" : "dim"}`}>
            {o.coalition > 0
              ? t("ui.hq.threatCoalition", { p: Math.round(o.coalition * 100) })
              : t("ui.hq.threatCoalitionAt", { at: coalition.at })}
          </div>
        )}
      {/* 용사의 문턱(T118). 소식을 들었으면 기다리는 일에 있다. 모르는 원정은 적지 않는다. */}
      {knownRaid(game) === undefined && (o.heroes > 0 || o.next < hero.at) && (
        <div className={`tiny ${o.heroes > 0 ? "red" : "dim"}`}>
          {o.heroes > 0
            ? t("ui.hq.threatHeroes", { p: Math.round(o.heroes * 100) })
            : t("ui.hq.threatHeroesAt", { at: hero.at })}
        </div>
      )}
      {open && (
        <ul id={id} className="conquest-list tiny dim">
          <li>{t("ui.hq.threatDecay", { n: o.decay })}</li>
          {o.calm > 0 && <li>{t("ui.hq.threatCalm", { n: o.calm })}</li>}
          {o.floor > 0 && <li>{t("ui.hq.threatFloor", { n: o.floor })}</li>}
          <li>{t("ui.hq.threatAsIs")}</li>
        </ul>
      )}
    </div>
  );
}

function Lord({ game }: { game: GameState }) {
  const setScreen = useCampaignStore((s) => s.setScreen);
  const select = useCampaignStore((s) => s.select);
  const content = campaignContent();
  const xp = xpProgress(game, content);
  const sealed = powersSealedUntil(game);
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
              <span className="gold hq-rank">
                <Word id={game.lord.rank}>{t(`rank.${game.lord.rank}`)}</Word>
              </span>{" "}
              {t("ui.hq.lordLevel", { n: game.lord.level })}
            </div>
            <Bar ratio={xp.into / xp.need} color="var(--gold)" />
            <div className="tiny dim">
              {t("ui.hq.xp", { into: Math.round(xp.into), need: xp.need })}
              {xp.into >= xp.need && <span className="gold"> · {t("ui.hq.xpReady")}</span>}
            </div>
            <Threat game={game} />
            {sealed !== undefined && unlockedPowers(game, content).length > 0 && (
              <div className="tiny red">{t("ui.power.sealed", { when: seasonText(sealed) })}</div>
            )}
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
              {placeName(tr.kingdomId)} · {t(`territory.${territoryKind(tr)}`)} ·{" "}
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
                    vassalTaxRate(game, tr.kingdomId, content) > taxRates(tr, content).base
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
              {coalitionWaiting(game) !== undefined && game.coalition?.target === tr.kingdomId && (
                <span className="red"> · {t("ui.map.coalitionTarget")}</span>
              )}
            </button>
          ))}
          {Object.entries(game.occupied ?? {}).map(([land, holder]) => (
            <div key={land} className="dim">
              {placeName(land)} · {t("ui.map.holder", { kingdom: placeName(holder) })}
            </div>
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
  const fresh = game.news.filter((n) => n.when.year === now.year && n.when.season === now.season);
  // 우리 일과 확인된 사실이 먼저다. 떠도는 소문에 묻히지 않게(T157).
  const items = [...fresh.filter((n) => n.confirmed), ...fresh.filter((n) => !n.confirmed)];
  // 겨울에 판정한 연간 과제는 봄의 소식이다.
  const annual = now.season === 0 ? game.council.last : [];
  return (
    <Win
      title={t("ui.hq.news")}
      sub={t("ui.hq.newsCount", { n: items.length + annual.length })}
      className="hq-news"
    >
      {annual.map((r) => (
        <div key={r.id} className="news-item">
          <span className="pill">{t("ui.council.last")}</span>{" "}
          <span className={r.done ? "pill ok" : "pill rumor"}>
            {t(r.done ? "ui.council.done" : "ui.council.notDone")}
          </span>{" "}
          <span>{annualTaskText(r.id)}</span>
        </div>
      ))}
      {items.length + annual.length === 0 && <div className="small dim">{t("ui.hq.noNews")}</div>}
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
                  : k === "troop"
                    ? t(`troop.${v}`)
                    : k === "trait"
                      ? t(`trait.${v}`)
                      : k === "gear"
                        ? t(`gear.step.${v}`)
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
                  {l.booked
                    ? t(l.amount > 0 ? "ui.hq.received" : "ui.hq.booked")
                    : t("ui.hq.atSeasonEnd")}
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
  const [resting, setResting] = useState(false);
  return (
    <Win
      title={t("ui.hq.decisions")}
      sub={t("ui.hq.decisionsSub", { n: campaignContent().campaign.season.decisions })}
      important
      className="hq-decisions"
    >
      <div className="menu boxed">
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
        <MenuItem
          disabled={none}
          onClick={() => {
            setResting(true);
          }}
        >
          {t("ui.hq.pass")} <span className="tiny dim">· {t("ui.hq.passHint")}</span>
        </MenuItem>
      </div>
      {resting && !none && (
        <SpendConfirm
          summary={t("ui.hq.passAsk", { n: game.decisionsLeft })}
          note={t("ui.hq.passNote")}
          yes={t("ui.hq.passYes")}
          onYes={() => {
            pass();
            setResting(false);
          }}
          onNo={() => {
            setResting(false);
          }}
        />
      )}
      <div className="menu boxed">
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

/** 충성이 위험한 장군(T144): 떠날 참, 태업 중, 곧 태업. */
function LoyaltyBoxes({ risks }: { risks: LoyaltyRisk[] }) {
  const setScreen = useCampaignStore((s) => s.setScreen);
  const { win, leadDrill } = campaignContent().campaign.market.loyalty;
  if (risks.length === 0) return null;
  return (
    <div className="loyalty-box">
      {risks.map(({ general: g, kind }) => (
        <div key={g.id}>
          <span className="pill red">{t("ui.pill.loyalty")}</span>{" "}
          <span className={kind === "soon" ? "gold" : "red"}>
            {t(`ui.hq.loyalty.${kind}`, {
              name: g.name,
              n: g.loyalty ?? 0,
              kingdom: g.homeland === undefined ? "" : placeName(g.homeland),
            })}
          </span>
        </div>
      ))}
      <div className="tiny dim">{t("ui.hq.loyalty.how", { win, drill: leadDrill })}</div>
      <button
        type="button"
        onClick={() => {
          setScreen("roster");
        }}
      >
        {t("ui.camp.nav.roster")}
      </button>
    </div>
  );
}

function Waiting({ game }: { game: GameState }) {
  const risks = loyaltyRisks(game, campaignContent());
  const rebellion = game.rebellions.length > 0;
  const empty =
    game.pendingScouts.length === 0 &&
    game.expeditions.length === 0 &&
    game.construction === null &&
    game.player.workshop?.forging === undefined &&
    game.courtship === null &&
    game.alliance === undefined &&
    game.captives === undefined &&
    risks.length === 0 &&
    !vanguardPending(game) &&
    coalitionWaiting(game) === undefined &&
    knownRaid(game) === undefined &&
    !rebellion;
  return (
    <Win title={t("ui.hq.waiting")} className="hq-waiting">
      <div className="small waiting-list">
        {empty && <div className="dim">{t("ui.hq.nothingWaiting")}</div>}
        <RebellionBox game={game} />
        <CoalitionBox game={game} />
        <HeroesBox game={game} />
        <VanguardBox game={game} />
        <LoyaltyBoxes risks={risks} />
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
        {game.player.workshop?.forging !== undefined && (
          <div>
            <span className="pill">{t("facility.workshop")}</span>{" "}
            {t("ui.hq.waitForge", { troop: t(`troop.${game.player.workshop.forging.troop}`) })}
          </div>
        )}
        <ExpeditionBoxes game={game} />
        <CourtshipBox game={game} />
        <AllianceBox game={game} />
      </div>
    </Win>
  );
}

export function HqScreen({ game }: { game: GameState }) {
  const part = useCampaignStore((s) => s.hqPart);
  const setPart = useCampaignStore((s) => s.setHqPart);
  // 먼저 치를 방어전(T115)이나 선발대(T151)가 있으면 휴대폰에서도 그 단추가 바로 보인다.
  const waiting = homeBattleError(game) !== undefined || vanguardPending(game);
  return (
    <Parts
      className="hq"
      value={part ?? (waiting ? "decide" : "news")}
      onChange={setPart}
      tabs={[
        { id: "news", label: t("ui.part.news") },
        { id: "decide", label: t("ui.part.decide") },
        { id: "lord", label: t("ui.part.lord") },
      ]}
    >
      <Part id="lord">
        <Lord game={game} />
      </Part>
      <Part id="news">
        <News game={game} />
        <StaffReport game={game} />
        <StaffAdvicePanel game={game} />
      </Part>
      <Part id="lord">
        <Ledger game={game} />
      </Part>
      <Part id="decide">
        {/* 휴대폰에서는 기다리는 전투의 단추가 결정 목록 아래로 밀리지 않게 먼저 둔다. */}
        {waiting && <Waiting game={game} />}
        <Decisions game={game} />
        {!waiting && <Waiting game={game} />}
      </Part>
    </Parts>
  );
}
