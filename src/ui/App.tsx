import { Suspense, lazy, useEffect, useState } from "react";
import { t } from "@content/text";
import { BattleScreen } from "@ui/battle/BattleScreen";
import { useBattleStore } from "@ui/battle/battleStore";
import { FormationScreen } from "@ui/formation/FormationScreen";
import { useFormationStore } from "@ui/formation/store";

const title = t("app.title");

/** 개발 빌드 전용. 프로덕션에서는 import.meta.env.DEV가 false라 청크째 빠진다. */
const LabScreen = import.meta.env.DEV
  ? lazy(() => import("@ui/lab/LabScreen").then((m) => ({ default: m.LabScreen })))
  : null;

type View = "game" | "lab" | "labBattle";

function initialView(): View {
  return import.meta.env.DEV && window.location.hash === "#lab" ? "lab" : "game";
}

export function App() {
  const phase = useFormationStore((s) => s.phase);
  const backToFormation = useFormationStore((s) => s.backToFormation);
  const resetBattle = useBattleStore((s) => s.reset);
  const [view, setView] = useState<View>(initialView);

  useEffect(() => {
    document.title = title;
  }, []);

  if (LabScreen !== null && view === "lab") {
    return (
      <main className="app-shell">
        <Suspense fallback={null}>
          <LabScreen
            onBack={() => {
              window.location.hash = "";
              setView("game");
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
        />
      </main>
    );
  }

  return (
    <main className="app-shell">
      <FormationScreen />
      {LabScreen !== null && (
        <button
          type="button"
          className="lab-open-link"
          onClick={() => {
            window.location.hash = "lab";
            setView("lab");
          }}
        >
          {t("ui.lab.title")}
        </button>
      )}
    </main>
  );
}
