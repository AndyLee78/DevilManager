import type { AnnualTaskId, SeasonTaskId } from "@content/schema";
import { t } from "@content/text";
import { annualPicks, inspectorActive, inspectorCut } from "@game/council";
import type { GameState } from "@game/types";
import { Bar, Win } from "@ui/theme/Win";
import { campaignContent, useCampaignStore } from "./campaignStore";
import { signed } from "./format";

/**
 * 마계 평의회(5단계 T59). 기획서 5.3절, 데이터 명세 11.9절.
 * 계절 과제, 연간 과제 고르기(봄), 신임과 감찰관, 특전, 지난 계절 판정.
 */

/** 과제 문장의 인자. 수치는 데이터에서 읽는다. */
function taskParams(): Record<string, string | number> {
  const g = campaignContent().campaign.council.goals;
  return {
    scout3: g.scout3,
    cohesion: g.cohesion60,
    calm: g.calmVassal,
    two: g.scoutTwo,
    vet: g.veteranCohesion,
    vets: g.veterans,
    threat: g.lowThreat,
    treasury: g.treasury,
    sea: t(`culture.${g.seaCulture}`),
  };
}

function seasonTaskText(id: SeasonTaskId): string {
  return t(`council.season.${id}`, taskParams());
}

function annualTaskText(id: AnnualTaskId): string {
  return t(`council.annual.${id}`, taskParams());
}

function Trust({ game }: { game: GameState }) {
  const content = campaignContent();
  const tr = content.campaign.council.trust;
  const trust = game.council.trust;
  const inspector = inspectorActive(game, content);
  return (
    <Win
      title={t("ui.council.trust")}
      sub={`${Math.round(trust)} / ${tr.max}`}
      className="council-trust"
    >
      <Bar ratio={trust / tr.max} />
      <div className="small">
        {inspector ? (
          <span className="red">
            {t("ui.council.inspector", {
              pct: Math.round(content.campaign.council.inspectorCut * 100),
              n: signed(inspectorCut(game, content)),
            })}
          </span>
        ) : (
          <span className="dim">{t("ui.council.noInspector", { n: tr.inspectorBelow })}</span>
        )}
      </div>
      <div className="tiny dim">{t("ui.council.extraPick", { n: tr.extraPickAt })}</div>
    </Win>
  );
}

function SeasonTask({ game }: { game: GameState }) {
  const s = campaignContent().campaign.council.season;
  const task = game.council.season;
  return (
    <Win title={t("ui.council.season")} className="council-season">
      {task === null ? (
        <div className="small dim">{t("ui.council.noSeason")}</div>
      ) : (
        <div className="council-task">{seasonTaskText(task.id)}</div>
      )}
      <div className="tiny dim">
        {t("ui.council.seasonReward", { xp: s.xp, tribute: s.tribute, trust: s.trust })}
      </div>
    </Win>
  );
}

function AnnualTasks({ game }: { game: GameState }) {
  const content = campaignContent();
  const a = content.campaign.council.annual;
  const choose = useCampaignStore((s) => s.chooseAnnual);
  const co = game.council;
  const spring = game.clock.season === 0;
  const picks = annualPicks(game, content);
  const chosen = new Set(co.annual.map((x) => x.id));
  const full = co.annual.length >= picks;
  return (
    <Win
      title={t("ui.council.annual")}
      sub={t("ui.council.picks", { n: co.annual.length, max: picks })}
      className="council-annual"
    >
      {co.offer.length === 0 && co.annual.length === 0 && (
        <div className="small dim">{t("ui.council.noOffer")}</div>
      )}
      {co.offer.map((id) => (
        <div key={id} className="council-offer small">
          <span className={chosen.has(id) ? "gold" : undefined}>{annualTaskText(id)}</span>{" "}
          {chosen.has(id) ? (
            <span className="pill ok">
              {co.annual.find((x) => x.id === id)?.failed === true
                ? t("ui.council.failed")
                : t("ui.council.chosen")}
            </span>
          ) : (
            <button
              type="button"
              disabled={!spring || full}
              onClick={() => {
                choose(id);
              }}
            >
              {t("ui.council.choose")}
            </button>
          )}
        </div>
      ))}
      <div className="tiny dim">
        {t(spring ? "ui.council.springNote" : "ui.council.notSpring")}{" "}
        {t("ui.council.annualReward", { xp: a.xp, trust: a.trust, fail: signed(a.failTrust) })}
      </div>
    </Win>
  );
}

function Perks({ game }: { game: GameState }) {
  const content = campaignContent();
  const c = content.campaign.council;
  const blocked = inspectorActive(game, content);
  return (
    <Win title={t("ui.council.perks")} className="council-perks">
      {game.council.perks.length === 0 && (
        <div className="small dim">{t("ui.council.noPerks")}</div>
      )}
      {game.council.perks.map((p, i) => (
        <div key={i} className="small">
          <b>{t(`council.perk.${p}`)}</b>{" "}
          <span className="tiny dim">
            {t(`council.perkNote.${p}`, {
              pct: Math.round(c.blueprintDiscount * 100),
              n: c.rareListingOverCap,
            })}
          </span>
        </div>
      ))}
      {blocked && game.council.perks.length > 0 && (
        <div className="small red">{t("ui.council.perksBlocked")}</div>
      )}
    </Win>
  );
}

function LastResults({ game }: { game: GameState }) {
  const last = game.council.last;
  if (last.length === 0) return null;
  return (
    <Win title={t("ui.council.last")} className="council-last">
      {last.map((r, i) => (
        <div key={i} className="small">
          <span className={r.done ? "pill ok" : "pill rumor"}>
            {t(r.done ? "ui.council.done" : "ui.council.notDone")}
          </span>{" "}
          {r.kind === "season"
            ? seasonTaskText(r.id as SeasonTaskId)
            : annualTaskText(r.id as AnnualTaskId)}
        </div>
      ))}
    </Win>
  );
}

export function CouncilScreen({ game }: { game: GameState }) {
  return (
    <div className="council">
      <Trust game={game} />
      <SeasonTask game={game} />
      <AnnualTasks game={game} />
      <Perks game={game} />
      <LastResults game={game} />
    </div>
  );
}
