import type { SoundId } from "@content/audio";
import type { BattleEvent, Side } from "@engine/battle/types";
import { parseCell } from "@render/layout";
import { highlightRateAt, type HighlightSpan, type UnitSnapshot } from "./timeline";

/**
 * 전투 이벤트를 효과음으로 바꾸는 표(6단계 T86, 소리 지침 2.2절)와 솎아 내기(7절). 모두 순수 함수다.
 * 엔진은 소리를 모르고, 재생기(src/platform/audio.ts)는 여기서 나온 id만 울린다.
 */

/** start: 장면이 시작할 때, impact: 맞는 순간. */
export interface EventSound {
  id: SoundId;
  when: "start" | "impact";
}

/** 타격의 바탕 소리. 공격한 부대의 병종과 열로 정한다. */
function strikeSound(src: Pick<UnitSnapshot, "troop" | "cell"> | undefined): EventSound {
  if (src?.troop === "cavalry") return { id: "sfx.hit.charge", when: "impact" };
  const row = src === undefined ? "F" : parseCell(src.cell).row;
  if (row === "B") return { id: "sfx.hit.arrow", when: "start" };
  if (row === "M") return { id: "sfx.hit.spell", when: "start" };
  return { id: "sfx.hit.melee", when: "impact" };
}

/**
 * 이벤트 하나가 내는 소리. src는 hit의 공격 부대다. end의 winner는 화면 진영이라 a가 플레이어다.
 * 결투의 주고받기는 여기서 한 번만 나오고, 시간표가 주고받은 수만큼 늘어놓는다.
 */
export function soundsForEvent(
  e: BattleEvent,
  src?: Pick<UnitSnapshot, "troop" | "cell">,
): EventSound[] {
  switch (e.t) {
    case "duel":
      // 「기만」은 겨루지 않아 부딪히는 소리가 없다.
      if (e.deceived !== undefined) {
        return [
          { id: "sfx.power.deception", when: "start" },
          { id: "sfx.duel.draw", when: "impact" },
        ];
      }
      return [
        { id: "sfx.duel.start", when: "start" },
        { id: "sfx.duel.clash", when: "impact" },
        { id: e.result === "draw" ? "sfx.duel.draw" : "sfx.duel.win", when: "impact" },
      ];
    case "phase":
      // 라운드의 첫 단계에서 북 한 번.
      return e.phase === "initiativeFire" ? [{ id: "sfx.round", when: "start" }] : [];
    case "hit": {
      const out = [strikeSound(src)];
      if (e.bypass) out.push({ id: "sfx.hit.bypass", when: "start" });
      if (e.crit) out.push({ id: "sfx.hit.crit", when: "impact" });
      if (e.covered > 0) out.push({ id: "sfx.cover", when: "impact" });
      return out;
    }
    case "heal":
      return [{ id: "sfx.heal", when: "start" }];
    case "gate":
      // 화면에 성문을 쏘는 장면이 없어 소리도 내지 않는다.
      return [];
    case "morale":
      return e.cause === "generalFall" ? [{ id: "sfx.morale.shock", when: "start" }] : [];
    case "out":
      return [{ id: e.cause === "hp" ? "sfx.unit.fall" : "sfx.unit.rout", when: "start" }];
    case "sub":
      return [{ id: "sfx.sub", when: "start" }];
    case "power":
      return [{ id: `sfx.power.${e.power}`, when: "start" }];
    case "end":
      return [{ id: e.winner === "a" ? "jingle.victory" : "jingle.defeat", when: "start" }];
  }
}

/** 시간표 위의 소리 하나. */
export interface SoundCue {
  at: number;
  id: SoundId;
  /** 같은 hit에서 나온 소리의 묶음(진영:단계). 빠른 배속에서 하나로 줄인다. */
  group?: string;
}

export function hitGroup(side: Side | undefined, phase: string): string {
  return `${side ?? "?"}:${phase}`;
}

export interface ThinOptions {
  speed: number;
  groupSpeed: number;
  mode: "full" | "highlight" | "result";
  spans: readonly HighlightSpan[];
}

/**
 * 시간표의 소리를 보는 방식에 맞게 솎는다.
 * 결과만 보기는 전투음이 없고, 하이라이트는 건너뛴 장면의 소리를 빼고, 빠른 배속은 hit을 진영·단계마다 하나로 묶는다.
 */
export function thinSounds(cues: readonly SoundCue[], o: ThinOptions): SoundCue[] {
  if (o.mode === "result") return [];
  const heard =
    o.mode === "highlight" ? cues.filter((c) => highlightRateAt(c.at, o.spans) === 1) : cues;
  if (o.speed < o.groupSpeed) return [...heard];
  const seen = new Set<string>();
  return heard.filter((c) => {
    if (c.group === undefined) return true;
    if (seen.has(c.group)) return false;
    seen.add(c.group);
    return true;
  });
}

/** 시각이 from에서 to로 흐르는 동안 울릴 소리. from은 들고 to는 들지 않아 두 번 울리지 않는다. */
export function soundsBetween(cues: readonly SoundCue[], from: number, to: number): SoundCue[] {
  return cues.filter((c) => c.at >= from && c.at < to);
}
