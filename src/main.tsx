import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "@ui/App";
import "./index.css";

const rootElement = document.querySelector("#root");

if (!(rootElement instanceof HTMLElement)) {
  throw new Error("Missing #root");
}

createRoot(rootElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
