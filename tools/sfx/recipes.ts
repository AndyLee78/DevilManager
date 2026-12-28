import type { SoundId } from "@content/audio";
import { finish, hashText, Sound, type Level } from "./synth";

/**
 * 효과음 레시피(6단계 T87, 소리 지침 2.2절). 소리마다 후보를 셋 이상 만들고 사람이 듣고 고른다.
 * 비명, 신음, 살을 베는 소리는 만들지 않는다(기획서 24.5절). 쇳소리와 둔탁한 충격뿐이다.
 */

export type SfxId = Extract<SoundId, `sfx.${string}`>;

/** 후보 하나: 무엇이 다른지 적은 한마디와 만드는 법. */
export interface Take {
  note: string;
  make: (s: Sound) => void;
}

export interface Recipe {
  /** 어디서 울리는지. 듣는 화면에 보인다. */
  where: string;
  /** 종이의 길이(초). 남는 꼬리는 잘린다. */
  seconds: number;
  level: Level;
  /** 셋 이상. */
  takes: Take[];
}

/** 크기. 전투음은 크게, 자주 겹치는 소리와 단추 소리는 작게. */
const BIG: Level = { loud: -13, peak: -4 };
const HIT: Level = { loud: -17, peak: -5 };
const SOFT: Level = { loud: -21, peak: -8 };
const UI: Level = { loud: -27, peak: -13 };

/** 종이가 스치는 소리. */
function paper(s: Sound, at: number, n: number, gap: number, gain = 1): void {
  for (let i = 0; i < n; i++) {
    const t = at + i * gap * (0.7 + s.random() * 0.6);
    const f = 2600 + s.random() * 2600;
    s.noise(t, {
      kind: "band",
      f,
      damp: 0.9,
      attack: 0.006,
      decay: 0.022,
      gain: gain * (0.5 + s.random() * 0.5),
    });
  }
}

/** 말발굽 한 번. */
function hoof(s: Sound, at: number, f: number, gain = 1): void {
  s.thump(at, f, f * 0.55, 0.035, gain);
  s.noise(at, { kind: "band", f: f * 5, damp: 0.5, decay: 0.014, gain: gain * 0.5 });
}

function whoosh(s: Sound, at: number, from: number, to: number, seconds: number, gain = 1): void {
  s.noise(at, {
    kind: "band",
    f: from,
    to,
    glide: seconds * 0.5,
    damp: 0.35,
    attack: seconds * 0.3,
    decay: seconds * 0.28,
    gain,
  });
}

export const RECIPES: Record<SfxId, Recipe> = {
  // 첫 후보 셋은 FM 쇳소리였고 사람이 모두 물렸다. 쇠막대의 배음으로 다시 만들었다.
  "sfx.duel.start": {
    where: "결투 시작. 칼을 뽑는다",
    seconds: 1.2,
    level: BIG,
    takes: [
      {
        note: "스르릉. 길게 뽑고 여운이 남는다",
        make: (s) =>
          void s.rub(0, 900, 1500, 0.32).blade(0.27, 1500, 0.3, 0.35, 0.6).room(0.25, 0.3),
      },
      {
        note: "챙. 짧고 빠르게 뽑는다",
        make: (s) =>
          void s.rub(0, 1300, 2300, 0.13).blade(0.1, 2100, 0.16, 0.45, 0.5).room(0.2, 0.2),
      },
      {
        note: "두 사람이 잇달아 뽑는다",
        make: (s) => {
          s.rub(0, 1000, 1700, 0.17, 0.9).blade(0.14, 1650, 0.18, 0.3);
          s.rub(0.26, 750, 1250, 0.2).blade(0.42, 1220, 0.24, 0.35).room(0.25, 0.25);
        },
      },
      {
        note: "칼을 뽑고 낮은 북이 받친다",
        make: (s) => {
          s.rub(0, 850, 1450, 0.24, 0.8).blade(0.2, 1450, 0.2, 0.25);
          s.thump(0.26, 115, 45, 0.22, 1.3).room(0.3, 0.3);
        },
      },
      {
        note: "바람을 가르고 칼을 겨눈다",
        make: (s) => {
          whoosh(s, 0, 600, 3000, 0.24, 1.3);
          s.blade(0.2, 1150, 0.24, 0.35, 0.45).room(0.25, 0.25);
        },
      },
      {
        note: "쇳소리 없이 북과 브라스만",
        make: (s) => {
          s.thump(0, 130, 50, 0.14, 1.1).thump(0.2, 120, 46, 0.22, 1.3);
          s.brass(0.2, 110, 0.36, 0.7).brass(0.2, 165, 0.36, 0.45).room(0.3, 0.3);
        },
      },
    ],
  },
  "sfx.duel.clash": {
    where: "결투에서 한 번씩 주고받을 때",
    seconds: 0.7,
    level: BIG,
    takes: [
      {
        note: "챙. 맑게 울리는 칼",
        make: (s) => {
          s.noise(0, { kind: "high", f: 5000, decay: 0.004, gain: 0.8 });
          s.blade(0, 1250, 0.16, 0.8, 0.75).blade(0.002, 1610, 0.12, 0.5, 0.7).room(0.2, 0.18);
        },
      },
      {
        note: "착. 짧고 마른 칼",
        make: (s) => {
          s.noise(0, { kind: "high", f: 4200, decay: 0.008, gain: 1 });
          s.blade(0, 1700, 0.05, 0.7, 0.8)
            .blade(0, 1130, 0.045, 0.6, 0.8)
            .thump(0, 260, 160, 0.025, 0.6);
        },
      },
      {
        note: "캉. 무거운 칼 두 자루",
        make: (s) => {
          s.noise(0, { kind: "high", f: 3000, decay: 0.008, gain: 0.7 });
          s.blade(0, 610, 0.17, 0.8, 0.8).blade(0.003, 790, 0.14, 0.6, 0.75);
          s.thump(0, 180, 80, 0.06, 1).room(0.2, 0.18);
        },
      },
      {
        note: "부딪히고 날을 긁으며 떨어진다",
        make: (s) => {
          s.noise(0, { kind: "high", f: 4200, decay: 0.006, gain: 0.8 });
          s.blade(0, 1050, 0.09, 0.8, 0.75).rub(0.03, 1500, 900, 0.22, 0.7, 110).room(0.2, 0.16);
        },
      },
      {
        note: "텅. 둔탁한 충격에 쇠가 살짝",
        make: (s) => {
          s.thump(0, 200, 75, 0.08, 1.3).noise(0, {
            kind: "low",
            f: 1700,
            decay: 0.025,
            gain: 0.8,
          });
          s.blade(0, 860, 0.08, 0.4, 0.6);
        },
      },
      {
        note: "채챙. 빠르게 두 번",
        make: (s) => {
          for (const [t, f, g] of [
            [0, 1400, 0.6],
            [0.085, 1080, 0.9],
          ] as const) {
            s.noise(t, { kind: "high", f: 4600, decay: 0.005, gain: g });
            s.blade(t, f, 0.1, g, 0.75).thump(t, 230, 130, 0.03, g * 0.5);
          }
          s.room(0.2, 0.16);
        },
      },
    ],
  },
  "sfx.duel.win": {
    where: "결투에서 승부가 났을 때",
    seconds: 1.1,
    level: BIG,
    takes: [
      {
        note: "브라스 두 음이 올라간다",
        make: (s) => {
          s.brass(0, 220, 0.09, 0.8).brass(0.14, 330, 0.26).brass(0.14, 165, 0.26, 0.6);
          s.thump(0.14, 140, 60, 0.14, 0.8).room(0.3, 0.3);
        },
      },
      {
        note: "큰 쇳소리 하나로 끝낸다",
        make: (s) => {
          s.clang(0, 660, 0.36).thump(0, 160, 55, 0.18, 1.1);
          s.noise(0, { kind: "high", f: 2800, decay: 0.03, gain: 0.6 }).room(0.4, 0.35);
        },
      },
      {
        note: "벨 세 음이 올라간다",
        make: (s) => {
          s.bell(0, 440, 0.2).bell(0.09, 523, 0.2).bell(0.18, 659, 0.36);
          s.thump(0.18, 120, 55, 0.12, 0.6).room(0.3, 0.3);
        },
      },
    ],
  },
  "sfx.duel.draw": {
    where: "결투가 비겼을 때",
    seconds: 1,
    level: BIG,
    takes: [
      {
        note: "같은 음을 두 번. 끝나지 않은 느낌",
        make: (s) => {
          s.brass(0, 196, 0.09, 0.8)
            .brass(0.18, 196, 0.2, 0.8)
            .brass(0.18, 147, 0.2, 0.5)
            .room(0.3, 0.25);
        },
      },
      {
        note: "칼을 맞댄 채 밀려난다",
        make: (s) => {
          s.clang(0, 520, 0.14, 0.7);
          s.noise(0.02, {
            kind: "band",
            f: 3800,
            to: 1100,
            glide: 0.18,
            damp: 0.25,
            attack: 0.02,
            hold: 0.12,
            decay: 0.09,
            gain: 0.8,
          });
          s.room(0.3, 0.2);
        },
      },
      {
        note: "낮은 북 두 번",
        make: (s) => {
          s.thump(0, 130, 62, 0.13)
            .thump(0.2, 118, 56, 0.17, 0.9)
            .clang(0.2, 392, 0.12, 0.25)
            .room(0.3, 0.25);
        },
      },
    ],
  },
  "sfx.round": {
    where: "라운드 시작",
    seconds: 1.1,
    level: BIG,
    takes: [
      {
        note: "깊은 북 한 번",
        make: (s) => {
          s.thump(0, 120, 46, 0.26, 1.2)
            .noise(0, { kind: "low", f: 900, decay: 0.03, gain: 0.7 })
            .room(0.35, 0.3);
        },
      },
      {
        note: "울림이 뚝 끊기는 북(80년대 드럼 머신)",
        make: (s) => {
          s.thump(0, 150, 58, 0.16, 1.1);
          s.noise(0, { kind: "low", f: 1600, attack: 0.002, hold: 0.17, decay: 0.012, gain: 0.4 });
        },
      },
      {
        note: "북에 쇠의 여운을 섞는다",
        make: (s) => {
          s.thump(0, 110, 44, 0.24, 1.2).clang(0, 196, 0.4, 0.35).room(0.35, 0.35);
        },
      },
    ],
  },
  "sfx.hit.melee": {
    where: "전열의 타격. 방패와 칼",
    seconds: 0.4,
    level: HIT,
    takes: [
      {
        note: "둔탁한 방패",
        make: (s) => {
          s.thump(0, 190, 82, 0.06)
            .noise(0, { kind: "low", f: 1500, decay: 0.022, gain: 0.8 })
            .clang(0, 430, 0.05, 0.35);
        },
      },
      {
        note: "쇠가 더 들린다",
        make: (s) => {
          s.thump(0, 170, 90, 0.045, 0.7)
            .clang(0, 720, 0.07, 0.7)
            .noise(0, { kind: "high", f: 2600, decay: 0.01, gain: 0.4 });
        },
      },
      {
        note: "나무 방패를 때린다",
        make: (s) => {
          s.fm(0, {
            f: 260,
            to: 170,
            glide: 0.02,
            ratio: 1.6,
            index: 2,
            bright: 0.012,
            decay: 0.05,
          });
          s.noise(0, { kind: "band", f: 800, damp: 0.4, decay: 0.028, gain: 0.8 });
        },
      },
    ],
  },
  "sfx.hit.arrow": {
    where: "후열의 사격. 화살이 떠날 때",
    seconds: 0.5,
    level: HIT,
    takes: [
      {
        note: "시위 소리와 짧은 바람",
        make: (s) => {
          s.fm(0, {
            f: 300,
            to: 175,
            glide: 0.02,
            ratio: 2.01,
            index: 2.2,
            bright: 0.02,
            decay: 0.05,
            gain: 0.8,
          });
          whoosh(s, 0.01, 4200, 1300, 0.24, 1.1);
        },
      },
      {
        note: "바람이 중심. 여럿이 쏜다",
        make: (s) => {
          for (const t of [0, 0.03, 0.055]) {
            s.fm(t, {
              f: 260 + t * 900,
              to: 160,
              glide: 0.02,
              ratio: 2,
              index: 1.6,
              bright: 0.015,
              decay: 0.03,
              gain: 0.35,
            });
            whoosh(s, t, 3600 + t * 9000, 1500, 0.26, 0.8);
          }
        },
      },
      {
        note: "시위가 튕기는 소리가 중심",
        make: (s) => {
          s.fm(0, {
            f: 420,
            to: 210,
            glide: 0.015,
            ratio: 3.01,
            index: 2.6,
            bright: 0.025,
            decay: 0.075,
            vibrato: [0.03, 34],
          });
          whoosh(s, 0.015, 5200, 2400, 0.16, 0.5);
        },
      },
    ],
  },
  "sfx.hit.bypass": {
    where: "앞줄을 넘겨 쏜 화살. 사격음 위에 겹친다",
    seconds: 0.6,
    level: SOFT,
    takes: [
      {
        note: "높이 떴다가 내려온다",
        make: (s) => {
          whoosh(s, 0, 1500, 5200, 0.24, 0.9);
          whoosh(s, 0.16, 5200, 1400, 0.26, 0.8);
        },
      },
      {
        note: "휘파람처럼 가늘다",
        make: (s) => {
          s.noise(0, {
            kind: "band",
            f: 3400,
            to: 1700,
            glide: 0.2,
            damp: 0.06,
            attack: 0.08,
            hold: 0.08,
            decay: 0.08,
          });
        },
      },
      {
        note: "낮고 넓은 바람",
        make: (s) => {
          whoosh(s, 0, 700, 2300, 0.38, 1);
        },
      },
    ],
  },
  "sfx.hit.charge": {
    where: "기병의 돌격이 부딪힐 때",
    seconds: 0.7,
    level: { loud: -15, peak: -4 },
    takes: [
      {
        note: "부딪히고 말발굽이 지나간다",
        make: (s) => {
          s.thump(0, 170, 58, 0.1, 1.2).noise(0, { kind: "low", f: 1800, decay: 0.035, gain: 0.8 });
          [0.09, 0.15, 0.24, 0.3].forEach((t, i) => hoof(s, t, 210 - i * 8, 0.5 - i * 0.08));
        },
      },
      {
        note: "묵직한 충돌 하나",
        make: (s) => {
          s.thump(0, 150, 46, 0.16, 1.3).clang(0, 330, 0.1, 0.4);
          s.noise(0, { kind: "low", f: 1200, decay: 0.06, gain: 0.9 }).room(0.25, 0.15);
        },
      },
      {
        note: "빠른 말발굽이 중심",
        make: (s) => {
          s.thump(0, 180, 70, 0.07);
          [0, 0.055, 0.11, 0.2, 0.255, 0.31].forEach((t, i) =>
            hoof(s, t, 250 - (i % 3) * 25, 0.75 - i * 0.09),
          );
        },
      },
    ],
  },
  "sfx.hit.spell": {
    where: "중열 사제대의 공격",
    seconds: 0.7,
    level: HIT,
    takes: [
      { note: "짧은 벨", make: (s) => void s.bell(0, 1046, 0.13).room(0.25, 0.2) },
      {
        note: "어긋난 두 벨. 마도의 느낌",
        make: (s) => void s.bell(0, 880, 0.12, 0.7).bell(0.03, 1245, 0.14, 0.7).room(0.25, 0.2),
      },
      {
        note: "아래로 떨어지는 빛",
        make: (s) => {
          s.fm(0, {
            f: 1900,
            to: 620,
            glide: 0.06,
            ratio: 2.5,
            index: 2,
            bright: 0.08,
            decay: 0.12,
          }).room(0.3, 0.2);
        },
      },
    ],
  },
  "sfx.hit.crit": {
    where: "치명타. 타격음 위에 겹친다",
    seconds: 0.5,
    level: HIT,
    takes: [
      {
        note: "날카로운 쇳소리",
        make: (s) => {
          s.noise(0, { kind: "high", f: 5000, decay: 0.014, gain: 0.9 }).clang(0, 1760, 0.12);
        },
      },
      {
        note: "깊은 충격을 더한다",
        make: (s) => {
          s.thump(0, 240, 60, 0.1, 1.2)
            .clang(0, 1320, 0.08, 0.6)
            .noise(0, { kind: "high", f: 4200, decay: 0.012, gain: 0.6 });
        },
      },
      {
        note: "번쩍 갈라지는 두 겹",
        make: (s) => {
          s.clang(0, 1480, 0.07, 0.8)
            .clang(0.04, 2100, 0.12, 0.8)
            .noise(0.04, { kind: "high", f: 5600, decay: 0.02, gain: 0.7 });
        },
      },
    ],
  },
  "sfx.cover": {
    where: "앞의 부대가 막아 줬을 때. 타격음 위에 겹친다",
    seconds: 0.4,
    level: SOFT,
    takes: [
      {
        note: "팅. 작은 방패",
        make: (s) => void s.clang(0, 1050, 0.07).thump(0, 220, 150, 0.03, 0.4),
      },
      { note: "텅. 큰 방패", make: (s) => void s.clang(0, 540, 0.1).thump(0, 180, 110, 0.05, 0.6) },
      {
        note: "튕겨 낸다",
        make: (s) => {
          s.fm(0, {
            f: 900,
            to: 1700,
            glide: 0.05,
            ratio: 1.41,
            index: 2,
            bright: 0.05,
            decay: 0.08,
          });
          s.noise(0, { kind: "high", f: 4000, decay: 0.008, gain: 0.5 });
        },
      },
    ],
  },
  "sfx.heal": {
    where: "사제대의 회복",
    seconds: 1.1,
    level: SOFT,
    takes: [
      {
        note: "네 음이 부드럽게 올라간다",
        make: (s) => {
          [440, 523, 659, 880].forEach((f, i) => s.bell(i * 0.06, f, 0.22, 0.8));
          s.room(0.35, 0.3);
        },
      },
      {
        note: "빠르고 높은 다섯 음",
        make: (s) => {
          [587, 698, 880, 1046, 1397].forEach((f, i) => s.bell(i * 0.038, f, 0.16, 0.7));
          s.room(0.35, 0.3);
        },
      },
      {
        note: "두 음이 겹쳐 부푼다",
        make: (s) => {
          for (const [f, t] of [
            [330, 0],
            [494, 0.05],
          ] as const) {
            s.fm(t, {
              f,
              ratio: 2,
              index: 0.9,
              bright: 0.2,
              attack: 0.09,
              decay: 0.24,
              vibrato: [0.004, 6],
            });
          }
          s.room(0.4, 0.3);
        },
      },
    ],
  },
  "sfx.morale.shock": {
    where: "장군이 쓰러져 사기가 꺾일 때",
    seconds: 1.5,
    level: BIG,
    takes: [
      {
        note: "낮은 뿔나팔이 처진다",
        make: (s) => {
          for (const f of [98, 98.7]) {
            s.fm(0, {
              f: f * 1.06,
              to: f * 0.89,
              glide: 0.45,
              ratio: 1,
              index: 2.6,
              feedback: 0.6,
              bright: 0.3,
              attack: 0.07,
              hold: 0.42,
              decay: 0.16,
              gain: 0.6,
            });
          }
          s.room(0.35, 0.35);
        },
      },
      {
        note: "뿔나팔 두 번",
        make: (s) => {
          s.brass(0, 110, 0.18).brass(0.3, 92, 0.42).brass(0.3, 138, 0.42, 0.4).room(0.35, 0.35);
        },
      },
      {
        note: "북이 울리고 낮은 음이 남는다",
        make: (s) => {
          s.thump(0, 120, 42, 0.26, 1.3)
            .brass(0.05, 73, 0.5, 0.8)
            .clang(0, 147, 0.4, 0.3)
            .room(0.35, 0.35);
        },
      },
    ],
  },
  "sfx.unit.fall": {
    where: "부대가 무너질 때(체력 0)",
    seconds: 1,
    level: { loud: -15, peak: -4 },
    takes: [
      {
        note: "쿵 하고 쇠붙이가 흩어진다",
        make: (s) => {
          s.thump(0, 140, 45, 0.16, 1.2).noise(0, { kind: "low", f: 900, decay: 0.09, gain: 0.9 });
          [0.08, 0.15, 0.2, 0.29].forEach((t, i) =>
            s.clang(t, 500 + s.random() * 700, 0.05, 0.4 - i * 0.07),
          );
        },
      },
      {
        note: "모래처럼 무너져 내린다",
        make: (s) => {
          s.thump(0, 110, 44, 0.14);
          s.noise(0, {
            kind: "low",
            f: 2200,
            to: 260,
            glide: 0.16,
            attack: 0.01,
            hold: 0.1,
            decay: 0.12,
            gain: 1.2,
          });
        },
      },
      {
        note: "깃대가 부러지고 쓰러진다",
        make: (s) => {
          s.noise(0, { kind: "band", f: 1500, damp: 0.4, decay: 0.014, gain: 1.2 });
          s.fm(0, {
            f: 520,
            to: 240,
            glide: 0.02,
            ratio: 1.7,
            index: 2.4,
            bright: 0.02,
            decay: 0.03,
          });
          s.thump(0.16, 130, 46, 0.15, 1.2).noise(0.16, {
            kind: "low",
            f: 1000,
            decay: 0.07,
            gain: 0.8,
          });
        },
      },
    ],
  },
  "sfx.unit.rout": {
    where: "부대가 달아날 때(사기 0)",
    seconds: 1.1,
    level: HIT,
    takes: [
      {
        note: "흩어지는 발소리가 멀어진다",
        make: (s) => {
          for (let i = 0; i < 12; i++) {
            const f = 150 + s.random() * 90;
            const g = 0.9 * Math.exp(-i / 6);
            s.thump(i * 0.058 + s.random() * 0.02, f, f * 0.6, 0.025, g);
            s.noise(i * 0.058, { kind: "low", f: 1100, decay: 0.018, gain: g * 0.6 });
          }
        },
      },
      {
        note: "무기를 버리고 달아난다",
        make: (s) => {
          s.clang(0, 620, 0.08, 0.7).clang(0.07, 860, 0.06, 0.4);
          for (let i = 0; i < 8; i++)
            s.thump(0.12 + i * 0.07, 170, 95, 0.028, 0.8 * Math.exp(-i / 4));
        },
      },
      {
        note: "짧은 뿔나팔이 꺾이고 발소리",
        make: (s) => {
          s.fm(0, {
            f: 220,
            to: 130,
            glide: 0.12,
            ratio: 1,
            index: 2,
            feedback: 0.4,
            attack: 0.02,
            hold: 0.08,
            decay: 0.09,
            gain: 0.7,
          });
          for (let i = 0; i < 7; i++)
            s.thump(0.16 + i * 0.07, 165, 95, 0.026, 0.7 * Math.exp(-i / 4));
        },
      },
    ],
  },
  "sfx.sub": {
    where: "예비대 교체",
    seconds: 0.8,
    level: { loud: -15, peak: -4 },
    takes: [
      {
        note: "북 두 번",
        make: (s) =>
          void s.thump(0, 160, 78, 0.09).thump(0.15, 190, 88, 0.12, 1.1).room(0.25, 0.18),
      },
      {
        note: "북 두 번에 짧은 브라스",
        make: (s) =>
          void s
            .thump(0, 150, 75, 0.09)
            .thump(0.15, 150, 75, 0.11)
            .brass(0.15, 196, 0.1, 0.5)
            .room(0.25, 0.2),
      },
      {
        note: "작은북으로 또르륵",
        make: (s) => {
          [0, 0.045, 0.09, 0.18].forEach((t, i) => {
            s.thump(t, 230, 150, 0.03, i === 3 ? 1.1 : 0.6);
            s.noise(t, {
              kind: "band",
              f: 2300,
              damp: 0.8,
              decay: i === 3 ? 0.06 : 0.018,
              gain: i === 3 ? 0.8 : 0.5,
            });
          });
        },
      },
    ],
  },
  // 권능 넷(T122). 목소리는 쓰지 않는다. 외침도 뿔나팔과 북이다.
  "sfx.power.dreadCry": {
    where: "권능 「공포의 외침」. 레인 하나의 적이 떤다",
    seconds: 1.4,
    level: BIG,
    takes: [
      {
        note: "낮은 뿔나팔이 땅을 울린다",
        make: (s) => {
          s.thump(0, 95, 34, 0.3, 1.2).brass(0.02, 65, 0.55).brass(0.02, 69, 0.55, 0.7);
          s.room(0.4, 0.4);
        },
      },
      {
        note: "큰북 셋이 빨라진다",
        make: (s) => {
          for (const [t, g] of [
            [0, 0.8],
            [0.24, 0.9],
            [0.4, 1.3],
          ] as const)
            s.thump(t, 110, 38, 0.2, g);
          s.room(0.4, 0.4);
        },
      },
      {
        note: "바람이 휩쓸고 북이 때린다",
        make: (s) => {
          s.thump(0, 70, 45, 0.12, 0.5);
          whoosh(s, 0, 300, 1500, 0.4);
          s.thump(0.3, 120, 36, 0.3, 1.3).clang(0.3, 98, 0.35, 0.4).room(0.35, 0.35);
        },
      },
    ],
  },
  "sfx.power.bloodPact": {
    where: "권능 「핏빛 계약」. 아군 부대 하나가 낫는다",
    seconds: 1.3,
    level: HIT,
    takes: [
      {
        note: "심장이 두 번 뛰고 낮은 벨이 오른다",
        make: (s) => {
          s.thump(0, 80, 42, 0.09, 1).thump(0.17, 74, 40, 0.11, 0.8);
          s.bell(0.32, 196, 0.3, 0.6).bell(0.44, 233, 0.35, 0.6).room(0.35, 0.3);
        },
      },
      {
        note: "어두운 두 음이 부푼다",
        make: (s) => {
          for (const f of [147, 175])
            s.fm(0, { f, ratio: 2, index: 1.2, attack: 0.25, hold: 0.2, decay: 0.2, gain: 0.6 });
          s.thump(0, 90, 45, 0.1, 0.7).room(0.35, 0.3);
        },
      },
      {
        note: "인장을 찍고 벨이 남는다",
        make: (s) => void s.thump(0, 170, 60, 0.07, 1.1).bell(0.06, 220, 0.4, 0.8).room(0.3, 0.3),
      },
    ],
  },
  "sfx.power.shadowVeil": {
    where: "권능 「그림자 장막」. 적 후열이 어둠에 덮인다",
    seconds: 1.4,
    level: HIT,
    takes: [
      {
        note: "큰 천이 내려앉는다",
        make: (s) => {
          s.thump(0, 70, 40, 0.16, 0.5);
          whoosh(s, 0, 1800, 220, 0.7);
          whoosh(s, 0.12, 900, 160, 0.6, 0.8);
        },
      },
      {
        note: "낮은 숨과 어긋난 두 음",
        make: (s) => {
          whoosh(s, 0, 700, 180, 0.8);
          for (const f of [110, 116.5])
            s.fm(0, {
              f,
              to: f * 0.8,
              glide: 0.5,
              index: 0.8,
              attack: 0.1,
              hold: 0.3,
              decay: 0.2,
              gain: 0.35,
            });
        },
      },
      {
        note: "먼 종이 꺼진다",
        make: (s) => {
          s.bell(0, 165, 0.4, 0.8).bell(0.1, 156, 0.4, 0.6);
          whoosh(s, 0.05, 1200, 200, 0.6, 0.7);
          s.room(0.4, 0.4);
        },
      },
    ],
  },
  "sfx.power.dominion": {
    where: "권능 「군림」. 아군 모두의 사기가 오른다",
    seconds: 1.4,
    level: BIG,
    takes: [
      {
        note: "브라스 셋이 쌓인다",
        make: (s) => {
          s.thump(0, 110, 45, 0.2, 1);
          s.brass(0, 110, 0.7, 0.7).brass(0.14, 165, 0.56, 0.6).brass(0.28, 220, 0.42, 0.6);
          s.room(0.35, 0.35);
        },
      },
      {
        note: "북 두 번과 브라스 화음",
        make: (s) => {
          s.thump(0, 120, 48, 0.12, 0.9).thump(0.18, 120, 44, 0.2, 1.2);
          for (const f of [131, 165, 196]) s.brass(0.18, f, 0.5, 0.5);
          s.room(0.35, 0.35);
        },
      },
      {
        note: "큰 종 하나",
        make: (s) =>
          void s
            .thump(0, 100, 45, 0.2, 0.8)
            .bell(0, 147, 0.5)
            .bell(0, 220, 0.4, 0.5)
            .room(0.4, 0.4),
      },
    ],
  },
  // 출신 권능 넷(T126).
  "sfx.power.fireRain": {
    where: "권능 「불비」. 아군 후열의 화살에 불이 붙는다",
    seconds: 1.4,
    level: HIT,
    takes: [
      {
        note: "불이 확 붙고 불똥이 튄다",
        make: (s) => {
          s.thump(0, 90, 48, 0.12, 0.7);
          whoosh(s, 0, 300, 2200, 0.5, 1.1);
          for (let i = 0; i < 7; i += 1)
            s.noise(0.3 + i * 0.09, { kind: "high", f: 3200, decay: 0.012, gain: 0.35 });
          s.room(0.25, 0.25);
        },
      },
      {
        note: "불화살 셋이 잇따라 오른다",
        make: (s) => {
          for (const t of [0, 0.16, 0.32]) whoosh(s, t, 500, 2600, 0.36, 0.9);
          s.thump(0, 80, 45, 0.1, 0.6).room(0.3, 0.3);
        },
      },
      {
        note: "낮게 타오르는 불",
        make: (s) => {
          whoosh(s, 0, 200, 700, 0.9, 1.2);
          s.thump(0, 70, 40, 0.2, 0.8).room(0.3, 0.3);
        },
      },
    ],
  },
  "sfx.power.ironWall": {
    where: "권능 「철벽」. 아군 전열 앞에 벽이 선다",
    seconds: 1.3,
    level: HIT,
    takes: [
      {
        note: "돌벽 셋이 쌓이고 쇠가 울린다",
        make: (s) => {
          for (const [t, g] of [
            [0, 0.8],
            [0.13, 0.9],
            [0.26, 1.2],
          ] as const)
            s.thump(t, 130, 60, 0.08, g);
          s.clang(0.26, 180, 0.35, 0.5).room(0.3, 0.3);
        },
      },
      {
        note: "큰 방패를 땅에 박는다",
        make: (s) => void s.thump(0, 150, 55, 0.14, 1.2).clang(0, 240, 0.25, 0.6).room(0.35, 0.3),
      },
      {
        note: "성문이 닫힌다",
        make: (s) => void s.rub(0, 120, 80, 0.3, 0.6).thump(0.3, 110, 42, 0.2, 1.3).room(0.4, 0.35),
      },
    ],
  },
  "sfx.power.deception": {
    where: "권능 「기만」. 결투에 나선 것은 허상이다",
    seconds: 1.4,
    level: HIT,
    takes: [
      {
        note: "어긋난 벨 둘과 거꾸로 부는 숨",
        make: (s) => {
          s.bell(0, 311, 0.35, 0.6).bell(0.07, 330, 0.35, 0.5);
          whoosh(s, 0.1, 1600, 400, 0.6, 0.6);
          s.room(0.45, 0.4);
        },
      },
      {
        note: "흔들리며 내려앉는 음",
        make: (s) => {
          for (const f of [392, 401])
            s.fm(0, {
              f,
              to: f * 0.7,
              glide: 0.4,
              index: 1,
              attack: 0.05,
              hold: 0.2,
              decay: 0.25,
              gain: 0.4,
            });
          s.room(0.4, 0.4);
        },
      },
      {
        note: "천이 스치고 사라진다",
        make: (s) => {
          whoosh(s, 0, 900, 2400, 0.3, 0.8);
          whoosh(s, 0.22, 2400, 500, 0.5, 0.6);
          s.bell(0.25, 262, 0.3, 0.3).room(0.4, 0.4);
        },
      },
    ],
  },
  "sfx.power.gale": {
    where: "권능 「질풍」. 측면의 전열이 바람을 타고 돌격한다",
    seconds: 1.4,
    level: HIT,
    takes: [
      {
        note: "돌풍과 빨라지는 말발굽",
        make: (s) => {
          whoosh(s, 0, 500, 1900, 0.7, 1.1);
          [0, 0.16, 0.29, 0.4, 0.49].forEach((t, i) => s.thump(t, 140, 70, 0.04, 0.5 + i * 0.12));
          s.room(0.2, 0.25);
        },
      },
      {
        note: "바람 두 줄기가 지나간다",
        make: (s) => {
          whoosh(s, 0, 700, 2600, 0.45, 1);
          whoosh(s, 0.25, 500, 1700, 0.6, 0.9);
          s.thump(0, 80, 50, 0.08, 0.5);
        },
      },
      {
        note: "높은 휘파람 같은 바람",
        make: (s) => {
          whoosh(s, 0, 1200, 3200, 0.7, 0.9);
          s.thump(0, 100, 55, 0.1, 0.7).room(0.25, 0.3);
        },
      },
    ],
  },
  "sfx.forge.start": {
    where: "공방에서 장비를 벼리기 시작할 때",
    seconds: 1.1,
    level: SOFT,
    takes: [
      {
        note: "풀무가 한 번 불고 망치가 한 번 친다",
        make: (s) => {
          s.thump(0, 120, 70, 0.04, 0.5);
          whoosh(s, 0, 300, 900, 0.4, 0.8);
          s.thump(0.46, 190, 80, 0.05, 1).clang(0.46, 620, 0.22, 0.8).room(0.25, 0.2);
        },
      },
      {
        note: "망치 두 번",
        make: (s) => {
          for (const [t, g] of [
            [0, 1],
            [0.3, 0.8],
          ] as const)
            s.thump(t, 190, 80, 0.05, g).clang(t, 640, 0.18, g * 0.8);
          s.room(0.25, 0.2);
        },
      },
      {
        note: "불이 붙고 쇠를 얹는다",
        make: (s) => {
          s.thump(0, 140, 60, 0.06, 0.6);
          whoosh(s, 0, 500, 1600, 0.3, 0.7);
          s.clang(0.34, 420, 0.25, 0.7).room(0.25, 0.2);
        },
      },
    ],
  },
  "sfx.forge.done": {
    where: "벼리던 장비가 끝났을 때. 계절이 바뀐다",
    seconds: 1.4,
    level: SOFT,
    takes: [
      {
        note: "망치 두 번 뒤 맑은 쇠의 여운",
        make: (s) => {
          s.thump(0, 190, 80, 0.05, 0.8).clang(0, 640, 0.12, 0.7);
          s.thump(0.2, 190, 80, 0.05, 0.9).clang(0.2, 660, 0.12, 0.8);
          s.blade(0.44, 1100, 0.4, 0.4, 0.7).room(0.3, 0.25);
        },
      },
      {
        note: "뜨거운 쇠를 물에 담근다",
        make: (s) => {
          s.thump(0, 160, 80, 0.05, 0.7);
          whoosh(s, 0.02, 5200, 1800, 0.7, 0.9);
          s.clang(0.6, 700, 0.3, 0.6).room(0.3, 0.2);
        },
      },
      {
        note: "모루 한 번과 낮은 벨",
        make: (s) =>
          void s
            .thump(0, 190, 80, 0.05, 0.9)
            .clang(0, 620, 0.2, 0.8)
            .bell(0.18, 440, 0.4, 0.5)
            .room(0.3, 0.25),
      },
    ],
  },
  "sfx.deploy.pick": {
    where: "배치에서 부대를 집을 때",
    seconds: 0.25,
    level: SOFT,
    takes: [
      {
        note: "나무 말을 집는다",
        make: (s) =>
          void s.fm(0, {
            f: 420,
            to: 620,
            glide: 0.02,
            ratio: 1.5,
            index: 1.2,
            bright: 0.012,
            decay: 0.03,
          }),
      },
      {
        note: "쇠 말을 집는다",
        make: (s) =>
          void s.clang(0, 980, 0.035).noise(0, { kind: "high", f: 3500, decay: 0.006, gain: 0.3 }),
      },
      { note: "가볍게 스친다", make: (s) => whoosh(s, 0, 1400, 3200, 0.09) },
    ],
  },
  "sfx.deploy.drop": {
    where: "배치에서 부대를 놓을 때",
    seconds: 0.3,
    level: SOFT,
    takes: [
      {
        note: "나무판에 탁",
        make: (s) =>
          void s
            .thump(0, 260, 150, 0.035)
            .noise(0, { kind: "band", f: 1300, damp: 0.5, decay: 0.012, gain: 0.7 }),
      },
      {
        note: "묵직하게 툭",
        make: (s) =>
          void s
            .thump(0, 170, 85, 0.06)
            .noise(0, { kind: "low", f: 1000, decay: 0.015, gain: 0.6 }),
      },
      {
        note: "쇠 말을 내려놓는다",
        make: (s) => void s.thump(0, 210, 130, 0.03, 0.8).clang(0, 760, 0.045, 0.5),
      },
    ],
  },
  "sfx.deploy.overlap": {
    where: "연습 배치에서 결투할 칸이 생겼을 때",
    seconds: 0.5,
    level: SOFT,
    takes: [
      {
        note: "칼이 살짝 맞닿는다",
        make: (s) => void s.clang(0, 920, 0.09).clang(0.05, 1130, 0.1, 0.7),
      },
      {
        note: "낮은 두 음의 경고",
        make: (s) => void s.bell(0, 330, 0.1).bell(0.08, 349, 0.14).room(0.2, 0.15),
      },
      {
        note: "놓는 소리에 쇳소리를 얹는다",
        make: (s) => void s.thump(0, 200, 110, 0.04).clang(0.02, 1240, 0.1, 0.7),
      },
    ],
  },
  "sfx.decision": {
    where: "큰 결정 1회를 쓸 때. 도장",
    seconds: 0.6,
    level: { loud: -18, peak: -6 },
    takes: [
      {
        note: "도장을 쾅",
        make: (s) => {
          s.thump(0, 150, 62, 0.08, 1.2).noise(0, { kind: "low", f: 1400, decay: 0.02, gain: 0.7 });
          paper(s, 0.06, 3, 0.03, 0.25);
        },
      },
      {
        note: "밀랍 봉인을 누른다",
        make: (s) => {
          s.thump(0, 120, 60, 0.11).noise(0.01, {
            kind: "low",
            f: 600,
            attack: 0.02,
            hold: 0.05,
            decay: 0.05,
            gain: 0.6,
          });
        },
      },
      {
        note: "도장 뒤에 낮은 종",
        make: (s) => {
          s.thump(0, 150, 66, 0.07).bell(0.02, 220, 0.24, 0.45).room(0.2, 0.2);
        },
      },
    ],
  },
  "sfx.scout.depart": {
    where: "정찰대가 떠날 때",
    seconds: 1,
    level: SOFT,
    takes: [
      {
        note: "말 한 마리가 달려 나간다",
        make: (s) => {
          for (let i = 0; i < 9; i++)
            hoof(s, i * 0.085 + (i % 3 === 2 ? 0.02 : 0), 230 - (i % 3) * 20, Math.exp(-i / 5));
        },
      },
      {
        note: "망토가 펄럭이고 사라진다",
        make: (s) => {
          whoosh(s, 0, 500, 1900, 0.2, 1);
          whoosh(s, 0.16, 1700, 600, 0.36, 0.7);
        },
      },
      {
        note: "문이 열리고 발굽 소리",
        make: (s) => {
          s.thump(0, 140, 80, 0.06, 0.9).clang(0.03, 420, 0.05, 0.3);
          for (let i = 0; i < 6; i++)
            hoof(s, 0.18 + i * 0.09, 220 - (i % 2) * 25, 0.8 * Math.exp(-i / 4));
        },
      },
    ],
  },
  "sfx.report.arrive": {
    where: "정찰 리포트가 도착했을 때",
    seconds: 0.9,
    level: SOFT,
    takes: [
      {
        note: "두루마리를 펴고 벨 하나",
        make: (s) => {
          paper(s, 0, 6, 0.035, 0.8);
          s.bell(0.2, 784, 0.2, 0.6).room(0.2, 0.2);
        },
      },
      {
        note: "탁자에 놓는다",
        make: (s) => {
          s.thump(0, 200, 110, 0.04).noise(0, {
            kind: "band",
            f: 1800,
            damp: 0.8,
            decay: 0.03,
            gain: 0.7,
          });
          paper(s, 0.08, 5, 0.04, 0.6);
        },
      },
      {
        note: "벨 두 음이 먼저 알린다",
        make: (s) => {
          s.bell(0, 659, 0.14, 0.7).bell(0.09, 880, 0.2, 0.7);
          paper(s, 0.16, 4, 0.04, 0.4);
          s.room(0.2, 0.2);
        },
      },
    ],
  },
  "sfx.news": {
    where: "새 소식이 들어왔을 때",
    seconds: 0.5,
    level: { loud: -25, peak: -11 },
    takes: [
      { note: "양피지 한 장", make: (s) => paper(s, 0, 5, 0.032) },
      { note: "빠르게 넘긴다", make: (s) => whoosh(s, 0, 1800, 4800, 0.13) },
      {
        note: "깃펜으로 긋는다",
        make: (s) => {
          for (const t of [0, 0.09, 0.15]) {
            s.noise(t, {
              kind: "band",
              f: 4200,
              to: 3000,
              damp: 0.3,
              attack: 0.012,
              hold: 0.025,
              decay: 0.014,
              gain: 0.8,
            });
          }
        },
      },
    ],
  },
  "sfx.coin": {
    where: "계절 끝에 수입을 정산할 때",
    seconds: 0.8,
    level: SOFT,
    takes: [
      {
        note: "동전 몇 닢",
        make: (s) => {
          [0, 0.06, 0.1, 0.18].forEach((t) =>
            s.clang(t, 1900 + s.random() * 900, 0.07, 0.6 + s.random() * 0.3),
          );
        },
      },
      {
        note: "주머니를 내려놓는다",
        make: (s) => {
          s.thump(0, 160, 90, 0.05, 0.9);
          for (let i = 0; i < 7; i++)
            s.clang(0.01 + i * 0.022, 1500 + s.random() * 1200, 0.035, 0.45 * Math.exp(-i / 5));
        },
      },
      {
        note: "맑은 두 닢",
        make: (s) => void s.bell(0, 1568, 0.1).bell(0.07, 2093, 0.2).room(0.2, 0.15),
      },
    ],
  },
  "sfx.march": {
    where: "원정이 한 주 나아갈 때",
    seconds: 1.1,
    level: { loud: -19, peak: -6 },
    takes: [
      {
        note: "발맞춘 네 걸음",
        make: (s) => {
          for (let i = 0; i < 4; i++) {
            s.thump(i * 0.19, i % 2 === 0 ? 140 : 125, 70, 0.045, 0.9);
            s.noise(i * 0.19, { kind: "low", f: 1500, attack: 0.004, decay: 0.03, gain: 0.7 });
          }
        },
      },
      {
        note: "행군 북 세 번",
        make: (s) => {
          s.thump(0, 150, 68, 0.1)
            .thump(0.22, 150, 68, 0.1, 0.8)
            .thump(0.33, 170, 74, 0.13)
            .room(0.25, 0.2);
        },
      },
      {
        note: "걸음에 쇠붙이가 찰랑인다",
        make: (s) => {
          for (let i = 0; i < 3; i++) {
            s.thump(i * 0.22, 135, 72, 0.05, 0.9);
            s.clang(i * 0.22 + 0.05, 1500 + s.random() * 500, 0.035, 0.25);
          }
        },
      },
    ],
  },
  "sfx.ui.click": {
    where: "보통 단추. 가장 자주 울린다",
    seconds: 0.12,
    level: UI,
    takes: [
      {
        note: "톡. 나무",
        make: (s) =>
          void s.fm(0, {
            f: 520,
            to: 380,
            glide: 0.01,
            ratio: 1.5,
            index: 0.8,
            bright: 0.008,
            decay: 0.014,
          }),
      },
      {
        note: "딱. 돌",
        make: (s) =>
          void s
            .noise(0, { kind: "band", f: 1700, damp: 0.35, decay: 0.008 })
            .thump(0, 300, 220, 0.012, 0.5),
      },
      { note: "틱. 쇠", make: (s) => void s.clang(0, 1300, 0.014) },
    ],
  },
  "sfx.ui.confirm": {
    where: "전투 시작처럼 정하는 단추",
    seconds: 0.4,
    level: { loud: -24, peak: -10 },
    takes: [
      { note: "두 음이 올라간다", make: (s) => void s.bell(0, 523, 0.07).bell(0.055, 784, 0.12) },
      {
        note: "낮게 쿵, 쇠 여운",
        make: (s) => void s.thump(0, 190, 95, 0.05).clang(0.01, 590, 0.09, 0.5),
      },
      {
        note: "브라스 한 음",
        make: (s) => void s.brass(0, 294, 0.05).thump(0, 170, 90, 0.04, 0.6),
      },
    ],
  },
  "sfx.ui.cancel": {
    where: "돌아가기",
    seconds: 0.35,
    level: { loud: -25, peak: -11 },
    takes: [
      { note: "두 음이 내려간다", make: (s) => void s.bell(0, 587, 0.05).bell(0.05, 440, 0.09) },
      {
        note: "낮은 톡",
        make: (s) =>
          void s.fm(0, {
            f: 300,
            to: 190,
            glide: 0.02,
            ratio: 1.5,
            index: 0.8,
            bright: 0.01,
            decay: 0.035,
          }),
      },
      { note: "바람이 빠진다", make: (s) => whoosh(s, 0, 2200, 700, 0.12) },
    ],
  },
  "sfx.ui.error": {
    where: "할 수 없는 일을 눌렀을 때",
    seconds: 0.45,
    level: { loud: -23, peak: -9 },
    takes: [
      {
        note: "낮게 두 번 막힌다",
        make: (s) => {
          for (const t of [0, 0.1])
            s.fm(t, { f: 155, ratio: 1.06, index: 1.6, attack: 0.003, hold: 0.035, decay: 0.025 });
        },
      },
      {
        note: "빗장이 걸린 문",
        make: (s) =>
          void s
            .thump(0, 170, 100, 0.03)
            .clang(0.005, 330, 0.05, 0.6)
            .thump(0.08, 160, 95, 0.035, 0.8),
      },
      { note: "어긋난 화음 하나", make: (s) => void s.bell(0, 233, 0.12).bell(0, 247, 0.12) },
    ],
  },
  "sfx.ui.open": {
    where: "창 열기",
    seconds: 0.35,
    level: { loud: -26, peak: -12 },
    takes: [
      { note: "책장이 펼쳐진다", make: (s) => whoosh(s, 0, 900, 3400, 0.14) },
      {
        note: "걸쇠를 푼다",
        make: (s) => void s.clang(0, 700, 0.03, 0.8).thump(0.05, 200, 260, 0.03, 0.8),
      },
      {
        note: "벨 한 점과 종이",
        make: (s) => {
          s.bell(0, 880, 0.08, 0.6);
          paper(s, 0.01, 3, 0.03, 0.6);
        },
      },
    ],
  },
  "sfx.ui.close": {
    where: "창 닫기",
    seconds: 0.35,
    level: { loud: -26, peak: -12 },
    takes: [
      {
        note: "책장이 덮인다",
        make: (s) => {
          whoosh(s, 0, 3200, 900, 0.12);
          s.thump(0.09, 190, 110, 0.025, 0.4);
        },
      },
      {
        note: "걸쇠를 잠근다",
        make: (s) => void s.thump(0, 240, 180, 0.025, 0.8).clang(0.045, 560, 0.03, 0.8),
      },
      { note: "낮은 벨 한 점", make: (s) => void s.bell(0, 587, 0.07) },
    ],
  },
  "sfx.ui.tab": {
    where: "탭 바꾸기",
    seconds: 0.2,
    level: UI,
    takes: [
      { note: "종이 한 장", make: (s) => whoosh(s, 0, 2400, 4200, 0.06) },
      {
        note: "나무 톡톡",
        make: (s) => {
          for (const [t, f] of [
            [0, 430],
            [0.035, 560],
          ] as const)
            s.fm(t, { f, ratio: 1.5, index: 0.8, bright: 0.008, decay: 0.012 });
        },
      },
      {
        note: "작은 쇠 딸깍",
        make: (s) => void s.clang(0, 1600, 0.012, 0.7).clang(0.03, 1250, 0.014, 0.8),
      },
    ],
  },
};

export const SFX_IDS = Object.keys(RECIPES) as SfxId[];

/** 후보 하나를 만든다. take는 0부터. */
export function render(id: SfxId, take: number): Float32Array {
  const recipe = RECIPES[id];
  const sound = new Sound(recipe.seconds, hashText(`${id}:${take}`));
  recipe.takes[take]!.make(sound);
  return finish(sound, recipe.level);
}
