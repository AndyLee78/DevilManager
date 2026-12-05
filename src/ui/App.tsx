import { useEffect } from "react";
import { t } from "@content/text";
import { FormationScreen } from "@ui/formation/FormationScreen";

const title = t("app.title");

export function App() {
  useEffect(() => {
    document.title = title;
  }, []);

  return (
    <main className="app-shell">
      <FormationScreen />
    </main>
  );
}
