import { useState } from "react";
import { t } from "@content/text";
import { openExpeditions } from "@game/expeditionRoster";
import { seasonForecast } from "@game/forecast";
import { homeBattleError } from "@game/homeBattle";
import type { GameState } from "@game/types";
import { vanguardPending } from "@game/vanguard";
import { campaignContent, useCampaignStore } from "./campaignStore";
import { clockText, money, signed } from "./format";
import { Word } from "./Words";

/** 연합군은 가을이 끝나면 온다(기획서 21.1절, season.ts와 같은 구조 상수). */
const AUTUMN = 2;
/** 용사는 여름이 끝나면 온다(기획서 21.2절). */
const SUMMER = 1;

/**
 * 위 띠: 날짜, 공물, 남은 결정, 「계절 끝내기」(T99). 화면을 내려도 위에 붙어 있다.
 * 원정, 반란, 연합군 방어전이 있으면 눌렀을 때 막힌 이유를 보이고, 큰 결정이나 선발대가 남았으면 한 번 묻는다. 연합군이 오기 직전의 가을에도 묻는다(T115).
 */
export function CampBand({
  game,
  canEnd,
  error,
  onSettings,
}: {
  game: GameState;
  /** 탈환전과 배치 화면에서는 계절을 끝내지 않는다. */
  canEnd: boolean;
  /** 방금 거절된 까닭. 화면을 내린 채 눌러도 보이게 붙은 띠에 둔다(T127). */
  error: string | null;
  onSettings: () => void;
}) {
  const screen = useCampaignStore((s) => s.screen);
  const setScreen = useCampaignStore((s) => s.setScreen);
  const endSeason = useCampaignStore((s) => s.endSeason);
  const f = seasonForecast(game, campaignContent());
  const home = homeBattleError(game);
  const blocked = home !== undefined || openExpeditions(game).length > 0;
  // 묻던 까닭이 바뀌면 창을 접는다. 막혔다는 알림이 그 자리에서 「끝낸다」로 바뀌지 않게(T157).
  const [asked, setAsked] = useState<string | null>(null);
  const reason = `${game.clock.year}.${game.clock.season}:${blocked ? (home ?? "away") : "open"}`;
  const notice = asked === reason;
  const setNotice = (on: boolean) => {
    setAsked(on ? reason : null);
  };
  const vanguard = vanguardPending(game);
  const coming = game.coalition?.phase === "declared" && game.clock.season === AUTUMN;
  const heroes = game.heroRaid?.phase === "declared" && game.clock.season === SUMMER;
  const end = () => {
    setNotice(false);
    endSeason();
    // 새 계절의 소식을 놓치지 않게 본부로 간다. 거점은 표지의 점이 알린다.
    if (screen !== "keep") setScreen("hq");
  };
  return (
    <div className="camp-top">
      <header className="camp-band">
        <b>{t("ui.camp.legion")}</b>
        <span>{clockText(game.clock)}</span>
        <span>
          <Word id="tribute">{t("ui.camp.tribute")}</Word> <b>{money(game.tribute)}</b>
        </span>
        <span>
          {t("ui.camp.forecast")}{" "}
          <span className={f.total >= 0 ? "green" : "red"}>{signed(f.total)}</span>
        </span>
        <span className="camp-band-right">
          <span>
            <Word id="decision">{t("ui.camp.decisions")}</Word> <b>{game.decisionsLeft}</b> /{" "}
            {campaignContent().campaign.season.decisions}
          </span>
          {canEnd && (
            <button
              type="button"
              className={blocked ? "season-end blocked" : "season-end"}
              aria-disabled={blocked}
              aria-expanded={notice}
              onClick={() => {
                if (blocked || game.decisionsLeft > 0 || vanguard || coming || heroes)
                  setNotice(!notice);
                else end();
              }}
            >
              {t("ui.hq.endSeason")}
            </button>
          )}
          {/* 낮은 화면의 거점은 탭 줄을 숨긴다. 그때만 보이는 설정 단추다(T89). */}
          <button
            type="button"
            className="camp-band-settings"
            data-sfx="sfx.ui.open"
            onClick={onSettings}
          >
            {t("ui.settings.title")}
          </button>
        </span>
      </header>
      {canEnd && notice && (
        <div
          className="season-notice"
          role="alert"
          onKeyDown={(e) => {
            if (e.key !== "Escape") return;
            // Esc가 거점으로 돌아가는 단축키로 이어지지 않게 한다.
            e.preventDefault();
            setNotice(false);
          }}
        >
          <div>
            {blocked && (
              <div>
                {t(
                  home === "rebellionPending"
                    ? "ui.hq.endSeasonRebellion"
                    : home === "coalitionPending"
                      ? "error.coalitionPending"
                      : home === "heroesPending"
                        ? "error.heroesPending"
                        : "ui.hq.endSeasonBlocked",
                )}
              </div>
            )}
            {!blocked && game.decisionsLeft > 0 && (
              <div>{t("ui.hq.endSeasonLeft", { n: game.decisionsLeft })}</div>
            )}
            {!blocked && coming && <div>{t("ui.hq.endSeasonCoalition")}</div>}
            {!blocked && heroes && <div>{t("ui.hq.endSeasonHeroes")}</div>}
            {!blocked && vanguard && <div>{t("ui.hq.endSeasonVanguard")}</div>}
          </div>
          <div className="season-notice-actions">
            {!blocked && (
              <button type="button" autoFocus onClick={end}>
                {t("ui.hq.endSeasonYes")}
              </button>
            )}
            <button
              type="button"
              autoFocus={blocked}
              onClick={() => {
                setNotice(false);
              }}
            >
              {t(blocked ? "ui.settings.close" : "ui.hq.endSeasonNo")}
            </button>
          </div>
        </div>
      )}
      {error !== null && (
        <div className="camp-error" role="alert">
          {t(`error.${error}`)}
        </div>
      )}
    </div>
  );
}
