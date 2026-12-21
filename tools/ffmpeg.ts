import { spawnSync } from "node:child_process";

/** 소리 도구가 쓰는 ffmpeg. 게임과 테스트는 ffmpeg 없이 돈다. */
function run(args: string[], input?: Buffer): { out: Buffer; log: string } {
  const r = spawnSync("ffmpeg", ["-hide_banner", "-nostats", ...args], {
    input,
    maxBuffer: 512 * 1024 * 1024,
  });
  if (r.error !== undefined) throw new Error("ffmpeg를 찾을 수 없다. 설치한 뒤 다시 돌린다.");
  if (r.status !== 0) throw new Error(r.stderr.toString());
  return { out: r.stdout, log: r.stderr.toString() };
}

export function ffmpeg(args: string[], input?: Buffer): Buffer {
  return run(["-loglevel", "error", ...args], input).out;
}

/** 로그까지 필요한 측정(ebur128)에 쓴다. */
export function ffmpegLog(args: string[], input?: Buffer): string {
  return run(args, input).log;
}

/** 같은 소리는 늘 같은 파일이 되게 한다. */
export const BIT_EXACT = ["-map_metadata", "-1", "-fflags", "+bitexact", "-flags:a", "+bitexact"];
