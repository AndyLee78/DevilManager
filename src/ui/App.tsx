import { useEffect } from "react";
import strings from "@content/data/strings.ko.json";

const title = strings["app.title"];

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
