import { create } from "zustand";
import type { Content } from "@content/schema";
import { parseSave, serializeGame, type SaveSlot } from "@game/save";
import type { Result } from "@game/result";
import type { GameState } from "@game/types";
import { openSaveStorage, type SaveMeta, type SaveStorage } from "@platform/storage";

/** 세이브 저장소 상태(2단계 T20). 화면은 이 스토어로만 저장소에 닿는다. */

export type SaveStatus = "checking" | "ready" | "unavailable";

interface SaveStore {
  status: SaveStatus;
  storage: SaveStorage | null;
  /** 저장된 슬롯 목록. init과 save 뒤에 갱신한다. */
  slots: SaveMeta[];
  init: (factory?: IDBFactory) => Promise<void>;
  save: (slot: SaveSlot, state: GameState) => Promise<void>;
  load: (slot: SaveSlot, content: Content) => Promise<Result<GameState> | null>;
}

export const useSaveStore = create<SaveStore>((set, get) => ({
  status: "checking",
  storage: null,
  slots: [],
  init: async (factory) => {
    if (get().storage !== null) return;
    const opened = await openSaveStorage(factory ?? globalThis.indexedDB);
    set({
      storage: opened.storage,
      status: opened.persistent ? "ready" : "unavailable",
      slots: await opened.storage.list(),
    });
  },
  save: async (slot, state) => {
    const storage = get().storage;
    if (storage === null) return;
    await storage.write(slot, serializeGame(state));
    set({ slots: await storage.list() });
  },
  load: async (slot, content) => {
    const text = (await get().storage?.read(slot)) ?? null;
    return text === null ? null : parseSave(text, content);
  },
}));
