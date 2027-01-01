import { create } from "zustand";
import { t } from "@content/text";
import { AURA_IDS } from "@game/family";
import { traitStats } from "@game/royals";
import type { AuraId, TraitId } from "@game/types";
import { campaignContent } from "./campaignStore";

/** 풀이가 있는 말의 목록과 셈(T159, 전투와 가문은 T170). 그리는 쪽은 Words.tsx다. */

export const RANK_WORDS = [
  "ember",
  "fiend",
  "demon",
  "archdemon",
  "greatDemon",
  "overlord",
] as const;
const PLAIN_WORDS = [
  "tribute",
  "decision",
  "cohesion",
  "ability",
  "power",
  "intel",
  "fog",
  "silhouette",
  "duel",
  "initiative",
  "unrest",
] as const;
/** 전투 화면의 말(T170). */
const BATTLE_WORDS = [
  "rout",
  "frontLanes",
  "hpLeft",
  "gate",
  "boss",
  "morale",
  "bypass",
  "duelRout",
] as const;
/** 가문 화면의 말(T170). */
const FAMILY_WORDS = ["affinity", "compat", "grudge", "pride", "potential", "aptitude"] as const;
const TRAIT_IDS = ["spear", "fortress", "arcana", "riding"] as const satisfies readonly TraitId[];

export type WordId =
  | (typeof RANK_WORDS | typeof PLAIN_WORDS | typeof BATTLE_WORDS | typeof FAMILY_WORDS)[number]
  | `aura.${AuraId}`
  | `trait.${TraitId}`;
export const WORDS: readonly WordId[] = [
  ...RANK_WORDS,
  ...PLAIN_WORDS,
  ...BATTLE_WORDS,
  ...FAMILY_WORDS,
  ...AURA_IDS.map((a) => `aura.${a}` as const),
  ...TRAIT_IDS.map((x) => `trait.${x}` as const),
];

/** 가신의 안내에서 풀어 줄 말. 거의 줄마다 나오는 공물은 뺀다. */
export const GUIDE_WORDS: readonly WordId[] = [...RANK_WORDS, ...PLAIN_WORDS].filter(
  (id) => id !== "tribute",
);

function auraOf(id: WordId): AuraId | undefined {
  return AURA_IDS.find((a) => id === `aura.${a}`);
}

function traitOf(id: WordId): TraitId | undefined {
  return TRAIT_IDS.find((x) => id === `trait.${x}`);
}

function isRank(id: WordId): boolean {
  return (RANK_WORDS as readonly string[]).includes(id);
}

export function wordName(id: WordId): string {
  const aura = auraOf(id);
  if (aura !== undefined) return t("word.aura.name", { aura: t(`aura.${aura}`) });
  const trait = traitOf(id);
  if (trait !== undefined) return t(`trait.${trait}`);
  return t(isRank(id) ? `rank.${id}` : `word.${id}.name`);
}

const percent = (x: number) => Math.round(Math.abs(x) * 100);

/** 오라의 효과와 원한일 때의 해. 비율인 것은 %로, 나머지는 그대로 적는다. */
function auraText(aura: AuraId): string {
  const [good, bad] = campaignContent().campaign.family.auras[aura];
  const show = (x: number) => (Math.abs(x) < 1 ? percent(x) : Math.abs(x));
  return `${t(`word.aura.${aura}`, { n: show(good), m: show(bad) })} ${t("word.aura.repeat")}`;
}

/** 가문의 말에 드는 수. */
function familyNumbers() {
  const { marriage, family, education, birth } = campaignContent().campaign;
  const { chance } = birth.compat;
  return {
    marry: marriage.minAffinity,
    pride: family.grudge.prideAt,
    age: education.aptitudeAge,
    low: percent(chance.low),
    mid: percent(chance.mid),
    high: percent(chance.high),
  };
}

export function wordText(id: WordId): string {
  const aura = auraOf(id);
  if (aura !== undefined) return auraText(aura);
  const content = campaignContent();
  const trait = traitOf(id);
  if (trait !== undefined) {
    return t("word.trait.text", {
      stats: traitStats(trait, content)
        .map((s) => t(`stat.${s}`))
        .join("·"),
    });
  }
  const { levels, season, unrest } = content.campaign;
  const { outcome } = content.balance;
  const at = levels.ranks.findIndex((r) => r.id === id);
  const next = levels.ranks[at + 1];
  return t(`word.${id}.text`, {
    level: levels.ranks[at]?.level ?? 0,
    ...(next === undefined ? {} : { nextLevel: next.level }),
    n: season.decisions,
    th: unrest.rebelThreshold,
    rout: outcome.routAtOrBelow,
    rounds: outcome.maxRounds,
    ...familyNumbers(),
  });
}

interface WordStore {
  open: WordId | null;
  /** 누른 말이 화면 아래쪽에 있어 풀이를 위에 띄우는가. 말을 가리지 않게 한다. */
  atTop: boolean;
  show(id: WordId | null, atTop?: boolean): void;
}

export const useWordStore = create<WordStore>((set) => ({
  open: null,
  atTop: false,
  show: (open, atTop = false) => {
    set({ open, atTop });
  },
}));

const escaped = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export interface WordPiece {
  text: string;
  word?: WordId;
}

/** 문장을 풀이가 있는 말과 나머지로 나눈다. 긴 이름이 먼저이고, 같은 말은 처음 한 번만 고른다. */
export function splitWords(text: string, ids: readonly WordId[]): WordPiece[] {
  const names = ids
    .map((id) => ({ id, name: wordName(id) }))
    .sort((a, b) => b.name.length - a.name.length);
  if (names.length === 0) return [{ text }];
  // 영어는 낱말 전체를 맞추고 복수의 s까지 잡는다. 한글 글자는 \b의 낱말이 아니라 그대로 찾는다.
  const pattern = new RegExp(
    names
      .map(({ name }) => (/^\w/.test(name) ? `\\b${escaped(name)}s?\\b` : escaped(name)))
      .join("|"),
    "gi",
  );
  const seen = new Set<WordId>();
  const out: WordPiece[] = [];
  let from = 0;
  for (const m of text.matchAll(pattern)) {
    const id = names.find((n) => m[0].toLowerCase().startsWith(n.name.toLowerCase()))!.id;
    if (seen.has(id)) continue;
    seen.add(id);
    if (m.index > from) out.push({ text: text.slice(from, m.index) });
    out.push({ text: m[0], word: id });
    from = m.index + m[0].length;
  }
  if (from < text.length) out.push({ text: text.slice(from) });
  return out;
}
