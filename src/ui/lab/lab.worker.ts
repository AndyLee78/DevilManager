/// <reference lib="webworker" />
import { loadContent } from "@content/load";
import { labContent, runLab } from "./labSim";
import type { LabRequest, LabResponse } from "./labProtocol";

const base = loadContent();
const PROGRESS_EVERY = 25;

self.onmessage = (event: MessageEvent<LabRequest>) => {
  const { id, config, overrides } = event.data;
  const post = (msg: LabResponse) => {
    self.postMessage(msg);
  };
  try {
    const content = labContent(base, config, overrides);
    const stats = runLab(content, config, (done, total) => {
      if (done % PROGRESS_EVERY === 0 || done === total) {
        post({ id, type: "progress", done, total });
      }
    });
    post({ id, type: "done", stats });
  } catch (error) {
    post({ id, type: "error", message: error instanceof Error ? error.message : String(error) });
  }
};
