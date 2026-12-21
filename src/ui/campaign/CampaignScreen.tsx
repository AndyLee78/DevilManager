import { Suspense, lazy, useEffect, useState } from "react";
import { nameText, t } from "@content/text";
import { seasonForecast } from "@game/forecast";
import { prologuePending } from "@game/prologue";
import { vanguardError } from "@game/vanguard";
import type { GameState } from "@game/types";
import { BattleScreen } from "@ui/battle/BattleScreen";
import { useBattleStore } from "@ui/battle/battleStore";
import { SettingsDialog } from "@ui/theme/SettingsDialog";
import { campaignContent, useCampaignStore, type CampaignScreen as Screen } from "./campaignStore";
import { clockText, money, placeName, signed } from "./format";
import { BarracksScreen } from "./BarracksScreen";
import { ChronicleScreen } from "./ChronicleScreen";
import { DeployScreen } from "./DeployScreen";
import { ExpeditionScreen } from "./ExpeditionScreen";
import { ComingOfAgeCeremony, CourtshipPanel } from "./FamilyPanels";
import { FamilyScreen } from "./FamilyScreen";
import { Advisor, GoalLine } from "./Guide";
import { HqScreen } from "./HqScreen";
import { KeepScreen } from "./KeepScreen";
import { MapScreen } from "./MapScreen";
import { MarketScreen } from "./MarketScreen";
import { CouncilScreen } from "./CouncilScreen";
import { StaffScreen } from "./StaffScreen";
import { PrologueScene } from "./PrologueScene";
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

/** 탭 줄(6단계 K1부터 숙련자의 단축 줄). 맨 앞이 거점이다. */
const NAV: Screen[] = [
  "keep",
  "hq",
  "map",
  "territory",
  "report",
  "barracks",
  "roster",
  "family",
  "chronicle",
  "market",
  "staff",
  "council",
  "expedition",
  ...(DevScreen === null ? [] : (["dev"] as Screen[])),
];

function Band({ game, onSettings }: { game: GameState; onSettings: () => void }) {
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
      <ReportPanel
        title={placeName(id)}
        report={game.intel[id]}
        {...(game.prevIntel[id] === undefined ? {} : { prev: game.prevIntel[id] })}
      />
      <CourtshipPanel game={game} kingdomId={id} />
    </div>
  );
}

/** Esc로 거점에 돌아오는 화면(6단계 K1). 배치·전투·장면은 제 흐름이 있어 빼고, 입력 칸이나 의식 창이 떠 있으면 건드리지 않는다. */
const ESC_BACK: ReadonlySet<Screen> = new Set<Screen>([
  "hq",
  "map",
  "territory",
  "report",
  "roster",
  "family",
  "chronicle",
  "market",
  "staff",
  "council",
  "barracks",
  "expedition",
  "dev",
]);

function useEscToKeep(screen: Screen, blocked: boolean) {
  const setScreen = useCampaignStore((s) => s.setScreen);
  useEffect(() => {
    if (blocked || !ESC_BACK.has(screen)) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      const el = document.activeElement;
      if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) return;
      if (el instanceof HTMLSelectElement) return;
      e.preventDefault();
      setScreen("keep");
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
    };
  }, [screen, blocked, setScreen]);
}

export function CampaignScreen({ onTitle }: { onTitle: () => void }) {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const game = useCampaignStore((s) => s.game);
  const screen = useCampaignStore((s) => s.screen);
  const setScreen = useCampaignStore((s) => s.setScreen);
  const rankUp = useCampaignStore((s) => s.rankUp);
  const ceremonies = useCampaignStore((s) => s.ceremonies);
  useEscToKeep(
    screen,
    game === null || prologuePending(game) || rankUp !== null || ceremonies.length > 0,
  );
  const error = useCampaignStore((s) => s.error);
  const prologueScene = useCampaignStore((s) => s.prologueScene);
  const backdrop = useCampaignStore((s) => s.backdrop);
  const enemyCoat = useCampaignStore((s) => s.enemyCoat);
  const resolveBattle = useCampaignStore((s) => s.resolveBattle);
  if (game === null) return null;
  // 탈환전(T49)에 이기기 전에는 본부와 다른 화면으로 가지 않는다. 장면, 배치, 전투만(개발 도구는 예외).
  const prologue = prologuePending(game);
  if (screen === "prologue") return <PrologueScene key={prologueScene} game={game} />;
  if (screen === "battle") {
    // 전투 중에는 띠와 탭을 숨긴다. 결과를 반영해야 원정 화면으로 돌아간다.
    return (
      <BattleScreen
        backdrop={backdrop}
        {...(enemyCoat === undefined ? {} : { enemyCoat })}
        backLabel={t(
          prologue
            ? "ui.result.applyPrologue"
            : game.rebellions.length > 0
              ? "ui.result.applyRebellion"
              : vanguardError(game) === undefined
                ? "ui.result.applyVanguard"
                : "ui.result.applyReturn",
        )}
        generalName={(id) =>
          nameText(game.player.generals.find((g) => g.id === id)?.name) ??
          t("ui.result.enemyGeneral")
        }
        unitName={(id) => nameText(game.player.units.find((u) => u.id === id)?.name)}
        onBack={() => {
          const result = useBattleStore.getState().result();
          if (result !== undefined) resolveBattle(result);
        }}
      />
    );
  }
  const shown: Screen = prologue && screen !== "dev" ? "deploy" : screen;
  const nav = prologue ? NAV.filter((s) => s === "dev") : NAV;
  return (
    <div className="campaign">
      <Band
        game={game}
        onSettings={() => {
          setSettingsOpen(true);
        }}
      />
      {!prologue && <GoalLine game={game} />}
      <nav className="camp-nav">
        {nav.map((s) => (
          <button
            key={s}
            type="button"
            className={s === shown || (s === "expedition" && shown === "deploy") ? "active" : ""}
            aria-current={s === shown ? "page" : undefined}
            data-sfx="sfx.ui.tab"
            onClick={() => {
              setScreen(s);
            }}
          >
            {t(`ui.camp.nav.${s}`)}
          </button>
        ))}
        <button
          type="button"
          className="camp-nav-title"
          data-sfx="sfx.ui.open"
          onClick={() => {
            setSettingsOpen(true);
          }}
        >
          {t("ui.settings.title")}
        </button>
        <button type="button" onClick={onTitle}>
          {t("ui.camp.nav.title")}
        </button>
      </nav>
      {settingsOpen && (
        <SettingsDialog
          onClose={() => {
            setSettingsOpen(false);
          }}
        />
      )}
      {error !== null && (
        <div className="camp-error" role="alert">
          {t(`error.${error}`)}
        </div>
      )}
      <div className="camp-body">
        {shown === "keep" && <KeepScreen game={game} />}
        {shown === "hq" && <HqScreen game={game} />}
        {shown === "map" && <MapScreen game={game} />}
        {shown === "territory" && <TerritoryScreen game={game} />}
        {shown === "report" && <ReportScreen game={game} />}
        {shown === "roster" && <RosterScreen game={game} />}
        {shown === "family" && <FamilyScreen game={game} />}
        {shown === "chronicle" && <ChronicleScreen game={game} />}
        {shown === "market" && <MarketScreen game={game} />}
        {shown === "staff" && <StaffScreen game={game} />}
        {shown === "council" && <CouncilScreen game={game} />}
        {shown === "barracks" && <BarracksScreen game={game} />}
        {shown === "expedition" && <ExpeditionScreen game={game} />}
        {shown === "deploy" && <DeployScreen game={game} />}
        {DevScreen !== null && shown === "dev" && (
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
