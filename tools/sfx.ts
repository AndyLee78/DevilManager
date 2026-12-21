/**
 * 효과음을 합성해 듣고 고르고 게임에 넣는다(6단계 T87).
 *
 *   pnpm sfx           후보 99개를 만들고 듣는 화면 out/sfx/index.html을 쓴다
 *   pnpm sfx apply     tools/sfx/picks.json에서 고른 후보를 public/audio에 넣고 목록의 ready를 켠다
 *   pnpm sfx check     public/audio의 효과음이 소리 지침 5.1절의 규격에 맞는지 잰다
 *
 * OGG로 바꾸고 다시 읽는 데 ffmpeg(libvorbis)를 쓴다. 게임과 테스트는 ffmpeg 없이 돈다.
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { loadAudio } from "@content/audio";
import { loadContent } from "@content/load";
import { isFinished, startBattle, stepRound } from "@engine/battle/simulate";
import { createRng } from "@engine/rng";
import { thinSounds } from "@render/battle/battleSounds";
import { buildRoundTimeline, snapshotUnits } from "@render/battle/timeline";
import { RECIPES, render, SFX_IDS, type SfxId } from "./sfx/recipes";
import { auditionPage, type SampleRound } from "./sfx/page";
import { specError } from "./sfx/spec";
import { measure, RATE, wav } from "./sfx/synth";
import { buildWinrateArmy } from "./winrate";

const OUT = "out/sfx";
const GAME = "public/audio";
const CATALOG = "src/content/data/audio.json";
const PICKS = "tools/sfx/picks.json";
/** 결투와 타격, 이탈이 고루 나오는 한 판. */
const SAMPLE_SEED = 7;

function ffmpeg(args: string[], input: Buffer): Buffer {
  const r = spawnSync("ffmpeg", ["-hide_banner", "-loglevel", "error", ...args], {
    input,
    maxBuffer: 64 * 1024 * 1024,
  });
  if (r.error !== undefined) throw new Error("ffmpeg를 찾을 수 없다. 설치한 뒤 다시 돌린다.");
  if (r.status !== 0) throw new Error(r.stderr.toString());
  return r.stdout;
}

/** 소리 지침 5.1절: OGG Vorbis 품질 5, 모노. 같은 소리는 늘 같은 파일이 되게 한다. */
function ogg(data: Float32Array): Buffer {
  const encode = ["-c:a", "libvorbis", "-q:a", "5", "-map_metadata", "-1"];
  return ffmpeg(
    [
      "-f",
      "wav",
      "-i",
      "pipe:0",
      ...encode,
      "-fflags",
      "+bitexact",
      "-flags:a",
      "+bitexact",
      "-f",
      "ogg",
      "pipe:1",
    ],
    wav(data),
  );
}

function decode(file: Buffer): Float32Array {
  const raw = ffmpeg(
    ["-i", "pipe:0", "-ac", "1", "-ar", String(RATE), "-f", "f32le", "pipe:1"],
    file,
  );
  return new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
}

/** 듣는 화면의 「전투로 듣기」: 실제 엔진으로 한 판을 돌린 소리의 시간표. */
function sampleBattle(): SampleRound[] {
  const content = loadContent();
  const attach = content.balance.general.attachCohesion;
  const a = buildWinrateArmy(content, { tactic: "wedge", ability: 70, cohesion: 60 }, attach);
  const b = buildWinrateArmy(content, { tactic: "bulwark", ability: 68, cohesion: 60 }, attach);
  const session = startBattle({ a, b, recordEvents: true }, content, createRng(SAMPLE_SEED));
  const rounds: SampleRound[] = [];
  const add = (round: number, units: ReturnType<typeof snapshotUnits>) => {
    const events = session.events.filter((e) => e.round === round);
    const tl = buildRoundTimeline(round, events, units);
    const options = {
      groupSpeed: loadAudio().rules.groupSpeed,
      mode: "full" as const,
      spans: tl.highlightSpans,
    };
    const cues = (speed: number) =>
      thinSounds(tl.sounds, { ...options, speed }).map((c) => [Math.round(c.at), c.id] as const);
    rounds.push({ ms: tl.durationMs, all: cues(1), grouped: cues(options.groupSpeed) });
  };
  add(0, snapshotUnits(session.units));
  while (!isFinished(session)) {
    const before = snapshotUnits(session.units);
    stepRound(session, {});
    add(session.round, before);
  }
  return rounds;
}

function audition(): void {
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(OUT, { recursive: true });
  const { rules } = loadAudio();
  const entries = SFX_IDS.map((id) => ({
    id,
    where: RECIPES[id].where,
    takes: RECIPES[id].takes.map((take, i) => ({
      note: take.note,
      data: ogg(render(id, i)).toString("base64"),
    })),
  }));
  const file = join(OUT, "index.html");
  writeFileSync(file, auditionPage(entries, sampleBattle(), rules));
  console.log(`${file}: 소리 ${entries.length}개, 후보 ${entries.length * 3}개`);
}

function apply(): void {
  const picks = JSON.parse(readFileSync(PICKS, "utf8")) as Partial<Record<SfxId, number>>;
  const catalog = JSON.parse(readFileSync(CATALOG, "utf8")) as {
    sounds: Record<string, { ready: boolean }>;
  };
  mkdirSync(GAME, { recursive: true });
  for (const id of SFX_IDS) {
    const take = picks[id];
    const file = join(GAME, `${id}.ogg`);
    catalog.sounds[id]!.ready = take !== undefined;
    if (take !== undefined) writeFileSync(file, ogg(render(id, take)));
    else rmSync(file, { force: true });
  }
  writeFileSync(CATALOG, `${JSON.stringify(catalog, null, 2)}\n`);
  console.log(`고른 소리 ${Object.keys(picks).length}/${SFX_IDS.length}개를 ${GAME}에 넣었다.`);
  check();
}

function check(): void {
  let bad = 0;
  let seen = 0;
  for (const id of SFX_IDS) {
    const file = join(GAME, `${id}.ogg`);
    if (!existsSync(file)) continue;
    seen += 1;
    const m = measure(decode(readFileSync(file)));
    const error = specError(id, m);
    if (error !== undefined) bad += 1;
    console.log(
      `${id.padEnd(22)} ${m.seconds.toFixed(2)}초  앞 ${(m.lead * 1000).toFixed(1)}ms  최대 ${m.peak.toFixed(1)}dB  ${error ?? "통과"}`,
    );
  }
  console.log(`${seen}개 가운데 ${bad}개가 규격을 벗어났다.`);
  if (bad > 0) process.exitCode = 1;
}

const command = process.argv[2];
if (command === "apply") apply();
else if (command === "check") check();
else audition();
