import { useEffect } from "react";
import { t } from "@content/text";

const title = t("app.title");

export function App() {
  useEffect(() => {
    document.title = title;
  }, []);

  return (
    <main>
      <h1>{title}</h1>
    </main>
  );
}
