import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { loadContent } from "@content/load";
import { App } from "@ui/App";
import "@ui/theme/theme.css";
import "./index.css";

loadContent();

const rootElement = document.querySelector("#root");

if (!(rootElement instanceof HTMLElement)) {
  throw new Error("Missing #root");
}

createRoot(rootElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
