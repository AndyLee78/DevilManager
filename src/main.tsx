import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { loadContent } from "@content/load";
import { App } from "@ui/App";
import { initAudio } from "@ui/audio/audio";
import { initLocale } from "@ui/theme/locale";
import { initUiScale } from "@ui/theme/uiScale";
import "@ui/theme/theme.css";
import "./index.css";
import "@ui/theme/touch.css";

loadContent();
initLocale();
initUiScale();
initAudio();

const rootElement = document.querySelector("#root");

if (!(rootElement instanceof HTMLElement)) {
  throw new Error("Missing #root");
}

createRoot(rootElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
