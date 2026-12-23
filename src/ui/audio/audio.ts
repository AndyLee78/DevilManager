import { useEffect } from "react";
import { loadAudio, type SoundId } from "@content/audio";
import { audioExtension, createAudioPlayer } from "@platform/audio";
import { soundsBetween, soundsForEvent, thinSounds } from "@render/battle/battleSounds";
import { useBattleStore } from "@ui/battle/battleStore";
import { useCampaignStore } from "@ui/campaign/campaignStore";
import { useSettings } from "@ui/theme/settings";
import { bgmFor, campaignSounds, type AudioScene } from "./scene";

/** 재생기를 화면에 잇는다(6단계 T86). 스토어와 입력을 듣고 소리를 부탁할 뿐, 게임 상태는 바꾸지 않는다. */

const catalog = loadAudio();

let extension: string | undefined;

const player = createAudioPlayer({
  sounds: catalog.sounds,
  rules: catalog.rules,
  createContext: () => new AudioContext(),
  read: async (id) => {
    extension ??= audioExtension();
    const res = await fetch(`${import.meta.env.BASE_URL}audio/${id}.${extension}`);
    return res.ok ? res.arrayBuffer() : null;
  },
});

export function playSound(id: SoundId): void {
  player.play(id);
}

/** 장면의 배경 곡을 튼다. */
export function useBgm(scene: AudioScene): void {
  const bgm = bgmFor(scene);
  useEffect(() => {
    player.playBgm(bgm);
  }, [bgm]);
}

function isSoundId(id: string | undefined): id is SoundId {
  return id !== undefined && id in catalog.sounds;
}

/** 앱을 켤 때 한 번 부른다. */
export function initAudio(): void {
  player.setVolumes(useSettings.getState().volumes);
  useSettings.subscribe((s, prev) => {
    if (s.volumes !== prev.volumes) player.setVolumes(s.volumes);
  });

  // 브라우저는 사용자의 입력 안에서만 소리를 허락한다. 단추를 누르는 소리보다 먼저 깨운다.
  const wake = () => {
    player.unlock();
  };
  window.addEventListener("pointerdown", wake, true);
  window.addEventListener("keydown", wake, true);
  player.setHidden(document.hidden);
  document.addEventListener("visibilitychange", () => {
    player.setHidden(document.hidden);
  });

  // 모든 단추. 다른 소리를 낼 단추는 data-sfx에 id를 적는다.
  document.addEventListener(
    "click",
    (e) => {
      const button = e.target instanceof Element ? e.target.closest("button") : null;
      if (button === null || button.disabled) return;
      const own = button.dataset.sfx;
      player.play(isSoundId(own) ? own : "sfx.ui.click");
    },
    true,
  );

  useBattleStore.subscribe((s, prev) => {
    if (s.phase === "finished" && prev.phase !== "finished") {
      const result = s.result();
      if (result === undefined) return;
      const winner = result.winner === s.playerSide ? "a" : "b";
      const end = { t: "end", round: result.endRound, winner, reason: result.reason } as const;
      for (const sound of soundsForEvent(end)) player.play(sound.id);
      return;
    }
    // 새 장면은 시각 0에서 시작하므로, 같은 시간표 안에서 흐른 만큼만 본다.
    if (s.timeline === null || s.timeline !== prev.timeline || s.timeMs <= prev.timeMs) return;
    // 건너뛴 결투의 소리가 한꺼번에 울리지 않게 한다.
    if (s.skips !== prev.skips) return;
    const kept = thinSounds(s.timeline.sounds, {
      speed: s.speed,
      groupSpeed: catalog.rules.groupSpeed,
      mode: s.watchMode,
      spans: s.timeline.highlightSpans,
    });
    for (const cue of soundsBetween(kept, prev.timeMs, s.timeMs)) player.play(cue.id);
  });

  useCampaignStore.subscribe((s, prev) => {
    if (s.error !== null && s.error !== prev.error) player.play("sfx.ui.error");
    if (s.game !== prev.game) {
      for (const id of campaignSounds(prev.game, s.game)) player.play(id);
    }
  });
}
