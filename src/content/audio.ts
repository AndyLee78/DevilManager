import { z } from "zod";
import audioData from "@content/data/audio.json";
import { parseContentFile } from "./schema";

/**
 * 소리 목록(6단계 T86, 소리 지침 2절). 파일은 public/audio/{id}.ogg(또는 .m4a)다.
 * ready가 false면 아직 만들지 않은 소리라 파일을 찾지 않고 조용히 넘어간다.
 */

export type SoundId = keyof typeof audioData.sounds;
export type BgmId = Extract<SoundId, `bgm.${string}`>;
export type JingleId = Extract<SoundId, `jingle.${string}`>;

const soundSchema = z.strictObject({
  channel: z.enum(["music", "sfx", "ui"]),
  ready: z.boolean(),
  /** 배경 곡의 반복부(초). 없으면 곡 전체를 돈다. */
  loop: z
    .strictObject({ start: z.number().nonnegative(), end: z.number().positive() })
    .refine((l) => l.start < l.end)
    .optional(),
});

export const audioSchema = z.strictObject({
  rules: z.strictObject({
    /** 같은 효과음을 다시 울리기까지의 최소 간격. */
    sameGapMs: z.number().positive(),
    /** 동시에 울리는 효과음의 최대 수. */
    maxVoices: z.number().int().positive(),
    /** 곡이 바뀔 때의 교차 페이드. */
    crossfadeMs: z.number().positive(),
    /** 이 배속부터 hit을 진영·단계마다 하나로 묶는다. */
    groupSpeed: z.number().positive(),
  }),
  sounds: z.record(z.string(), soundSchema),
});

export type SoundDef = z.infer<typeof soundSchema>;
export type AudioRules = z.infer<typeof audioSchema>["rules"];

export interface AudioCatalog {
  rules: AudioRules;
  sounds: Record<SoundId, SoundDef>;
}

export function loadAudio(): AudioCatalog {
  return parseContentFile("audio.json", audioSchema, audioData) as AudioCatalog;
}
