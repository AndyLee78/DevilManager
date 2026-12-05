import type { BalanceOverrides, LabConfig, LabStats } from "./labSim";

export interface LabRequest {
  id: number;
  config: LabConfig;
  overrides: BalanceOverrides;
}

export type LabResponse =
  | { id: number; type: "progress"; done: number; total: number }
  | { id: number; type: "done"; stats: LabStats }
  | { id: number; type: "error"; message: string };
