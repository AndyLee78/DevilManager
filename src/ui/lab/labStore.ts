import { create } from "zustand";
import type { BalanceOverrides, LabConfig, LabStats } from "./labSim";
import type { WinrateSide } from "./army";

/** 기본 실험: 기획서 13.7절 상성표 조건(능력 70, 연대 50, 방벽 거울전). */
export const DEFAULT_BATTLES = 200;

function defaultSide(): WinrateSide {
  return { tactic: "bulwark", ability: 70, cohesion: 50, generals: 0, generalAbility: 85 };
}

export interface LabState {
  config: LabConfig;
  overrides: BalanceOverrides;
  presetId: string | null;
  stats: LabStats | null;
  progress: { done: number; total: number } | null;
  error: string | null;
  setSide: (side: "a" | "b", patch: Partial<WinrateSide>) => void;
  setConfig: (patch: Partial<LabConfig>) => void;
  loadPreset: (id: string, a: WinrateSide, b: WinrateSide, condSd: number) => void;
  setOverride: (path: string, value: number | null) => void;
  clearOverrides: () => void;
  setRun: (patch: Partial<Pick<LabState, "stats" | "progress" | "error">>) => void;
}

export const useLabStore = create<LabState>((set) => ({
  config: {
    a: defaultSide(),
    b: defaultSide(),
    condSd: 0,
    battles: DEFAULT_BATTLES,
    swapSides: true,
    seed: 1,
  },
  overrides: {},
  presetId: null,
  stats: null,
  progress: null,
  error: null,
  setSide(side, patch) {
    set((s) => ({
      config: { ...s.config, [side]: { ...s.config[side], ...patch } },
      presetId: null,
    }));
  },
  setConfig(patch) {
    set((s) => ({
      config: { ...s.config, ...patch },
      presetId: "condSd" in patch ? null : s.presetId,
    }));
  },
  loadPreset(id, a, b, condSd) {
    set((s) => ({
      config: {
        ...s.config,
        a: { ...defaultSide(), ...a },
        b: { ...defaultSide(), ...b },
        condSd,
      },
      presetId: id,
      stats: null,
    }));
  },
  setOverride(path, value) {
    set((s) => {
      const next = { ...s.overrides };
      if (value === null) {
        delete next[path];
      } else {
        next[path] = value;
      }
      return { overrides: next };
    });
  },
  clearOverrides() {
    set({ overrides: {} });
  },
  setRun(patch) {
    set(patch);
  },
}));
