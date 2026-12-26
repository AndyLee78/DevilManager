import { useEffect, useState } from "react";
import { t } from "@content/text";
import { coalitionWaiting } from "@game/coalitionView";
import { homeBattleError } from "@game/homeBattle";
import type { ScoutMode } from "@game/intel";
import { scoutLimit } from "@game/levels";
import { COALITION_ID } from "@game/muster";
import type { GameState } from "@game/types";
import { NationTags } from "@ui/theme/NationTags";
import { Win } from "@ui/theme/Win";
import { campaignContent, useCampaignStore } from "./campaignStore";
import { placeName } from "./format";
import { nationsOf } from "./nations";
import { GradeBoxes } from "./ReportPanel";
import { ScoutConfirm } from "./ScoutConfirm";

/**
 * 연합군(T115): 선전포고와 결과를 알리는 창, 본부의 기다리는 일, 지도의 정찰 단추.
 * 선전포고로 알려진 것(가맹국, 노리는 영지, 때)과 리포트의 등급만 적는다. 편성은 리포트와 배치 화면에서만 보인다.
 */

/** 지면 어떻게 되는가. 영지가 속국인지 멸망 영지인지에 따라 다르다. */
function stakeText(game: GameState, target: string): string {
  return t(
    game.territories[target]?.status === "vassal"
      ? "ui.coalition.stake.vassal"
      : "ui.coalition.stake.ruined",
    { kingdom: placeName(target) },
  );
}

/** 선전포고와 방어전 결과의 창. 등급 의식과 성년 의식이 떠 있으면 그다음에 뜬다. */
export function CoalitionWindow() {
  const notice = useCampaignStore((s) => s.coalitionNotice);
  const game = useCampaignStore((s) => s.game);
  const busy = useCampaignStore((s) => s.rankUp !== null || s.ceremonies.length > 0);
  const dismiss = useCampaignStore((s) => s.dismissCoalitionNotice);
  const select = useCampaignStore((s) => s.select);
  const setScreen = useCampaignStore((s) => s.setScreen);
  const shown = notice !== null && !busy;
  useEffect(() => {
    if (!shown) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") dismiss();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
    };
  }, [shown, dismiss]);
  if (!shown || game === null) return null;
  const kingdom = placeName(notice.target);
  const nations = <NationTags nations={nationsOf(notice.members)} />;
  const title =
    notice.kind === "declared"
      ? t(notice.again ? "ui.coalition.again" : "ui.coalition.title")
      : t(`ui.coalition.result.${notice.outcome}`);
  return (
    <div className="rankup-veil" role="dialog" aria-modal="true" aria-labelledby="coalition-title">
      <Win
        important
        className="rankup coalition-window"
        title={<span id="coalition-title">{title}</span>}
      >
        {notice.kind === "declared" ? (
          <dl className="coalition-facts">
            <dt>{t("ui.coalition.members")}</dt>
            <dd>{nations}</dd>
            <dt>{t("ui.coalition.target")}</dt>
            <dd className="gold">{kingdom}</dd>
            <dt>{t("ui.coalition.when")}</dt>
            <dd>{t("ui.coalition.whenText")}</dd>
            <dt>{t("ui.coalition.stake")}</dt>
            <dd>{stakeText(game, notice.target)}</dd>
          </dl>
        ) : (
          <dl className="coalition-facts">
            <dt>{t(notice.outcome === "won" ? "ui.coalition.kept" : "ui.coalition.lost")}</dt>
            <dd className={notice.outcome === "won" ? "gold" : "red"}>
              {kingdom}
              {notice.outcome === "vassalLost" && ` · ${t("ui.coalition.lostVassal")}`}
              {notice.holder !== undefined &&
                ` · ${t("ui.map.holder", { kingdom: placeName(notice.holder) })}`}
            </dd>
            <dt>{t(notice.outcome === "won" ? "ui.coalition.remains" : "ui.coalition.gone")}</dt>
            <dd>
              {nations}
              <div className="small">
                {t(notice.outcome === "won" ? "ui.coalition.shaken" : "ui.coalition.goneText")}
              </div>
            </dd>
            {notice.outcome === "landLost" && (
              <>
                <dt>{t("ui.coalition.regain")}</dt>
                <dd>{t("ui.coalition.regainText")}</dd>
              </>
            )}
          </dl>
        )}
        <div className="confirm-actions rankup-actions">
          <button type="button" autoFocus onClick={dismiss}>
            {t("ui.coalition.ok")}
          </button>
          {notice.kind === "declared" && (
            <button
              type="button"
              onClick={() => {
                dismiss();
                select(notice.target);
                setScreen("map");
              }}
            >
              {t("ui.coalition.toMap")}
            </button>
          )}
        </div>
      </Win>
    </div>
  );
}

/** 본부의 기다리는 일: 다가오는 연합군, 또는 지금 치를 방어전. */
export function CoalitionBox({ game }: { game: GameState }) {
  const setScreen = useCampaignStore((s) => s.setScreen);
  const select = useCampaignStore((s) => s.select);
  const waiting = coalitionWaiting(game);
  const c = game.coalition;
  if (c === undefined || waiting === undefined) return null;
  const invading = waiting === "invading";
  // 반란을 먼저 치른다. 그동안은 배치 화면이 주둔 전투를 연다.
  const first = homeBattleError(game) === "coalitionPending";
  return (
    <div className="rebellion-box coalition-box">
      <span className="pill red">{t("ui.pill.coalition")}</span>{" "}
      <span className={invading ? "red" : undefined}>
        {t(invading ? "ui.coalition.hqInvading" : "ui.coalition.hqDeclared", {
          kingdom: placeName(c.target),
        })}
      </span>
      <NationTags nations={nationsOf(c.members)} />
      {invading ? (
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
            select(c.target);
            setScreen("map");
          }}
        >
          {t("ui.coalition.toMap")}
        </button>
      )}
    </div>
  );
}

/** 지도에서 노리는 영지를 골랐을 때: 누가 언제 오는지와 연합군 정찰. */
export function CoalitionDetail({ game }: { game: GameState }) {
  const setScreen = useCampaignStore((s) => s.setScreen);
  const select = useCampaignStore((s) => s.select);
  const [mode, setMode] = useState<ScoutMode | null>(null);
  const c = game.coalition;
  if (c === undefined) return null;
  const pending = game.pendingScouts.find((p) => p.kingdomId === COALITION_ID);
  const blocked =
    c.phase !== "declared" ||
    game.decisionsLeft <= 0 ||
    homeBattleError(game) !== undefined ||
    game.pendingScouts.length >= scoutLimit(game, campaignContent());
  const level = c.report?.level ?? 0;
  return (
    <div className="coalition-detail small">
      <div className="red">
        {t(c.phase === "invading" ? "ui.coalition.hqInvading" : "ui.coalition.hqDeclared", {
          kingdom: placeName(c.target),
        })}
      </div>
      <NationTags nations={nationsOf(c.members)} />
      <div>
        {t("ui.coalition.intel")} <GradeBoxes level={level} taken={c.report?.takenLevel} />{" "}
        <span className="gold">{level}</span>{" "}
        <span className="tiny dim">{t("ui.coalition.intelNote")}</span>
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
              {t(`ui.coalition.${m}`)}
            </button>
          ))}
          <button
            type="button"
            onClick={() => {
              select(COALITION_ID);
              setScreen("report");
            }}
          >
            {t("ui.map.openReport")}
          </button>
        </div>
      ) : (
        <ScoutConfirm
          id={COALITION_ID}
          mode={mode}
          onDone={() => {
            setMode(null);
          }}
        />
      )}
    </div>
  );
}
