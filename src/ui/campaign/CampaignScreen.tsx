import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { nameText, t } from "@content/text";
import type { BattleResult } from "@engine/battle/types";
import { generalsToLose } from "@game/battleOutcome";
import { heroesPending, invasionPending } from "@game/homeBattle";
import { HEROES_ID, heroesComing, knownRaid } from "@game/heroParty";
import { COALITION_ID } from "@game/muster";
import { prologuePending } from "@game/prologue";
import { vanguardError } from "@game/vanguard";
import type { GameState } from "@game/types";
import { BattleScreen } from "@ui/battle/BattleScreen";
import { useBattleStore } from "@ui/battle/battleStore";
import { SettingsDialog } from "@ui/theme/SettingsDialog";
import { campaignContent, useCampaignStore, type CampaignScreen as Screen } from "./campaignStore";
import { placeName } from "./format";
import { BloodScene } from "./BloodScene";
import { AdBonus } from "./AdBonus";
import { MomentToast } from "./Gains";
import { CampBand } from "./CampBand";
import { openExpeditions } from "@game/expeditionRoster";
import { NAV_GROUPS, groupOf, navScreen, type NavGroup } from "./campNav";
import { BarracksScreen } from "./BarracksScreen";
import { ChronicleScreen } from "./ChronicleScreen";
import { DeployScreen } from "./DeployScreen";
import { EndingScreen } from "./EndingScreen";
import { ExpeditionScreen } from "./ExpeditionScreen";
import { AlliancePanel } from "./AlliancePanel";
import { ComingOfAgeCeremony, CourtshipPanel } from "./FamilyPanels";
import { FamilyScreen } from "./FamilyScreen";
import { Advisor, GoalLine } from "./Guide";
import { HqScreen } from "./HqScreen";
import { KeepScreen } from "./KeepScreen";
import { MapScreen } from "./MapScreen";
import { MarketScreen } from "./MarketScreen";
import { CoalitionWindow } from "./CoalitionPanels";
import { HeroesWindow } from "./HeroesPanels";
import { heroLooks } from "./heroLook";
import { nationsOf } from "./nations";
import { earnedLines } from "./tradition";
import { CouncilScreen } from "./CouncilScreen";
import { StaffScreen } from "./StaffScreen";
import { PrologueScene } from "./PrologueScene";
import { RankUpCeremony } from "./RankUp";
import { Part, Parts } from "./Parts";
import { ReportPanel } from "./ReportPanel";
import { reportToOpen } from "./reportPick";
import { RosterScreen } from "./RosterScreen";
import { TerritoryScreen } from "./TerritoryScreen";
import "./campaign.css";
import { WordNote } from "./Words";

/** 캠페인 껍데기(2단계 T21): 위 띠, 화면 전환, 거부 사유 한 줄. */

/** 개발 빌드 전용(T23). 프로덕션에서는 청크째 빠진다. */
const DevScreen = import.meta.env.DEV
  ? lazy(() => import("./DevScreen").then((m) => ({ default: m.DevScreen })))
  : null;

function ReportScreen({ game }: { game: GameState }) {
  const selected = useCampaignStore((s) => s.selected);
  const select = useCampaignStore((s) => s.select);
  // 연합군(T115)도 왕국과 같은 리포트로 본다.
  const coalition = game.coalition;
  const raid = knownRaid(game);
  const targets = [
    ...(raid === undefined ? [] : [HEROES_ID]),
    ...(coalition === undefined || coalition.phase === "fought" ? [] : [COALITION_ID]),
    ...campaignContent().kingdoms.map((k) => k.id),
  ];
  const reportOf = (k: string) =>
    k === HEROES_ID ? raid?.report : k === COALITION_ID ? coalition?.report : game.intel[k];
  const urgent = targets.find((k) => k === HEROES_ID || k === COALITION_ID);
  const id = reportToOpen(selected, targets, urgent, reportOf);
  const heroes = id === HEROES_ID && raid !== undefined;
  const report = reportOf(id);
  const prev = id === COALITION_ID ? coalition?.prevReport : game.prevIntel[id];
  return (
    <div className="report-screen">
      <div className="report-pick">
        {targets.map((k) => (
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
            {reportOf(k) !== undefined && (
              <i className="report-mark" role="img" aria-label={t("ui.report.has")} />
            )}
          </button>
        ))}
      </div>
      <div className="tiny dim report-legend">
        <i className="report-mark" aria-hidden="true" /> {t("ui.report.has")}
      </div>
      <Parts
        className="report-parts"
        tabs={[
          { id: "photo", label: t("ui.report.photo") },
          { id: "formation", label: t("ui.report.formation") },
          ...(report === undefined || heroes
            ? []
            : [{ id: "compare", label: t("ui.part.compare") }]),
        ]}
      >
        <ReportPanel
          title={placeName(id)}
          report={report}
          {...(prev === undefined ? {} : { prev })}
          {...(heroes ? { heroes: heroesComing(raid, campaignContent()).map((m) => m.id) } : {})}
        />
        <Part id="photo">
          {id !== COALITION_ID && !heroes && (
            <>
              <CourtshipPanel game={game} kingdomId={id} />
              <AlliancePanel key={id} game={game} kingdomId={id} />
            </>
          )}
        </Part>
      </Parts>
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

/** 메뉴(T99): 첫 줄은 여섯 묶음, 둘째 줄은 고른 묶음의 화면들. 묶음을 누르면 거기서 마지막에 본 화면이 열린다. */
function CampNav({
  shown,
  prologue,
  onSettings,
}: {
  shown: Screen;
  prologue: boolean;
  onSettings: () => void;
}) {
  const setScreen = useCampaignStore((s) => s.setScreen);
  const marching = useCampaignStore((s) => s.game !== null && openExpeditions(s.game).length > 0);
  const last = useRef(new Map<NavGroup["id"], Screen>());
  const at = navScreen(shown);
  const group = groupOf(shown);
  useEffect(() => {
    if (group !== undefined) last.current.set(group.id, at);
  }, [group, at]);
  return (
    <nav className="camp-nav">
      <div className="camp-nav-groups">
        {!prologue &&
          NAV_GROUPS.map((g) => (
            <button
              key={g.id}
              type="button"
              className={g === group ? "active" : ""}
              aria-current={g === group ? "true" : undefined}
              data-sfx="sfx.ui.tab"
              onClick={() => {
                if (g === group) return;
                const seen = last.current.get(g.id) ?? g.screens[0]!;
                // 끝난 원정 화면에는 볼 것이 없으니 지도부터 연다(T152).
                setScreen(seen === "expedition" && !marching ? g.screens[0]! : seen);
              }}
            >
              {t(`ui.camp.group.${g.id}`)}
            </button>
          ))}
      </div>
      {!prologue && group !== undefined && group.screens.length > 1 && (
        <div className="camp-nav-screens">
          {group.screens.map((s) => (
            <button
              key={s}
              type="button"
              className={s === at ? "active" : ""}
              aria-current={s === shown ? "page" : undefined}
              data-sfx="sfx.ui.tab"
              onClick={() => {
                setScreen(s);
              }}
            >
              {t(`ui.camp.nav.${s}`)}
            </button>
          ))}
        </div>
      )}
      <div className="camp-nav-tools">
        {DevScreen !== null && (
          <button
            type="button"
            className={shown === "dev" ? "active" : ""}
            onClick={() => {
              setScreen("dev");
            }}
          >
            {t("ui.camp.nav.dev")}
          </button>
        )}
        <button type="button" data-sfx="sfx.ui.open" onClick={onSettings}>
          {t("ui.settings.title")}
        </button>
      </div>
    </nav>
  );
}

export function CampaignScreen({ onTitle }: { onTitle: () => void }) {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const game = useCampaignStore((s) => s.game);
  const screen = useCampaignStore((s) => s.screen);
  const rankUp = useCampaignStore((s) => s.rankUp);
  const ceremonies = useCampaignStore((s) => s.ceremonies);
  const awakening = useCampaignStore((s) => s.awakenings.length > 0);
  const notice = useCampaignStore((s) => s.coalitionNotice !== null || s.heroesNotice !== null);
  useEscToKeep(
    screen,
    game === null ||
      prologuePending(game) ||
      rankUp !== null ||
      ceremonies.length > 0 ||
      awakening ||
      notice,
  );
  // 화면이나 계절이 바뀌면 맨 위부터 보인다. 앞 화면에서 내린 만큼 내려가 있지 않게 한다(T99).
  const rootRef = useRef<HTMLDivElement>(null);
  const year = game?.clock.year;
  const season = game?.clock.season;
  useEffect(() => {
    if (rootRef.current !== null) rootRef.current.scrollTop = 0;
  }, [screen, year, season]);
  const error = useCampaignStore((s) => s.error);
  const prologueScene = useCampaignStore((s) => s.prologueScene);
  const backdrop = useCampaignStore((s) => s.backdrop);
  const enemyCoat = useCampaignStore((s) => s.enemyCoat);
  const enemyIds = useCampaignStore((s) => s.enemyNations);
  const nations = useMemo(() => nationsOf(enemyIds), [enemyIds]);
  // 용사와의 방어전(T118)이면 부대 하나하나가 이름난 한 사람이다.
  const heroCells = game?.heroRaid?.cells;
  const heroes = useMemo(
    () =>
      heroCells === undefined ? undefined : heroLooks(Object.values(heroCells), campaignContent()),
    [heroCells],
  );
  const resolveBattle = useCampaignStore((s) => s.resolveBattle);
  const newTraditions = useCallback(
    (result: BattleResult) => (game === null ? [] : earnedLines(game, result, campaignContent())),
    [game],
  );
  const lostGenerals = useCallback(
    (result: BattleResult) =>
      game === null
        ? []
        : generalsToLose(game, result, campaignContent()).map(({ general, unit }) => ({
            id: general.id,
            name: nameText(general.name),
            unit: nameText(unit.name),
          })),
    [game],
  );
  if (game === null) return null;
  // 탈환전(T49)에 이기기 전에는 본부와 다른 화면으로 가지 않는다. 장면, 배치, 전투만(개발 도구는 예외).
  const prologue = prologuePending(game);
  if (screen === "prologue") return <PrologueScene key={prologueScene} game={game} />;
  if (screen === "ending") return <EndingScreen game={game} onTitle={onTitle} />;
  if (screen === "battle") {
    // 전투 중에는 띠와 탭을 숨긴다. 결과를 반영해야 원정 화면으로 돌아간다.
    return (
      <BattleScreen
        backdrop={backdrop}
        {...(enemyCoat === undefined ? {} : { enemyCoat })}
        nations={nations}
        {...(heroes === undefined ? {} : { heroes })}
        powerCost={{
          threat: backdrop === "dungeon" ? 0 : campaignContent().campaign.powers.threat,
          cohesion: campaignContent().campaign.powers.bloodPactCoh,
        }}
        backLabel={t(
          prologue
            ? "ui.result.applyPrologue"
            : game.rebellions.length > 0
              ? "ui.result.applyRebellion"
              : invasionPending(game) || heroesPending(game)
                ? "ui.result.applyRebellion"
                : vanguardError(game) === undefined
                  ? "ui.result.applyVanguard"
                  : "ui.result.applyReturn",
        )}
        generalName={(id) =>
          nameText(game.player.generals.find((g) => g.id === id)?.name) ??
          t("ui.result.enemyGeneral")
        }
        unitName={(id) =>
          nameText(
            heroes?.[id] === undefined ? game.player.units.find((u) => u.id === id)?.name : id,
          )
        }
        newTraditions={newTraditions}
        lostGenerals={lostGenerals}
        onBack={() => {
          const result = useBattleStore.getState().result();
          if (result !== undefined) resolveBattle(result);
        }}
      />
    );
  }
  const shown: Screen = prologue && screen !== "dev" ? "deploy" : screen;
  return (
    <div className="campaign" ref={rootRef}>
      <CampBand
        key={`${shown}-${game.clock.year}-${game.clock.season}`}
        game={game}
        canEnd={!prologue && shown !== "deploy"}
        error={error}
        onSettings={() => {
          setSettingsOpen(true);
        }}
      />
      {!prologue && <GoalLine game={game} />}
      <CampNav
        shown={shown}
        prologue={prologue}
        onSettings={() => {
          setSettingsOpen(true);
        }}
      />
      {settingsOpen && (
        <SettingsDialog
          onClose={() => {
            setSettingsOpen(false);
          }}
          onTitle={onTitle}
        />
      )}
      <Advisor game={game} />
      {(shown === "keep" || shown === "hq") && <AdBonus game={game} kind="relief" />}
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
      <MomentToast gainsHere={shown !== "expedition" && shown !== "deploy"} />
      <WordNote key={shown} />
      <RankUpCeremony />
      <ComingOfAgeCeremony />
      <BloodScene />
      <CoalitionWindow />
      <HeroesWindow />
    </div>
  );
}
