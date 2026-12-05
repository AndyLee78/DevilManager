import { create } from "zustand";
import { loadContent } from "@content/load";
import { advanceWeek, declareExpedition, type WeekChoice } from "@game/expedition";
import type { ScoutMode } from "@game/intel";
import { newGame } from "@game/newGame";
import type { Result } from "@game/result";
import { AUTO_SLOT, shouldAutosave } from "@game/save";
import { applyDecision, endSeason } from "@game/season";
import type { GameState } from "@game/types";
import { useSaveStore } from "@ui/save/saveStore";

/**
 * 캠페인 화면 스토어(2단계 T21). 게임 규칙은 src/game이 계산하고, 여기는 명령을 넘기고 결과를 받는다.
 * 상태가 바뀔 때마다 shouldAutosave로 자동 저장을 판정한다.
 */

const content = loadContent();

export type CampaignScreen = "hq" | "map" | "report";

interface CampaignStore {
  game: GameState | null;
  screen: CampaignScreen;
  /** 지도·리포트에서 고른 노드 id. */
  selected: string | null;
  /** 마지막 명령의 거부 코드(error.{code}). */
  error: string | null;
  start: (seed: number) => void;
  continueAuto: () => Promise<boolean>;
  setScreen: (screen: CampaignScreen) => void;
  select: (id: string | null) => void;
  clearError: () => void;
  pass: () => void;
  scout: (kingdomId: string, mode: ScoutMode) => boolean;
  declare: (kind: "kingdom" | "dungeon", id: string) => boolean;
  advance: (choice: WeekChoice) => void;
  endSeason: () => void;
}

export const useCampaignStore = create<CampaignStore>((set, get) => {
  /** 새 상태를 받아들이고, 자동 저장할 때면 저장한다. */
  const commit = (next: GameState) => {
    const prev = get().game;
    set({ game: next, error: null });
    if (prev !== null && shouldAutosave(prev, next)) {
      void useSaveStore.getState().save(AUTO_SLOT, next);
    }
  };

  const apply = (run: (g: GameState) => Result<GameState>): boolean => {
    const game = get().game;
    if (game === null) return false;
    const r = run(game);
    if (!r.ok) {
      set({ error: r.error });
      return false;
    }
    commit(r.state);
    return true;
  };

  return {
    game: null,
    screen: "hq",
    selected: null,
    error: null,
    start: (seed) => {
      set({ game: newGame(seed, content), screen: "hq", selected: null, error: null });
    },
    continueAuto: async () => {
      const loaded = await useSaveStore.getState().load(AUTO_SLOT);
      if (loaded === null) {
        set({ error: "noSave" });
        return false;
      }
      if (!loaded.ok) {
        set({ error: loaded.error });
        return false;
      }
      set({ game: loaded.state, screen: "hq", selected: null, error: null });
      return true;
    },
    setScreen: (screen) => {
      set({ screen, error: null });
    },
    select: (id) => {
      set({ selected: id, error: null });
    },
    clearError: () => {
      set({ error: null });
    },
    pass: () => {
      apply((g) => applyDecision(g, { kind: "pass" }, content));
    },
    scout: (kingdomId, mode) =>
      apply((g) => applyDecision(g, { kind: "scout", kingdomId, mode }, content)),
    declare: (kind, id) =>
      apply((g) =>
        declareExpedition(
          g,
          { kind, id },
          Object.values(g.player.formation.cells) as string[],
          g.player.formation.reserves,
          content,
        ),
      ),
    advance: (choice) => {
      apply((g) => advanceWeek(g, choice, content));
    },
    endSeason: () => {
      const game = get().game;
      if (game === null) return;
      commit(endSeason(game, content));
    },
  };
});

export function campaignContent() {
  return content;
}
