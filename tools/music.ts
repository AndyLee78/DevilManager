/**
 * 받은 곡을 다듬어 듣고 게임에 넣는다(6단계 T88).
 *
 *   pnpm music         tools/music/tracks.json대로 다듬고 듣는 화면 out/music/index.html을 쓴다
 *   pnpm music apply   다듬은 곡을 public/audio에 넣고 목록에 반복 지점과 ready를 적는다
 *
 * 원본은 out/music/에 둔다(저장소에 올리지 않는다). ffmpeg가 있어야 한다.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { BIT_EXACT, ffmpeg, ffmpegLog } from "./ffmpeg";
import { loopIn, planError, seamless, type LoopPlan } from "./music/loop";
import { musicPage } from "./music/page";
import tracks from "./music/tracks.json";

const SRC = "out/music";
const GAME = "public/audio";
const CATALOG = "src/content/data/audio.json";
const RATE = 48_000;
/** 소리 지침 5.1절. */
const LOUDNESS = -18;
const PEAK = -1;

const RAW = ["-f", "f32le", "-ar", String(RATE), "-ac", "2"];

interface Track extends LoopPlan {
  id: string;
  file: string;
}

function level(input: string[], data?: Buffer): { loud: number; peak: number } {
  const log = ffmpegLog([...input, "-af", "ebur128=peak=true", "-f", "null", "-"], data);
  const summary = log.slice(log.lastIndexOf("Summary:"));
  const read = (label: string) => Number(new RegExp(`${label}:\\s+(-?[\\d.]+)`).exec(summary)?.[1]);
  return { loud: read("I"), peak: read("Peak") };
}

function prepare(track: Track): { pcm: Buffer; report: string } {
  const raw = ffmpeg(["-i", join(SRC, track.file), "-vn", ...RAW, "pipe:1"]);
  const all = new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
  const n = all.length / 2;
  const error = planError(track, n / RATE);
  if (error !== undefined) throw new Error(`${track.id}: ${error}`);
  const channels = [0, 1].map((c) =>
    seamless(
      Float32Array.from({ length: n }, (_, i) => all[i * 2 + c]!),
      track,
      RATE,
    ),
  );
  const mix = new Float32Array(channels[0]!.length * 2);
  for (let i = 0; i < channels[0]!.length; i++) {
    mix[i * 2] = channels[0]![i]!;
    mix[i * 2 + 1] = channels[1]![i]!;
  }
  const before = level([...RAW, "-i", "pipe:0"], Buffer.from(mix.buffer));
  // 음량을 맞춘다. 봉우리가 넘치면 누르지 않고 그만큼 더 작게 둔다. 부호화가 키울 몫을 남긴다.
  const gain = 10 ** (Math.min(LOUDNESS - before.loud, PEAK - 0.5 - before.peak) / 20);
  const pcm = Buffer.from(mix.map((v) => v * gain).buffer);
  const { start, end } = loopIn(track);
  return {
    pcm,
    report: `${track.id}: 반복 ${start.toFixed(2)}~${end.toFixed(2)}초(${(end - start).toFixed(1)}초), 원본 ${before.loud} LUFS`,
  };
}

const ogg = (pcm: Buffer) =>
  ffmpeg(
    [...RAW, "-i", "pipe:0", "-c:a", "libvorbis", "-q:a", "5", ...BIT_EXACT, "-f", "ogg", "pipe:1"],
    pcm,
  );

function writeM4a(file: string, pcm: Buffer): void {
  const encode = ["-c:a", "aac", "-b:a", "160k", "-movflags", "+faststart"];
  ffmpeg(["-y", ...RAW, "-i", "pipe:0", ...encode, ...BIT_EXACT, file], pcm);
}

const list: Track[] = Object.entries(tracks).map(([id, t]) => ({ id, ...t }));

function audition(): void {
  const entries = list.map((track) => {
    const { pcm, report } = prepare(track);
    const data = ogg(pcm);
    const m = level(["-i", "pipe:0"], data);
    console.log(
      `${report} → ${m.loud} LUFS, 최대 ${m.peak} dB, ${(data.length / 1e6).toFixed(1)}MB`,
    );
    return { id: track.id, loop: loopIn(track), data: data.toString("base64") };
  });
  writeFileSync(join(SRC, "index.html"), musicPage(entries));
  console.log(`${SRC}/index.html`);
}

function apply(): void {
  const catalog = JSON.parse(readFileSync(CATALOG, "utf8")) as {
    sounds: Record<string, { ready: boolean; loop?: { start: number; end: number } }>;
  };
  mkdirSync(GAME, { recursive: true });
  let bad = 0;
  for (const track of list) {
    const { pcm } = prepare(track);
    writeFileSync(join(GAME, `${track.id}.ogg`), ogg(pcm));
    writeM4a(join(GAME, `${track.id}.m4a`), pcm);
    const { start, end } = loopIn(track);
    const sound = catalog.sounds[track.id]!;
    sound.ready = true;
    sound.loop = { start: Number(start.toFixed(4)), end: Number(end.toFixed(4)) };
    for (const ext of ["ogg", "m4a"]) {
      const m = level(["-i", join(GAME, `${track.id}.${ext}`)]);
      const ok = Math.abs(m.loud - LOUDNESS) <= 1 && m.peak <= PEAK;
      if (!ok) bad += 1;
      console.log(
        `${track.id}.${ext}: ${m.loud} LUFS, 최대 ${m.peak} dB ${ok ? "통과" : "벗어남"}`,
      );
    }
  }
  writeFileSync(CATALOG, `${JSON.stringify(catalog, null, 2)}\n`);
  if (bad > 0) process.exitCode = 1;
}

if (process.argv[2] === "apply") apply();
else audition();
