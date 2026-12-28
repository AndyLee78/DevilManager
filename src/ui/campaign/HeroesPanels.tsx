import { useEffect, useRef, useState } from "react";
import { nameText, t } from "@content/text";
import { heroMember, heroesComing, HEROES_ID, knownRaid } from "@game/heroParty";
import type { HeroesNotice } from "@game/heroesNotice";
import { heroesPending, homeBattleError } from "@game/homeBattle";
import type { ScoutMode } from "@game/intel";
import { scoutLimit } from "@game/levels";
import { HOME } from "@game/territory";
import type { Band, GameState } from "@game/types";
import { Portrait } from "@ui/theme/Portrait";
import { Win } from "@ui/theme/Win";
import { campaignContent, useCampaignStore } from "./campaignStore";
import { seasonText } from "./format";
import { heroBands, heroJobText } from "./heroLook";
import { relicEffectText, relicName } from "./relic";
import { GradeBoxes } from "./ReportPanel";
import { ScoutConfirm } from "./ScoutConfirm";

/**
 * 용사 원정(T118): 소식과 결과를 알리는 창, 본부의 기다리는 일, 지도의 정찰 단추. 연합군(T115)의 것과 같은 모양이다.
 * 누가 오는지(초상, 이름, 직업)는 소식으로 알려진다. 능력은 등급 2, 칸은 등급 3의 리포트로만 보인다.
 */

/** 용사의 초상, 이름, 직업. bands가 있으면 능력 구간도 적는다. */
export function HeroRoster({
  ids,
  bands,
}: {
  ids: readonly string[];
  bands?: ReadonlyMap<string, Band>;
}) {
  return (
    <ul className="hero-roster">
      {ids.map((id) => {
        const band = bands?.get(id);
        return (
          <li key={id}>
            <Portrait id={heroMember(id, campaignContent())?.portrait} size="sm" />
            <span className="gold small">{nameText(id)}</span>
            <span className="tiny dim">{heroJobText(id)}</span>
            {band !== undefined && (
              <span className="tiny">
                {t("ui.heroes.ability", { lo: band[0], hi: band[1] - 1 })}
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function Declared({ notice }: { notice: Extract<HeroesNotice, { kind: "declared" }> }) {
  return (
    <dl className="coalition-facts">
      <dt>{t("ui.heroes.party")}</dt>
      <dd className="gold">{t(`hero.party.${notice.party}`)}</dd>
      <dt>{t("ui.heroes.who")}</dt>
      <dd>
        <HeroRoster ids={notice.heroes} />
      </dd>
      <dt>{t("ui.coalition.when")}</dt>
      <dd>{t("ui.heroes.whenText")}</dd>
      <dt>{t("ui.coalition.stake")}</dt>
      <dd>{t("ui.heroes.stakeText")}</dd>
      <dt>{t("ui.heroes.tip")}</dt>
      <dd>{t("ui.heroes.tipText")}</dd>
    </dl>
  );
}

function Outcome({ notice }: { notice: Extract<HeroesNotice, { kind: "result" }> }) {
  const { easeThreat, reward } = campaignContent().campaign.heroRaid;
  return (
    <dl className="coalition-facts">
      {notice.outcome === "won" ? (
        <>
          <dt>{t("ui.heroes.gain")}</dt>
          <dd>{t("ui.heroes.gainText", { n: reward.tribute, t: easeThreat })}</dd>
          {notice.relic !== undefined && (
            <>
              <dt>{t("ui.relic.title")}</dt>
              <dd>
                <i className="relic-mark" aria-hidden="true" />{" "}
                <b className="gold">{relicName(notice.relic)}</b>{" "}
                {relicEffectText(notice.relic, campaignContent())}
                <div className="small">{t("ui.relic.gained")}</div>
              </dd>
            </>
          )}
        </>
      ) : (
        <>
          <dt>{t("ui.coalition.lost")}</dt>
          <dd className="red">{t(`ui.heroes.ruin.${notice.ruined ?? "none"}`)}</dd>
          {notice.sealedUntil !== undefined && (
            <>
              <dt>{t("ui.power.title")}</dt>
              <dd className="red">
                {t("ui.power.sealed", { when: seasonText(notice.sealedUntil) })}
              </dd>
            </>
          )}
        </>
      )}
      {notice.fallen.length > 0 && (
        <>
          <dt>{t("ui.heroes.fallen")}</dt>
          <dd>
            <HeroRoster ids={notice.fallen} />
            <div className="small">{t("ui.heroes.fallenText")}</div>
          </dd>
        </>
      )}
      {notice.left.length > 0 && (
        <>
          <dt>{t("ui.heroes.left")}</dt>
          <dd>
            <HeroRoster ids={notice.left} />
            <div className="small">{t("ui.heroes.leftText")}</div>
          </dd>
        </>
      )}
    </dl>
  );
}

/** 용사가 온다는 소식과 방어전 결과의 창. 등급 의식과 성년 의식이 떠 있으면 그다음에 뜬다. */
export function HeroesWindow() {
  const notice = useCampaignStore((s) => s.heroesNotice);
  const busy = useCampaignStore(
    (s) => s.rankUp !== null || s.ceremonies.length > 0 || s.coalitionNotice !== null,
  );
  const dismiss = useCampaignStore((s) => s.dismissHeroesNotice);
  const select = useCampaignStore((s) => s.select);
  const setScreen = useCampaignStore((s) => s.setScreen);
  const shown = notice !== null && !busy;
  const ok = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!shown) return;
    // 낮은 화면에서 단추로 내려가 누가 오는지가 가려지지 않게 한다.
    ok.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") dismiss();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
    };
  }, [shown, dismiss]);
  if (!shown) return null;
  const title =
    notice.kind === "declared" ? "ui.heroes.title" : `ui.heroes.result.${notice.outcome}`;
  return (
    <div className="rankup-veil" role="dialog" aria-modal="true" aria-labelledby="heroes-title">
      <Win
        important
        className="rankup coalition-window heroes-window"
        title={<span id="heroes-title">{t(title)}</span>}
      >
        {notice.kind === "declared" ? <Declared notice={notice} /> : <Outcome notice={notice} />}
        <div className="confirm-actions rankup-actions">
          <button type="button" ref={ok} onClick={dismiss}>
            {t("ui.coalition.ok")}
          </button>
          {notice.kind === "result" && notice.relic !== undefined && (
            <button
              type="button"
              onClick={() => {
                dismiss();
                setScreen("barracks");
              }}
            >
              {t("ui.relic.toBarracks")}
            </button>
          )}
          {notice.kind === "declared" && (
            <button
              type="button"
              onClick={() => {
                dismiss();
                select(HOME);
                setScreen("map");
              }}
            >
              {t("ui.heroes.toMap")}
            </button>
          )}
        </div>
      </Win>
    </div>
  );
}

/** 본부의 기다리는 일: 다가오는 용사, 또는 지금 치를 방어전. 떠난 것을 아직 모르면 보이지 않는다. */
export function HeroesBox({ game }: { game: GameState }) {
  const setScreen = useCampaignStore((s) => s.setScreen);
  const select = useCampaignStore((s) => s.select);
  if (knownRaid(game) === undefined) return null;
  const here = heroesPending(game);
  const first = homeBattleError(game) === "heroesPending";
  return (
    <div className="rebellion-box">
      <span className="pill red">{t("ui.pill.heroes")}</span>{" "}
      <span className={here ? "red" : undefined}>
        {t(here ? "ui.heroes.hqInvading" : "ui.heroes.hqDeclared")}
      </span>
      {here ? (
        <button
          type="button"
          autoFocus={first}
          disabled={!first}
          onClick={() => {
            setScreen("deploy");
          }}
        >
          {t("ui.coalition.fight")}
        </button>
      ) : (
        <button
          type="button"
          onClick={() => {
            select(HOME);
            setScreen("map");
          }}
        >
          {t("ui.heroes.toMap")}
        </button>
      )}
    </div>
  );
}

/** 지도에서 본거지를 골랐을 때: 누가 언제 오는지와 용사 정찰. */
export function HeroesDetail({ game }: { game: GameState }) {
  const setScreen = useCampaignStore((s) => s.setScreen);
  const select = useCampaignStore((s) => s.select);
  const [mode, setMode] = useState<ScoutMode | null>(null);
  const raid = knownRaid(game);
  if (raid === undefined) return null;
  const content = campaignContent();
  const pending = game.pendingScouts.find((p) => p.kingdomId === HEROES_ID);
  const blocked =
    raid.phase !== "declared" ||
    game.decisionsLeft <= 0 ||
    homeBattleError(game) !== undefined ||
    game.pendingScouts.length >= scoutLimit(game, content);
  const level = raid.report?.level ?? 0;
  return (
    <div className="coalition-detail small">
      <div className="red">
        {t(raid.phase === "invading" ? "ui.heroes.hqInvading" : "ui.heroes.hqDeclared")}
      </div>
      <div className="gold">{t(`hero.party.${raid.party}`)}</div>
      <HeroRoster
        ids={heroesComing(raid, content).map((m) => m.id)}
        bands={heroBands(raid.report)}
      />
      <div>
        {t("ui.heroes.intel")} <GradeBoxes level={level} taken={raid.report?.takenLevel} />{" "}
        <span className="gold">{level}</span>{" "}
        <span className="tiny dim">{t("ui.heroes.intelNote")}</span>
      </div>
      {pending !== undefined && (
        <div className="gold">{t("ui.map.pending", { week: pending.arriveWeek + 1 })}</div>
      )}
      {mode === null ? (
        <div className="map-actions">
          {(["scout", "force"] as const).map((m) => (
            <button
              key={m}
              type="button"
              disabled={blocked}
              onClick={() => {
                setMode(m);
              }}
            >
              {t(`ui.heroes.${m}`)}
            </button>
          ))}
          <button
            type="button"
            onClick={() => {
              select(HEROES_ID);
              setScreen("report");
            }}
          >
            {t("ui.map.openReport")}
          </button>
        </div>
      ) : (
        <ScoutConfirm
          id={HEROES_ID}
          mode={mode}
          onDone={() => {
            setMode(null);
          }}
        />
      )}
    </div>
  );
}
