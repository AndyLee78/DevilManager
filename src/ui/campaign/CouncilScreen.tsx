import type { AnnualTaskId } from "@content/schema";
import { t } from "@content/text";
import { ANNUAL_PICKS } from "@game/council";
import type { GameState } from "@game/types";
import { Win } from "@ui/theme/Win";
import { campaignContent, useCampaignStore } from "./campaignStore";

/**
 * 마계 평의회(5단계 T59). 기획서 5.3절, 데이터 명세 11.9절.
 * 연간 과제 고르기(봄), 특전, 지난 겨울의 판정.
 */

/** 과제 문장의 인자. 수치는 데이터에서 읽는다. */
function taskParams(): Record<string, string | number> {
  const g = campaignContent().campaign.council.goals;
  return {
    vet: g.veteranCohesion,
    vets: g.veterans,
    threat: g.lowThreat,
    treasury: g.treasury,
    sea: t(`culture.${g.seaCulture}`),
  };
}

function annualTaskText(id: AnnualTaskId): string {
  return t(`council.annual.${id}`, taskParams());
}

function AnnualTasks({ game }: { game: GameState }) {
  const content = campaignContent();
  const a = content.campaign.council.annual;
  const choose = useCampaignStore((s) => s.chooseAnnual);
  const co = game.council;
  const spring = game.clock.season === 0;
  // 세이브 16까지 신임 80으로 둘을 고른 해는 둘을 그대로 보인다.
  const picks = Math.max(ANNUAL_PICKS, co.annual.length);
  const chosen = new Set(co.annual.map((x) => x.id));
  const full = co.annual.length >= ANNUAL_PICKS;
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
        {t("ui.council.annualReward", { xp: a.xp })}
      </div>
    </Win>
  );
}

function Perks({ game }: { game: GameState }) {
  const content = campaignContent();
  const c = content.campaign.council;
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
          {annualTaskText(r.id)}
        </div>
      ))}
    </Win>
  );
}

export function CouncilScreen({ game }: { game: GameState }) {
  return (
    <div className="council">
      <AnnualTasks game={game} />
      <Perks game={game} />
      <LastResults game={game} />
    </div>
  );
}
