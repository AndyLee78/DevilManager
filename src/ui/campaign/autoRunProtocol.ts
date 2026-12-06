import type { AutoFamilyOptions } from "@game/autoFamily";
import type { AutoPolicy, AutoRunResult } from "@game/autoplay";
import type { GameState } from "@game/types";

/** 세월 넘기기 Web Worker(4단계 T47)와 주고받는 메시지. */
export interface AutoRunRequest {
  id: number;
  state: GameState;
  seasons: number;
  policy: AutoPolicy;
  family: AutoFamilyOptions;
}

export type AutoRunResponse =
  | { id: number; type: "progress"; done: number; total: number }
  | { id: number; type: "done"; result: AutoRunResult; ms: number }
  | { id: number; type: "error"; message: string };
