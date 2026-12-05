import { Suspense, lazy, useEffect, useState } from "react";
import { t } from "@content/text";
import { BattleScreen } from "@ui/battle/BattleScreen";
import { useBattleStore } from "@ui/battle/battleStore";
import { FormationScreen } from "@ui/formation/FormationScreen";
import { useFormationStore } from "@ui/formation/store";
import { useSaveStore } from "@ui/save/saveStore";
import { TitleScreen, type TitleMenuEntry } from "@ui/title/TitleScreen";

const title = t("app.title");

/** 개발 빌드 전용. 프로덕션에서는 import.meta.env.DEV가 false라 청크째 빠진다. */
const LabScreen = import.meta.env.DEV
  ? lazy(() => import("@ui/lab/LabScreen").then((m) => ({ default: m.LabScreen })))
  : null;

type View = "title" | "game" | "lab" | "labBattle";

function initialView(): View {
  return import.meta.env.DEV && window.location.hash === "#lab" ? "lab" : "title";
}

export function App() {
  const phase = useFormationStore((s) => s.phase);
  const backToFormation = useFormationStore((s) => s.backToFormation);
  const resetBattle = useBattleStore((s) => s.reset);
  const [view, setView] = useState<View>(initialView);
  const saveStatus = useSaveStore((s) => s.status);
  const initSave = useSaveStore((s) => s.init);

  useEffect(() => {
    document.title = title;
    void initSave();
  }, [initSave]);

  const openLab = () => {
    window.location.hash = "lab";
    setView("lab");
  };

  if (view === "title") {
    const entries: TitleMenuEntry[] = [
      {
        id: "start",
        label: t("ui.title.start"),
        onSelect: () => {
          resetBattle();
          backToFormation();
          setView("game");
        },
      },
    ];
    if (LabScreen !== null) {
      entries.push({ id: "lab", label: t("ui.title.lab"), onSelect: openLab });
    }
    return (
      <main className="app-shell">
        <TitleScreen
          entries={entries}
          {...(saveStatus === "unavailable" ? { notice: t("ui.save.unavailable") } : {})}
        />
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
      <FormationScreen />
      {LabScreen !== null && (
        <button type="button" className="lab-open-link" onClick={openLab}>
          {t("ui.lab.title")}
        </button>
      )}
    </main>
  );
}
