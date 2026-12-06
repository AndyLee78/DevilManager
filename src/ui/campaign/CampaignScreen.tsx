import { Suspense, lazy } from "react";
import { t } from "@content/text";
import { seasonForecast } from "@game/forecast";
import type { GameState } from "@game/types";
import { BattleScreen } from "@ui/battle/BattleScreen";
import { useBattleStore } from "@ui/battle/battleStore";
import { campaignContent, useCampaignStore, type CampaignScreen as Screen } from "./campaignStore";
import { clockText, money, placeName, signed } from "./format";
import { BarracksScreen } from "./BarracksScreen";
import { DeployScreen } from "./DeployScreen";
import { ExpeditionScreen } from "./ExpeditionScreen";
import { ComingOfAgeCeremony, CourtshipPanel } from "./FamilyPanels";
import { FamilyScreen } from "./FamilyScreen";
import { Advisor, GoalLine } from "./Guide";
import { HqScreen } from "./HqScreen";
import { MapScreen } from "./MapScreen";
import { RankUpCeremony } from "./RankUp";
import { ReportPanel } from "./ReportPanel";
import { RosterScreen } from "./RosterScreen";
import { TerritoryScreen } from "./TerritoryScreen";
import "./campaign.css";

/** 캠페인 껍데기(2단계 T21): 위 띠, 화면 전환, 거부 사유 한 줄. */

/** 개발 빌드 전용(T23). 프로덕션에서는 청크째 빠진다. */
const DevScreen = import.meta.env.DEV
  ? lazy(() => import("./DevScreen").then((m) => ({ default: m.DevScreen })))
  : null;

const NAV: Screen[] = [
  "hq",
  "map",
  "territory",
  "report",
  "barracks",
  "roster",
  "family",
  "expedition",
  ...(DevScreen === null ? [] : (["dev"] as Screen[])),
];

function Band({ game }: { game: GameState }) {
  const f = seasonForecast(game, campaignContent());
  return (
    <header className="camp-band">
      <b>{t("ui.camp.legion")}</b>
      <span>{clockText(game.clock)}</span>
      <span>
        {t("ui.camp.tribute")} <b>{money(game.tribute)}</b>
      </span>
      <span>
        {t("ui.camp.forecast")}{" "}
        <span className={f.total >= 0 ? "green" : "red"}>{signed(f.total)}</span>
      </span>
      <span className="camp-band-right">
        {t("ui.camp.decisions")} <b>{game.decisionsLeft}</b> /{" "}
        {campaignContent().campaign.season.decisions}
      </span>
    </header>
  );
}

function ReportScreen({ game }: { game: GameState }) {
  const selected = useCampaignStore((s) => s.selected);
  const select = useCampaignStore((s) => s.select);
  const kingdoms = campaignContent().kingdoms.map((k) => k.id);
  const id = selected !== null && kingdoms.includes(selected) ? selected : kingdoms[0]!;
  return (
    <div className="report-screen">
      <div className="report-pick">
        {kingdoms.map((k) => (
          <button
            key={k}
            type="button"
            className={k === id ? "active" : ""}
            aria-pressed={k === id}
            onClick={() => {
              select(k);
            }}
          >
            {placeName(k)}
          </button>
        ))}
      </div>
      <ReportPanel title={placeName(id)} report={game.intel[id]} />
      <CourtshipPanel game={game} kingdomId={id} />
    </div>
  );
}

export function CampaignScreen({ onTitle }: { onTitle: () => void }) {
  const game = useCampaignStore((s) => s.game);
  const screen = useCampaignStore((s) => s.screen);
  const setScreen = useCampaignStore((s) => s.setScreen);
  const error = useCampaignStore((s) => s.error);
  const resolveBattle = useCampaignStore((s) => s.resolveBattle);
  if (game === null) return null;
  if (screen === "battle") {
    // 전투 중에는 띠와 탭을 숨긴다. 결과를 반영해야 원정 화면으로 돌아간다.
    return (
      <BattleScreen
        backLabel={t(
          game.rebellions.length > 0 ? "ui.result.applyRebellion" : "ui.result.applyReturn",
        )}
        generalName={(id) =>
          game.player.generals.find((g) => g.id === id)?.name ?? t("ui.result.enemyGeneral")
        }
        onBack={() => {
          const result = useBattleStore.getState().result();
          if (result !== undefined) resolveBattle(result);
        }}
      />
    );
  }
  return (
    <div className="campaign">
      <Band game={game} />
      <GoalLine game={game} />
      <nav className="camp-nav">
        {NAV.map((s) => (
          <button
            key={s}
            type="button"
            className={s === screen || (s === "expedition" && screen === "deploy") ? "active" : ""}
            aria-current={s === screen ? "page" : undefined}
            onClick={() => {
              setScreen(s);
            }}
          >
            {t(`ui.camp.nav.${s}`)}
          </button>
        ))}
        <button type="button" className="camp-nav-title" onClick={onTitle}>
          {t("ui.camp.nav.title")}
        </button>
      </nav>
      {error !== null && (
        <div className="camp-error" role="alert">
          {t(`error.${error}`)}
        </div>
      )}
      <div className="camp-body">
        {screen === "hq" && <HqScreen game={game} />}
        {screen === "map" && <MapScreen game={game} />}
        {screen === "territory" && <TerritoryScreen game={game} />}
        {screen === "report" && <ReportScreen game={game} />}
        {screen === "roster" && <RosterScreen game={game} />}
        {screen === "family" && <FamilyScreen game={game} />}
        {screen === "barracks" && <BarracksScreen game={game} />}
        {screen === "expedition" && <ExpeditionScreen game={game} />}
        {screen === "deploy" && <DeployScreen game={game} />}
        {DevScreen !== null && screen === "dev" && (
          <Suspense fallback={null}>
            <DevScreen game={game} />
          </Suspense>
        )}
      </div>
      <Advisor game={game} />
      <RankUpCeremony />
      <ComingOfAgeCeremony />
    </div>
  );
}
