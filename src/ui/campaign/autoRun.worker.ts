/// <reference lib="webworker" />
import { loadContent } from "@content/load";
import { autoRun } from "@game/autoplay";
import type { AutoRunRequest, AutoRunResponse } from "./autoRunProtocol";

/** 세월 넘기기를 화면 밖에서 돌린다(4단계 T47). 20년을 넘겨도 화면이 멈추지 않는다. */
const content = loadContent();

self.onmessage = (event: MessageEvent<AutoRunRequest>) => {
  const { id, state, seasons, policy, family } = event.data;
  const post = (msg: AutoRunResponse) => {
    self.postMessage(msg);
  };
  try {
    const t0 = performance.now();
    const result = autoRun(state, seasons, policy, content, family, (done, total) => {
      post({ id, type: "progress", done, total });
    });
    post({ id, type: "done", result, ms: Math.round(performance.now() - t0) });
  } catch (error) {
    post({ id, type: "error", message: error instanceof Error ? error.message : String(error) });
  }
};
