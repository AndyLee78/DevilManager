import { admit, GATE_OPEN, type GateRules, type GateState } from "./soundGate";

/**
 * Web Audio 소리 재생기(6단계 T86, 소리 지침 7절). 라이브러리 없이 쓴다.
 * - 첫 입력(unlock) 전에는 AudioContext를 만들지 않는다. 그때까지 원한 배경 곡만 기억한다.
 * - 화면이 가려지면 멈추고, 돌아오면 이어서 튼다.
 * - 파일이 없거나 읽지 못하면 조용히 넘어간다. 어떤 경우에도 예외를 밖으로 던지지 않는다.
 */

export type AudioChannel = "music" | "sfx" | "ui";
export type AudioVolumes = Record<"master" | AudioChannel, number>;

export interface AudioSound {
  channel: AudioChannel;
  ready: boolean;
  loop?: { start: number; end: number } | undefined;
}

export interface AudioPlayerOptions {
  sounds: Record<string, AudioSound>;
  rules: GateRules & { crossfadeMs: number };
  /** 소리 파일을 읽는다. 없으면 null이거나 거부한다. */
  read: (id: string) => Promise<ArrayBuffer | null>;
  createContext: () => AudioContext;
}

export interface AudioPlayer {
  /** 사용자의 입력 안에서 부른다. 처음이면 재생기를 만들고, 멎어 있으면 깨운다. */
  unlock: () => void;
  setVolumes: (volumes: AudioVolumes) => void;
  /** 배경 곡을 바꾼다. 같은 곡이면 끊지 않는다. null이면 잦아든다. */
  playBgm: (id: string | null) => void;
  /** 효과음이나 징글을 한 번 울린다. */
  play: (id: string) => void;
  /** 화면이 가려졌는지 알린다. */
  setHidden: (hidden: boolean) => void;
}

interface Graph {
  ctx: AudioContext;
  master: GainNode;
  channels: Record<AudioChannel, GainNode>;
}

const CHANNELS: readonly AudioChannel[] = ["music", "sfx", "ui"];

export function createAudioPlayer(options: AudioPlayerOptions): AudioPlayer {
  const { sounds, rules } = options;
  let graph: Graph | null = null;
  let broken = false;
  let hidden = false;
  let volumes: AudioVolumes = { master: 1, music: 1, sfx: 1, ui: 1 };
  let gate: GateState = GATE_OPEN;
  let wanted: string | null = null;
  let current: { id: string; source: AudioBufferSourceNode; gain: GainNode } | null = null;
  /** 짧은 소리만 쌓아 둔다. 배경 곡은 풀면 수십 MB라 틀 때마다 읽는다. */
  const short = new Map<string, AudioBuffer | null>();
  const loading = new Map<string, Promise<AudioBuffer | null>>();

  const decode = async (g: Graph, id: string): Promise<AudioBuffer | null> => {
    try {
      const data = await options.read(id);
      return data === null ? null : await g.ctx.decodeAudioData(data);
    } catch {
      return null;
    }
  };

  const loadShort = (g: Graph, id: string): Promise<AudioBuffer | null> => {
    const running = loading.get(id);
    if (running !== undefined) return running;
    const p = decode(g, id).then((buffer) => {
      short.set(id, buffer);
      return buffer;
    });
    loading.set(id, p);
    return p;
  };

  const applyVolumes = () => {
    if (graph === null) return;
    graph.master.gain.value = volumes.master;
    for (const c of CHANNELS) graph.channels[c].gain.value = volumes[c];
  };

  /** 가려졌으면 멈추고 아니면 깨운다. 브라우저가 거부하면 다음 입력에서 다시 한다. */
  const settle = () => {
    if (graph === null) return;
    const { ctx } = graph;
    if (hidden) void ctx.suspend().catch(() => undefined);
    else if (ctx.state !== "running") void ctx.resume().catch(() => undefined);
  };

  const fadeOut = (g: Graph) => {
    if (current === null) return;
    const { source, gain } = current;
    current = null;
    const now = g.ctx.currentTime;
    const end = now + rules.crossfadeMs / 1000;
    gain.gain.cancelScheduledValues(now);
    gain.gain.setValueAtTime(gain.gain.value, now);
    gain.gain.linearRampToValueAtTime(0, end);
    source.stop(end);
  };

  const syncBgm = () => {
    const g = graph;
    if (g === null || current?.id === wanted) return;
    fadeOut(g);
    const id = wanted;
    const def = id === null ? undefined : sounds[id];
    if (id === null || def?.ready !== true) return;
    void decode(g, id).then((buffer) => {
      // 읽는 동안 다른 곡으로 바뀌었거나 이미 틀었으면 버린다.
      if (buffer === null || wanted !== id || current !== null) return;
      const source = g.ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      if (def.loop !== undefined) {
        source.loopStart = def.loop.start;
        source.loopEnd = def.loop.end;
      }
      const gain = g.ctx.createGain();
      const now = g.ctx.currentTime;
      gain.gain.setValueAtTime(0, now);
      gain.gain.linearRampToValueAtTime(1, now + rules.crossfadeMs / 1000);
      source.connect(gain).connect(g.channels[def.channel]);
      source.start();
      current = { id, source, gain };
    });
  };

  const start = (g: Graph, id: string, channel: AudioChannel, buffer: AudioBuffer) => {
    if (hidden) return;
    // 징글(music)은 효과음의 수에 넣지 않는다. 전투음이 몰려도 승패는 들려야 한다.
    if (channel !== "music") {
      const next = admit(
        gate,
        { id, durationMs: buffer.duration * 1000 },
        g.ctx.currentTime * 1000,
        rules,
      );
      if (next === null) return;
      gate = next;
    }
    const source = g.ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(g.channels[channel]);
    source.start();
  };

  return {
    unlock() {
      if (broken) return;
      if (graph === null) {
        try {
          const ctx = options.createContext();
          const master = ctx.createGain();
          master.connect(ctx.destination);
          const channel = () => {
            const node = ctx.createGain();
            node.connect(master);
            return node;
          };
          graph = { ctx, master, channels: { music: channel(), sfx: channel(), ui: channel() } };
        } catch {
          // Web Audio가 없는 환경. 소리 없이 계속한다.
          broken = true;
          return;
        }
        applyVolumes();
        for (const [id, def] of Object.entries(sounds)) {
          if (def.ready && !id.startsWith("bgm.")) void loadShort(graph, id);
        }
        syncBgm();
      }
      settle();
    },
    setVolumes(next) {
      volumes = next;
      applyVolumes();
    },
    playBgm(id) {
      if (id === wanted) return;
      wanted = id;
      syncBgm();
    },
    play(id) {
      const g = graph;
      const def = sounds[id];
      if (g === null || def?.ready !== true || hidden) return;
      const buffer = short.get(id);
      if (buffer === null) return;
      if (buffer !== undefined) {
        start(g, id, def.channel, buffer);
        return;
      }
      // 아직 읽는 중이다. 효과음은 늦게 울리면 화면과 어긋나므로 버리고, 징글만 기다렸다 울린다.
      if (def.channel === "music") {
        void loadShort(g, id).then((late) => {
          if (late !== null) start(g, id, def.channel, late);
        });
      }
    },
    setHidden(next) {
      hidden = next;
      settle();
    },
  };
}

/** 이 브라우저가 읽을 수 있는 확장자. 소리 지침 5.1절: OGG가 안 되면 같은 이름의 m4a. */
export function audioExtension(
  canPlay: (type: string) => string = (type) => document.createElement("audio").canPlayType(type),
): "ogg" | "m4a" {
  return canPlay('audio/ogg; codecs="vorbis"') === "" ? "m4a" : "ogg";
}
