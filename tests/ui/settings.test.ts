import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadContent } from "@content/load";
import { newGame } from "@game/newGame";
import { serializeGame } from "@game/save";
import { parseSettings, SETTINGS_KEY } from "@ui/theme/settings";

/** T85: 기기 설정. */

const DEFAULTS = {
  screenShake: true,
  reduceFlash: false,
  pauseOnAdvice: false,
  fitScreen: true,
  battleSpeed: 1,
  battleWatch: "full",
  volumes: { master: 1, music: 1, sfx: 1, ui: 1 },
};

/** 새로고침한 것처럼 설정 모듈을 처음부터 다시 읽는다. */
async function reload() {
  vi.resetModules();
  return (await import("@ui/theme/settings")).useSettings;
}

function fakeStorage(): Map<string, string> {
  const rows = new Map<string, string>();
  vi.stubGlobal("window", {
    localStorage: {
      getItem: (k: string) => rows.get(k) ?? null,
      setItem: (k: string, v: string) => rows.set(k, v),
    },
  });
  return rows;
}

describe("기기 설정", () => {
  beforeEach(() => vi.resetModules());
  afterEach(() => vi.unstubAllGlobals());

  it("바꾼 화면 흔들림과 음량이 새로고침 뒤에도 남는다", async () => {
    const rows = fakeStorage();
    const first = await reload();
    expect(first.getState()).toMatchObject(DEFAULTS);
    first.getState().setScreenShake(false);
    first.getState().setReduceFlash(true);
    first.getState().setPauseOnAdvice(true);
    first.getState().setFitScreen(false);
    first.getState().setBattleSpeed(2);
    first.getState().setBattleWatch("highlight");
    first.getState().setVolume("music", 0.4);
    first.getState().setVolume("ui", 7);
    expect([...rows.keys()]).toEqual([SETTINGS_KEY]);
    const again = await reload();
    expect(again).not.toBe(first);
    expect(again.getState()).toMatchObject({
      screenShake: false,
      reduceFlash: true,
      pauseOnAdvice: true,
      fitScreen: false,
      battleSpeed: 2,
      battleWatch: "highlight",
      volumes: { master: 1, music: 0.4, sfx: 1, ui: 1 },
    });
  });

  it("저장소를 쓸 수 없으면 기본값으로 시작하고, 바꾼 값은 이번 실행에 쓴다", async () => {
    const deny = () => {
      throw new Error("denied");
    };
    vi.stubGlobal("window", { localStorage: { getItem: deny, setItem: deny } });
    const store = await reload();
    expect(store.getState()).toMatchObject(DEFAULTS);
    store.getState().setScreenShake(false);
    expect(store.getState().screenShake).toBe(false);
  });

  it("깨진 내용은 기본값으로 읽고, 한 칸만 깨졌으면 나머지는 살린다", () => {
    for (const text of [null, "", "{no", "null", "[]", "3"]) {
      expect(parseSettings(text), String(text)).toEqual(DEFAULTS);
    }
    expect(
      parseSettings(
        '{"screenShake":"yes","battleSpeed":3,"battleWatch":"result","volumes":{"master":0.5,"music":9,"sfx":0}}',
      ),
    ).toEqual({
      screenShake: true,
      reduceFlash: false,
      pauseOnAdvice: false,
      fitScreen: true,
      battleSpeed: 1,
      battleWatch: "full",
      volumes: { master: 0.5, music: 1, sfx: 0, ui: 1 },
    });
  });

  it("설정은 세이브에 들어가지 않는다", () => {
    const text = serializeGame(newGame(1, loadContent()));
    expect(text).not.toContain("screenShake");
    expect(text).not.toContain("volumes");
  });
});
