import { BloodMark } from "./BloodMark";
import { useEffect } from "react";
import { nameText, t } from "@content/text";
import type { StatId } from "@engine/battle/types";
import { courtshipBlock, courtshipTerms } from "@game/courtship";
import { generalGrowth } from "@game/growth";
import { hostageMode } from "@game/hostage";
import { startLoyaltyRange } from "@game/princes";
import type { GameState, PrinceDetail, PrincessDetail, PrincessSighting } from "@game/types";
import { HelpTitle } from "@ui/theme/Help";
import { Portrait } from "@ui/theme/Portrait";
import { Win } from "@ui/theme/Win";
import { campaignContent, useCampaignStore } from "./campaignStore";
import { money, placeName } from "./format";
import { GrowthHistory } from "./GrowthHistory";

/**
 * 가문 화면 밖의 가문 조각(4단계 T46): 리포트의 구애 착수, 본부의 구애 진행,
 * 원정·영지의 볼모 선택, 성년 의식. 판정과 수치는 game 함수가 계산한다.
 */

const STATS: readonly StatId[] = ["hp", "def", "thr", "atk", "crit", "mind", "spd", "sup"];

/** 리포트에서 아는 성년 왕족. 등급 4면 이름과 초상까지. */
interface KnownRoyal {
  prince: boolean;
  p: PrincessSighting | PrincessDetail | PrinceDetail;
}

/** 리포트 스냅샷(등급 2 이상)에서 아는 성년 공주와 왕자. */
function knownRoyals(game: GameState, kingdomId: string): KnownRoyal[] {
  const snap = game.intel[kingdomId]?.snapshot;
  if (snap === undefined || snap.level === 0 || snap.level === 1) return [];
  return [
    ...snap.adultPrincesses.map((p) => ({ prince: false, p })),
    ...(snap.adultPrinces ?? []).map((p) => ({ prince: true, p })),
  ];
}

/** 초상(이름이 보이는 등급 4), 이름과 나이. */
function RoyalName({ prince, p }: KnownRoyal) {
  if (!("name" in p)) {
    return <span>{t(prince ? "ui.court.prince" : "ui.court.princess", { n: p.age })}</span>;
  }
  return (
    <>
      <Portrait id={p.portraitId} size="sm" />
      <span>{t("ui.court.princessNamed", { name: p.name, n: p.age })}</span>
    </>
  );
}

/** 공주에게 구애하거나 왕자와 충성 교섭을 시작한다(큰 결정 1회). 자리를 나눠 쓴다(T143). */
function CourtshipList({ game, kingdomId }: { game: GameState; kingdomId: string }) {
  const content = campaignContent();
  const court = useCampaignStore((s) => s.court);
  const known = knownRoyals(game, kingdomId);
  const ongoing = game.courtship;
  const { vassal } = courtshipTerms(game, kingdomId, content);
  const [lo, hi] = startLoyaltyRange(game, kingdomId, vassal, content);
  return (
    <>
      {ongoing !== null && (
        <div className="small gold">
          {t(ongoing.target === "prince" ? "ui.court.ongoingPrince" : "ui.court.ongoing", {
            kingdom: placeName(ongoing.kingdomId),
          })}
        </div>
      )}
      {known.length === 0 ? (
        <div className="small dim">{t("ui.court.unknown")}</div>
      ) : (
        <ul className="small court-list">
          {known.map(({ prince, p }) => {
            const block = courtshipBlock(game, kingdomId, p.royalId, content);
            return (
              <li key={p.royalId} className="court-princess">
                <RoyalName prince={prince} p={p} />
                <button
                  type="button"
                  disabled={block !== undefined || game.decisionsLeft <= 0}
                  onClick={() => {
                    court(kingdomId, p.royalId);
                  }}
                >
                  {t(prince ? "ui.court.startPrince" : "ui.court.start")}
                </button>
                {/* 자리가 찬 까닭은 위의 한 줄이 이미 말한다. */}
                {block !== undefined && block !== "courtshipBusy" && (
                  <span className="tiny dim">{t(`error.${block}`)}</span>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {known.some((x) => x.prince) && (
        <div className="tiny dim">{t("ui.court.princeNote", { lo, hi })}</div>
      )}
    </>
  );
}

/** 리포트 화면: 그 왕국의 성년 왕족. */
export function CourtshipPanel({ game, kingdomId }: { game: GameState; kingdomId: string }) {
  const terms = courtshipTerms(game, kingdomId, campaignContent());
  return (
    <Win
      title={t("ui.court.title")}
      sub={t("ui.court.terms", { n: terms.need, gift: money(terms.gift) })}
      help={t("ui.court.note")}
      className="court-panel"
    >
      <CourtshipList game={game} kingdomId={kingdomId} />
    </Win>
  );
}

/** 영지 화면: 속국의 성년 왕족(T144). 싸고 빠르다는 조건을 함께 적는다. */
export function VassalCourtship({ game, kingdomId }: { game: GameState; kingdomId: string }) {
  const terms = courtshipTerms(game, kingdomId, campaignContent());
  return (
    <div className="hostage-offer small">
      <HelpTitle className="win-sub-title" help={t("ui.court.note")}>
        {t("ui.court.title")}
      </HelpTitle>
      <div className="tiny dim">
        {t("ui.court.terms", { n: terms.need, gift: money(terms.gift) })}
      </div>
      <CourtshipList game={game} kingdomId={kingdomId} />
    </div>
  );
}

/** 본부: 진행 중인 구애나 교섭의 진척, 다음 예물, 중단 위험. */
export function CourtshipBox({ game }: { game: GameState }) {
  const content = campaignContent();
  const c = game.courtship;
  if (c === null) return null;
  const prince = c.target === "prince";
  const short = game.tribute < c.gift;
  const risk = short && c.missed + 1 >= content.campaign.courtship.missLimit;
  return (
    <div>
      <span className="pill">{t(prince ? "ui.pill.talks" : "ui.pill.court")}</span>{" "}
      {t(prince ? "ui.court.progressPrince" : "ui.court.progress", {
        kingdom: placeName(c.kingdomId),
        progress: c.progress,
        need: c.need,
        gift: money(c.gift),
      })}
      {c.missed > 0 && <span className="red"> · {t("ui.court.missed", { n: c.missed })}</span>}
      {short && (
        <span className={risk ? "red" : "gold"}>
          {" "}
          · {t(!risk ? "ui.court.short" : prince ? "ui.court.riskPrince" : "ui.court.risk")}
        </span>
      )}
    </div>
  );
}

/** 원정(야전 승리 뒤 배상 대신)과 영지(속국): 볼모 요구와 결과 예고. */
export function HostageOffer({ game, kingdomId }: { game: GameState; kingdomId: string }) {
  const content = campaignContent();
  const take = useCampaignStore((s) => s.takeHostage);
  const mode = hostageMode(game, kingdomId, content);
  if (mode === undefined) return null;
  const h = content.campaign.hostage;
  const pr = content.campaign.prince;
  const known = knownRoyals(game, kingdomId);
  return (
    <div className="hostage-offer small">
      <div className="gold">{t(`ui.hostage.title.${mode}`)}</div>
      <ul className="tiny">
        {mode === "field" && (
          <li className="red">
            {t("ui.hostage.refund", {
              n: money(game.expeditions.find((e) => e.targetId === kingdomId)?.reparation ?? 0),
            })}
          </li>
        )}
        {mode === "vassal" && <li className="red">{t("ui.hostage.unrest", { n: h.unrest })}</li>}
        <li className="red">{t("ui.hostage.threat", { n: h.threat })}</li>
        {mode === "vassal" ? (
          <li className="green">{t("ui.hostage.rebel", { m: h.rebelMult })}</li>
        ) : (
          <li className="green">{t("ui.hostage.intel", { n: h.intelFloor })}</li>
        )}
        <li className="dim">
          {t("ui.hostage.affinity", { lo: h.affinity[0], hi: h.affinity[1] })}
        </li>
        {known.some((x) => x.prince) && (
          <li className="dim">
            {t("ui.hostage.prince", { n: pr.hostageLoyalty, at: pr.hostageLeadAbove })}
          </li>
        )}
      </ul>
      {known.length === 0 ? (
        <div className="tiny dim">{t("ui.hostage.unknown")}</div>
      ) : (
        known.map(({ prince, p }) => (
          <div key={p.royalId} className="court-princess">
            <RoyalName prince={prince} p={p} />
            <button
              type="button"
              onClick={() => {
                take(kingdomId, p.royalId);
              }}
            >
              {t("ui.hostage.take")}
            </button>
          </div>
        ))
      )}
    </div>
  );
}

/** 성년 의식: 확정 능력과 적성, 특성. 초상은 자리만 둔다(이 단계에서 그림 없이 틀). */
export function ComingOfAgeCeremony() {
  const ceremonies = useCampaignStore((s) => s.ceremonies);
  const game = useCampaignStore((s) => s.game);
  const dismiss = useCampaignStore((s) => s.dismissCeremony);
  const setScreen = useCampaignStore((s) => s.setScreen);
  const now = ceremonies[0];
  useEffect(() => {
    if (now === undefined) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") dismiss();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
    };
  }, [now, dismiss]);
  if (now === undefined || game === null) return null;
  const g = game.player.generals.find((x) => x.id === now.generalId);
  if (g === undefined) return null;
  const c = now.child;
  const growth = generalGrowth(g, campaignContent());
  const mother = game.family.find((m) => m.id === c.motherId)?.profile.name;
  return (
    <div className="rankup-veil" role="dialog" aria-modal="true" aria-labelledby="coa-title">
      <Win important className="rankup coa" title={<span id="coa-title">{t("ui.coa.title")}</span>}>
        <div className="coa-body">
          <Portrait id={g.portraitId} size="md" />
          <div>
            <div className="rankup-lead">
              <b className="gold">{nameText(g.name)}</b> · {t("ui.family.age", { n: g.age })}
            </div>
            <div className="tiny dim">
              {t("ui.coa.parents", { mother: mother ?? "—" })} ·{" "}
              {t("ui.coa.edu", { n: (c.education ?? []).length })}
            </div>
            <div className="small">
              {t("ui.coa.aptitude")}{" "}
              <b className="gold">{c.aptitude === undefined ? "—" : t(`row.${c.aptitude}`)}</b>
              {c.aptitude === "flank" && (
                <span className="tiny dim">
                  {" "}
                  ({t("ui.coa.flankNote", { row: t(`row.${g.naturalRow}`) })})
                </span>
              )}
            </div>
            <div className="small">
              {t("ui.family.traits")}{" "}
              {c.traits.length === 0
                ? t("ui.coa.noTrait")
                : c.traits.map((x) => t(`trait.${x}`)).join("·")}
              {c.personal !== undefined && <> · {t(`ui.coa.personal.${c.personal}`)}</>}
            </div>
            {g.bloodTrait !== undefined && (
              <div className="small">
                <BloodMark trait={g.bloodTrait} effect />
              </div>
            )}
          </div>
        </div>
        <table className="table small coa-stats">
          <tbody>
            <tr>
              {STATS.map((s) => (
                <th key={s} className="num">
                  {t(`stat.${s}`)}
                </th>
              ))}
              <th className="num">{t("ui.roster.col.lead")}</th>
            </tr>
            <tr>
              {STATS.map((s) => (
                <td key={s} className="num gold">
                  {Math.round(g.stats[s])}
                </td>
              ))}
              <td className="num gold">{Math.round(g.lead)}</td>
            </tr>
          </tbody>
        </table>
        {growth !== undefined && <GrowthHistory growth={growth} />}
        <div className="confirm-actions rankup-actions">
          <button
            type="button"
            autoFocus
            onClick={() => {
              dismiss();
              setScreen("barracks");
            }}
          >
            {t("ui.coa.assign")}
          </button>
          <button type="button" onClick={dismiss}>
            {t("ui.coa.ok")}
          </button>
        </div>
      </Win>
    </div>
  );
}
