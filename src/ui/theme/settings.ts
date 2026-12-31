import { z } from "zod";
import { create } from "zustand";
import type { BackdropId } from "@render/art/backdrop";

/**
 * 기기 설정(6단계 T85). 세이브가 아니라 이 기기의 localStorage에 남긴다. 언어는 locale.ts가 따로 남긴다.
 * 저장소를 쓸 수 없거나 내용이 깨졌으면 기본값으로 계속하고, 바꾼 값은 이번 실행에만 쓴다.
 */

export const SETTINGS_KEY = "devil-manager.settings";

/** 음량 채널(소리 지침 7절): 전체, 음악, 효과음, 화면. 0..1. T86의 재생기가 읽는다. */
export const VOLUME_CHANNELS = ["master", "music", "sfx", "ui"] as const;
export type VolumeChannel = (typeof VOLUME_CHANNELS)[number];

const volume = z.number().min(0).max(1).catch(1);

/** 칸마다 따로 검사한다. 한 칸이 깨져도 나머지는 살린다. */
const storedSchema = z.object({
  screenShake: z.boolean().catch(true),
  /** 번쩍임과 번짐을 줄일까(T94). 기기의 「동작 줄이기」가 켜져 있으면 늘 줄인다. */
  reduceFlash: z.boolean().catch(false),
  /** 참모가 교체를 제안할 때 전투를 멈출까(T93). 전투는 흐르는 것이 기본이다(기획서 13.5절). */
  pauseOnAdvice: z.boolean().catch(false),
  /** 큰 화면에서 글자와 그림을 함께 키울까(T104). 끄면 원래 크기이고 브라우저 확대가 그대로 먹는다. */
  fitScreen: z.boolean().catch(true),
  /** 전투의 재생 속도와 시청 모드(T162). 「결과만」은 그 전투 한 번이라 남기지 않는다. */
  battleSpeed: z.union([z.literal(1), z.literal(2), z.literal(4)]).catch(1),
  battleWatch: z.enum(["full", "highlight"]).catch("full"),
  volumes: z
    .object({ master: volume, music: volume, sfx: volume, ui: volume })
    .catch({ master: 1, music: 1, sfx: 1, ui: 1 }),
});

export type StoredSettings = z.infer<typeof storedSchema>;

/** 저장된 글을 설정으로 읽는다. 없거나 깨졌으면 기본값이다. */
export function parseSettings(text: string | null): StoredSettings {
  let raw: unknown = {};
  try {
    raw = JSON.parse(text ?? "{}");
  } catch {
    // 깨진 글은 기본값으로 읽는다.
  }
  const read = storedSchema.safeParse(raw);
  return read.success ? read.data : storedSchema.parse({});
}

function load(): StoredSettings {
  try {
    return parseSettings(window.localStorage.getItem(SETTINGS_KEY));
  } catch {
    return parseSettings(null);
  }
}

function save({
  screenShake,
  reduceFlash,
  pauseOnAdvice,
  fitScreen,
  battleSpeed,
  battleWatch,
  volumes,
}: StoredSettings): void {
  try {
    window.localStorage.setItem(
      SETTINGS_KEY,
      JSON.stringify({
        screenShake,
        reduceFlash,
        pauseOnAdvice,
        fitScreen,
        battleSpeed,
        battleWatch,
        volumes,
      }),
    );
  } catch {
    // 저장할 수 없으면(사생활 보호 모드 등) 이번 실행에만 쓴다.
  }
}

interface SettingsState extends StoredSettings {
  /** 연습 전투의 배경. 저장하지 않는다. */
  backdrop: BackdropId;
  setBackdrop: (id: BackdropId) => void;
  setScreenShake: (on: boolean) => void;
  setReduceFlash: (on: boolean) => void;
  setPauseOnAdvice: (on: boolean) => void;
  setFitScreen: (on: boolean) => void;
  setBattleSpeed: (speed: StoredSettings["battleSpeed"]) => void;
  setBattleWatch: (mode: StoredSettings["battleWatch"]) => void;
  setVolume: (channel: VolumeChannel, value: number) => void;
}

export const useSettings = create<SettingsState>((set, get) => ({
  ...load(),
  backdrop: "field",
  setBackdrop(backdrop) {
    set({ backdrop });
  },
  setScreenShake(screenShake) {
    set({ screenShake });
    save(get());
  },
  setReduceFlash(reduceFlash) {
    set({ reduceFlash });
    save(get());
  },
  setPauseOnAdvice(pauseOnAdvice) {
    set({ pauseOnAdvice });
    save(get());
  },
  setFitScreen(fitScreen) {
    set({ fitScreen });
    save(get());
  },
  setBattleSpeed(battleSpeed) {
    set({ battleSpeed });
    save(get());
  },
  setBattleWatch(battleWatch) {
    set({ battleWatch });
    save(get());
  },
  setVolume(channel, value) {
    set({ volumes: { ...get().volumes, [channel]: Math.min(1, Math.max(0, value)) } });
    save(get());
  },
}));
