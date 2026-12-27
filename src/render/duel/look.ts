import type { Side, TroopId } from "@engine/battle/types";
import { bustLook } from "@render/art/bust";
import type { Coat } from "@render/art/flag";
import type { HeroLook } from "@render/art/hero";
import { parseHex } from "@render/art/raster";
import { DUEL_PAL, SIDE_PALETTE, TROOP_COLORS } from "@render/palette";
import { spriteKey } from "@render/sprites";

/** 결투에 나서는 한 사람의 생김새. 색 사다리는 어두운 색부터다. */
export type Ramp = readonly string[];
export type Weapon = "sword" | "spear" | "blade" | "staff";
export interface FighterLook {
  horns: boolean;
  longHair: boolean;
  /** 장군만 망토와 어깨 장식을 단다. 부대 대표는 투구를 쓴다. */
  general: boolean;
  weapon: Weapon;
  shield: boolean;
  robe: boolean;
  skin: Ramp;
  hair: Ramp;
  armor: Ramp;
  /** 소속색. 망토와 허리천. */
  cloth: Ramp;
  /** 병종 색. 방패와 로브. */
  troop: Ramp;
  /** 무기가 스스로 내는 빛. */
  glow: string;
  weaponLen: number;
}

/** 초상에서 읽은 색과 종족. 초상 그림과 결투 장수가 같은 사람으로 보이게 한다. */
export interface FaceTraits {
  horns?: boolean;
  longHair?: boolean;
  hair?: string;
  skin?: string;
}

const hex2 = (v: number) =>
  Math.round(Math.max(0, Math.min(255, v)))
    .toString(16)
    .padStart(2, "0");

/** 가장 밝은 채널이 이보다 어두우면 끌어올린다. 밤 배경에서 얼굴이 묻히지 않게 한다. */
const MIN_PEAK = 110;
const STEPS = [0.36, 0.6, 0.86, 1.12, 1.38];

/** 한 색에서 다섯 단계 명암을 만든다. 그림자는 푸른 쪽, 빛은 누런 쪽으로 조금 기운다. */
export function rampOf(color: string, minPeak = MIN_PEAK): Ramp {
  const [r, g, b] = parseHex(color);
  const lift = Math.max(1, minPeak / Math.max(1, r, g, b));
  return STEPS.map((k, i) => {
    const warm = (i - 2) * 5;
    return `#${hex2(r * lift * k + warm)}${hex2(g * lift * k)}${hex2(b * lift * k - warm)}`;
  });
}

const WEAPON: Record<string, { weapon: Weapon; len: number }> = {
  shield: { weapon: "sword", len: 40 },
  cavalry: { weapon: "spear", len: 54 },
  archer: { weapon: "blade", len: 27 },
  priest: { weapon: "staff", len: 40 },
};

export function fighterLook(args: {
  id: string;
  side: Side;
  troop: TroopId;
  general: boolean;
  coat?: Coat;
  face?: FaceTraits;
  /** 용사(T118): 병종 대신 직업과 제 색으로 입는다. */
  hero?: HeroLook;
}): FighterLook {
  if (args.hero !== undefined) return heroFighter(args.hero, args.id, args.side, args.face);
  const key = spriteKey(args.troop);
  const base = bustLook(args.id, args.side);
  const horns = args.face?.horns ?? base.demon;
  const { weapon, len } = WEAPON[key] ?? WEAPON.shield!;
  const own = SIDE_PALETTE[args.side];
  const [bright, dark] = args.coat ?? [own.h, own.H];
  const ours = args.side === "a";
  return {
    horns,
    longHair: args.face?.longHair ?? false,
    general: args.general,
    weapon,
    shield: key === "shield",
    robe: key === "priest",
    skin: rampOf(args.face?.skin ?? base.skin[0], 170),
    hair: rampOf(args.face?.hair ?? base.hair[1], 96),
    armor: key === "archer" ? DUEL_PAL.leather : ours ? DUEL_PAL.darkSteel : DUEL_PAL.steel,
    cloth:
      ours && args.coat === undefined
        ? DUEL_PAL.ourCloth
        : [...rampOf(dark).slice(0, 2), ...rampOf(bright).slice(1, 4)],
    troop: rampOf((TROOP_COLORS[key] ?? TROOP_COLORS.shield!)[0]),
    glow: weapon === "staff" ? DUEL_PAL.spell : ours ? DUEL_PAL.ourGlow : DUEL_PAL.enemyGlow,
    weaponLen: len,
  };
}

const HERO_WEAPON: Record<HeroLook["job"], { weapon: Weapon; len: number }> = {
  knight: { weapon: "sword", len: 40 },
  swordsman: { weapon: "sword", len: 50 },
  priest: { weapon: "staff", len: 40 },
  mage: { weapon: "staff", len: 44 },
  archer: { weapon: "blade", len: 27 },
  ranger: { weapon: "blade", len: 31 },
};

/** 용사는 늘 맨얼굴에 밝은 망토다. 로브와 방패는 파티의 색이다. */
function heroFighter(
  hero: HeroLook,
  id: string,
  side: Side,
  face: FaceTraits | undefined,
): FighterLook {
  const { weapon, len } = HERO_WEAPON[hero.job];
  const [bright, dark] = hero.coat;
  return {
    horns: false,
    longHair: face?.longHair ?? false,
    general: true,
    weapon,
    shield: hero.job === "knight",
    robe: weapon === "staff",
    skin: rampOf(face?.skin ?? bustLook(id, side).skin[0], 170),
    hair: rampOf(hero.hair[0], 96),
    armor: weapon === "blade" ? DUEL_PAL.leather : DUEL_PAL.steel,
    cloth: [...rampOf(dark).slice(0, 2), ...rampOf(bright).slice(1, 4)],
    troop: rampOf(hero.accent[0]),
    glow: weapon === "staff" ? DUEL_PAL.spell : DUEL_PAL.enemyGlow,
    weaponLen: len,
  };
}

/** 초상에서 머리와 뺨 자리의 가운데 밝기 색을 읽는다. 자리는 흉상 구도(초상 지침)를 따른다. */
const HAIR_BOX = [0.42, 0.07, 0.58, 0.13] as const;
const SKIN_BOX = [0.42, 0.3, 0.54, 0.38] as const;

export function readFaceColors(
  data: Uint8ClampedArray,
  width: number,
  height: number,
): { hair: string; skin: string } {
  const pick = (box: readonly [number, number, number, number]): string => {
    const px: [number, number, number][] = [];
    for (let y = Math.floor(box[1] * height); y < box[3] * height; y++) {
      for (let x = Math.floor(box[0] * width); x < box[2] * width; x++) {
        const i = (y * width + x) * 4;
        px.push([data[i]!, data[i + 1]!, data[i + 2]!]);
      }
    }
    px.sort((p, q) => p[0] + p[1] + p[2] - q[0] - q[1] - q[2]);
    const mid = px.slice(Math.floor(px.length / 4), Math.ceil((px.length * 3) / 4));
    const mean = (c: 0 | 1 | 2) => mid.reduce((s, p) => s + p[c], 0) / Math.max(1, mid.length);
    return `#${hex2(mean(0))}${hex2(mean(1))}${hex2(mean(2))}`;
  };
  return { hair: pick(HAIR_BOX), skin: pick(SKIN_BOX) };
}
