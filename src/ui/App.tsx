import { useEffect } from "react";
import { t } from "@content/text";
import { BattleScreen } from "@ui/battle/BattleScreen";
import { useBattleStore } from "@ui/battle/battleStore";
import { FormationScreen } from "@ui/formation/FormationScreen";
import { useFormationStore } from "@ui/formation/store";

const title = t("app.title");

export function App() {
  const phase = useFormationStore((s) => s.phase);
  const backToFormation = useFormationStore((s) => s.backToFormation);
  const resetBattle = useBattleStore((s) => s.reset);

  useEffect(() => {
    document.title = title;
  }, []);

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
    </main>
  );
}
