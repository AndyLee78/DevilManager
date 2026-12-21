import { describe, expect, it, vi } from "vitest";
import { audioExtension, createAudioPlayer, type AudioSound } from "@platform/audio";
import { admit, GATE_OPEN, type GateState } from "@platform/soundGate";

/** T86: 소리 재생기. 가짜 AudioContext로 무엇을 언제 트는지 본다. */

const RULES = { sameGapMs: 60, maxVoices: 8, crossfadeMs: 1000 };

function fakeContext() {
  const started: { name: string; loop: boolean; stopAt?: number }[] = [];
  const ctx = {
    currentTime: 0,
    state: "suspended",
    destination: {},
    suspend: vi.fn(() => {
      ctx.state = "suspended";
      return Promise.resolve();
    }),
    resume: vi.fn(() => {
      ctx.state = "running";
      return Promise.resolve();
    }),
    decodeAudioData: (data: ArrayBuffer) =>
      Promise.resolve({ duration: 1, name: new TextDecoder().decode(data) }),
    createGain: () => ({
      gain: {
        value: 1,
        setValueAtTime: vi.fn(),
        linearRampToValueAtTime: vi.fn(),
        cancelScheduledValues: vi.fn(),
      },
      connect: (to: unknown) => to,
    }),
    createBufferSource: () => {
      const entry: (typeof started)[number] = { name: "", loop: false };
      const node = {
        buffer: null as { name: string } | null,
        loop: false,
        loopStart: 0,
        loopEnd: 0,
        connect: (to: unknown) => to,
        start: () => {
          entry.name = node.buffer!.name;
          entry.loop = node.loop;
          started.push(entry);
        },
        stop: (at: number) => {
          entry.stopAt = at;
        },
      };
      return node;
    },
  };
  return { ctx, started };
}

const SOUNDS: Record<string, AudioSound> = {
  "bgm.one": { channel: "music", ready: true },
  "bgm.two": { channel: "music", ready: true },
  "bgm.missing": { channel: "music", ready: false },
  "jingle.win": { channel: "music", ready: true },
  "sfx.hit": { channel: "sfx", ready: true },
  "sfx.gone": { channel: "sfx", ready: true },
  "sfx.later": { channel: "sfx", ready: false },
};

function setup() {
  const { ctx, started } = fakeContext();
  const createContext = vi.fn(() => ctx as unknown as AudioContext);
  const read = vi.fn((id: string) =>
    id === "sfx.gone"
      ? Promise.resolve(null)
      : Promise.resolve(new TextEncoder().encode(id).buffer as ArrayBuffer),
  );
  const player = createAudioPlayer({ sounds: SOUNDS, rules: RULES, createContext, read });
  const names = () => started.map((s) => s.name);
  return { ctx, started, createContext, read, player, names };
}

const settle = () => new Promise((r) => setTimeout(r, 0));

describe("소리 재생기", () => {
  it("첫 입력 전에는 AudioContext도 파일 읽기도 없고, 입력 뒤에 원하던 곡을 튼다", async () => {
    const s = setup();
    s.player.playBgm("bgm.one");
    s.player.play("sfx.hit");
    s.player.setHidden(false);
    await settle();
    expect(s.createContext).not.toHaveBeenCalled();
    expect(s.read).not.toHaveBeenCalled();
    s.player.unlock();
    s.player.unlock();
    await settle();
    expect(s.createContext).toHaveBeenCalledTimes(1);
    expect(s.names()).toEqual(["bgm.one"]);
    expect(s.started[0]!.loop).toBe(true);
  });

  it("같은 곡은 끊지 않고, 다른 곡은 앞 곡을 1초에 걸쳐 거둔다", async () => {
    const s = setup();
    s.player.playBgm("bgm.one");
    s.player.unlock();
    await settle();
    s.player.playBgm("bgm.one");
    await settle();
    expect(s.names()).toEqual(["bgm.one"]);
    s.ctx.currentTime = 5;
    s.player.playBgm("bgm.two");
    await settle();
    expect(s.names()).toEqual(["bgm.one", "bgm.two"]);
    expect(s.started[0]!.stopAt).toBe(6);
  });

  it("읽는 사이에 곡이 바뀌면 마지막 곡만 튼다", async () => {
    const s = setup();
    s.player.unlock();
    s.player.playBgm("bgm.one");
    s.player.playBgm("bgm.two");
    await settle();
    expect(s.names()).toEqual(["bgm.two"]);
  });

  it("가려지면 멈추고 새 소리를 내지 않으며, 돌아오면 이어 간다", async () => {
    const s = setup();
    s.player.unlock();
    await settle();
    s.player.setHidden(true);
    expect(s.ctx.state).toBe("suspended");
    s.player.play("sfx.hit");
    s.player.unlock();
    expect(s.ctx.state).toBe("suspended");
    expect(s.names()).toEqual([]);
    s.player.setHidden(false);
    expect(s.ctx.state).toBe("running");
    s.player.play("sfx.hit");
    expect(s.names()).toEqual(["sfx.hit"]);
  });

  it("만들지 않은 소리는 찾지 않고, 파일이 없거나 읽지 못해도 조용히 넘어간다", async () => {
    const s = setup();
    s.player.unlock();
    s.player.playBgm("bgm.missing");
    await settle();
    s.player.play("sfx.later");
    s.player.play("sfx.gone");
    s.player.play("sfx.unknown");
    await settle();
    expect(s.names()).toEqual([]);
    const asked = s.read.mock.calls.map((c) => c[0]);
    expect(asked).not.toContain("sfx.later");
    expect(asked).not.toContain("bgm.missing");
  });

  it("Web Audio가 없으면 소리 없이 계속한다", () => {
    const player = createAudioPlayer({
      sounds: SOUNDS,
      rules: RULES,
      read: () => Promise.reject(new Error("no")),
      createContext: () => {
        throw new Error("no audio");
      },
    });
    expect(() => {
      player.unlock();
      player.playBgm("bgm.one");
      player.play("sfx.hit");
      player.setHidden(true);
    }).not.toThrow();
  });

  it("전투음이 가득 차도 징글은 울린다", async () => {
    const s = setup();
    s.player.unlock();
    await settle();
    for (let i = 0; i < 12; i++) {
      s.ctx.currentTime = i * 0.07;
      s.player.play("sfx.hit");
    }
    s.player.play("jingle.win");
    expect(s.names().filter((n) => n === "sfx.hit")).toHaveLength(RULES.maxVoices);
    expect(s.names().at(-1)).toBe("jingle.win");
  });
});

describe("효과음의 문", () => {
  it("같은 소리는 60ms 안에 두 번 울리지 않고, 다른 소리는 울린다", () => {
    const one = admit(GATE_OPEN, { id: "x", durationMs: 100 }, 1000, RULES)!;
    expect(admit(one, { id: "x", durationMs: 100 }, 1059, RULES)).toBeNull();
    expect(admit(one, { id: "y", durationMs: 100 }, 1000, RULES)).not.toBeNull();
    expect(admit(one, { id: "x", durationMs: 100 }, 1060, RULES)).not.toBeNull();
  });

  it("동시에 8개를 넘지 않고, 끝난 소리는 자리를 비운다", () => {
    let s: GateState = GATE_OPEN;
    for (let i = 0; i < 8; i++) s = admit(s, { id: `s${i}`, durationMs: 500 }, 0, RULES)!;
    expect(admit(s, { id: "late", durationMs: 500 }, 499, RULES)).toBeNull();
    expect(admit(s, { id: "late", durationMs: 500 }, 500, RULES)).not.toBeNull();
  });

  it("OGG를 못 읽는 브라우저는 m4a를 쓴다", () => {
    expect(audioExtension(() => "probably")).toBe("ogg");
    expect(audioExtension(() => "")).toBe("m4a");
  });
});
