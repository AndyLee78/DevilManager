import { Suspense, lazy, useEffect, useState } from "react";
import { t } from "@content/text";
import { useBgm } from "@ui/audio/audio";
import type { AudioScene } from "@ui/audio/scene";
import { BattleScreen } from "@ui/battle/BattleScreen";
import { useBattleStore } from "@ui/battle/battleStore";
import { FormationScreen } from "@ui/formation/FormationScreen";
import { useFormationStore } from "@ui/formation/store";
import { useCampaignStore } from "@ui/campaign/campaignStore";
import { campaignContent } from "@ui/campaign/campaignStore";
import { CampaignScreen } from "@ui/campaign/CampaignScreen";
import { useSaveStore } from "@ui/save/saveStore";
import { LineageScreen } from "@ui/title/LineageScreen";
import { TitleScreen, type TitleMenuEntry } from "@ui/title/TitleScreen";
import { SettingsDialog } from "@ui/theme/SettingsDialog";
import { useLocale } from "@ui/theme/locale";
import { useSettings } from "@ui/theme/settings";

/** 개발 빌드 전용. 프로덕션에서는 import.meta.env.DEV가 false라 청크째 빠진다. */
const LabScreen = import.meta.env.DEV
  ? lazy(() => import("@ui/lab/LabScreen").then((m) => ({ default: m.LabScreen })))
  : null;

/** 개발 빌드 전용 리포트 예시(T21). */
const ReportGallery = import.meta.env.DEV
  ? lazy(() => import("@ui/campaign/ReportGallery").then((m) => ({ default: m.ReportGallery })))
  : null;

/** 시험용 광고 화면(T154). 개발 서버와 VITE_TEST_ADS=1 빌드에만 든다. */
const TestAd =
  import.meta.env.DEV || import.meta.env.VITE_TEST_ADS === "1"
    ? lazy(() => import("@ui/ads/TestAd").then((m) => ({ default: m.TestAd })))
    : null;

type View = "title" | "lineage" | "game" | "campaign" | "lab" | "labBattle" | "gallery";

/** 새 게임 seed. 화면 쪽이라 시계를 써도 된다(게임 계산은 seed만 받는다). */
function freshSeed(): number {
  return Date.now() % 2_147_483_647;
}

function initialView(): View {
  return import.meta.env.DEV && window.location.hash === "#lab" ? "lab" : "title";
}

/** 지금 보이는 화면을 배경 곡의 장면으로 바꾼다(T86). */
function useAudioScene(view: View): AudioScene {
  const formation = useFormationStore((s) => s.phase);
  const finished = useBattleStore((s) => s.phase === "finished");
  const practice = useSettings((s) => s.backdrop);
  const screen = useCampaignStore((s) => s.screen);
  const place = useCampaignStore((s) => s.backdrop);
  if (view === "campaign") {
    return screen === "battle" ? { kind: "battle", place, finished } : { kind: "campaign", screen };
  }
  if (view === "labBattle" || (view === "game" && formation === "battle")) {
    return { kind: "battle", place: practice, finished };
  }
  return view === "game" ? { kind: "deploy" } : { kind: "title" };
}

export function App() {
  const phase = useFormationStore((s) => s.phase);
  const backToFormation = useFormationStore((s) => s.backToFormation);
  const resetBattle = useBattleStore((s) => s.reset);
  const [view, setView] = useState<View>(initialView);
  const [settingsOpen, setSettingsOpen] = useState(false);
  useBgm(useAudioScene(view));
  const saveStatus = useSaveStore((s) => s.status);
  const initSave = useSaveStore((s) => s.init);
  const hasAuto = useSaveStore((s) => s.slots.some((m) => m.slot === "auto"));
  const startCampaign = useCampaignStore((s) => s.start);
  const continueAuto = useCampaignStore((s) => s.continueAuto);

  // 언어가 바뀌면 화면 전체를 다시 그린다(t()는 지금 언어를 읽는다).
  useLocale((s) => s.locale);

  useEffect(() => {
    void initSave();
  }, [initSave]);

  const openLab = () => {
    window.location.hash = "lab";
    setView("lab");
  };

  if (view === "title") {
    const entries: TitleMenuEntry[] = [
      {
        id: "newGame",
        label: t("ui.title.newGame"),
        onSelect: () => {
          setView("lineage");
        },
      },
    ];
    if (hasAuto) {
      entries.push({
        id: "continue",
        label: t("ui.title.continue"),
        onSelect: () => {
          void continueAuto().then((ok) => {
            if (ok) setView("campaign");
          });
        },
      });
    }
    entries.push({
      id: "start",
      label: t("ui.title.start"),
      onSelect: () => {
        resetBattle();
        backToFormation();
        setView("game");
      },
    });
    entries.push({
      id: "settings",
      label: t("ui.settings.title"),
      onSelect: () => {
        setSettingsOpen(true);
      },
    });
    if (LabScreen !== null) {
      entries.push({ id: "lab", label: t("ui.title.lab"), onSelect: openLab });
    }
    if (ReportGallery !== null) {
      entries.push({
        id: "reports",
        label: t("ui.title.reports"),
        onSelect: () => {
          setView("gallery");
        },
      });
    }
    return (
      <main className="app-shell">
        <TitleScreen
          entries={entries}
          {...(saveStatus === "unavailable" ? { notice: t("ui.save.unavailable") } : {})}
        />
        {settingsOpen && (
          <SettingsDialog
            onClose={() => {
              setSettingsOpen(false);
            }}
          />
        )}
      </main>
    );
  }

  if (view === "lineage") {
    return (
      <main className="app-shell">
        <LineageScreen
          content={campaignContent()}
          onPick={(lineage, portraitId) => {
            startCampaign(freshSeed(), lineage, portraitId);
            setView("campaign");
          }}
          onBack={() => {
            setView("title");
          }}
        />
      </main>
    );
  }

  if (view === "campaign") {
    return (
      <main className="app-shell">
        <CampaignScreen
          onTitle={() => {
            setView("title");
          }}
        />
        {TestAd !== null && (
          <Suspense fallback={null}>
            <TestAd />
          </Suspense>
        )}
      </main>
    );
  }

  if (ReportGallery !== null && view === "gallery") {
    return (
      <main className="app-shell">
        <Suspense fallback={null}>
          <ReportGallery
            onBack={() => {
              setView("title");
            }}
          />
        </Suspense>
      </main>
    );
  }

  if (LabScreen !== null && view === "lab") {
    return (
      <main className="app-shell">
        <Suspense fallback={null}>
          <LabScreen
            onBack={() => {
              window.location.hash = "";
              setView("title");
            }}
            onOpenBattle={() => {
              setView("labBattle");
            }}
          />
        </Suspense>
      </main>
    );
  }

  if (view === "labBattle") {
    return (
      <main className="app-shell">
        <BattleScreen
          onBack={() => {
            resetBattle();
            setView("lab");
          }}
        />
      </main>
    );
  }

  if (phase === "battle") {
    return (
      <main className="app-shell">
        <BattleScreen
          onBack={() => {
            resetBattle();
            backToFormation();
          }}
          onTitle={() => {
            resetBattle();
            backToFormation();
            setView("title");
          }}
        />
      </main>
    );
  }

  return (
    <main className="app-shell">
      <FormationScreen
        onTitle={() => {
          setView("title");
        }}
      />
      {LabScreen !== null && (
        <button type="button" className="lab-open-link" onClick={openLab}>
          {t("ui.lab.title")}
        </button>
      )}
    </main>
  );
}
