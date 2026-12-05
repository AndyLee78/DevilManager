import { create } from "zustand";
import type { BackdropId } from "@render/art/backdrop";

/** 화면 설정. 1단계에서는 저장하지 않는다. */
interface SettingsState {
  backdrop: BackdropId;
  screenShake: boolean;
  setBackdrop: (id: BackdropId) => void;
  setScreenShake: (on: boolean) => void;
}

export const useSettings = create<SettingsState>((set) => ({
  backdrop: "field",
  screenShake: true,
  setBackdrop(backdrop) {
    set({ backdrop });
  },
  setScreenShake(screenShake) {
    set({ screenShake });
  },
}));
