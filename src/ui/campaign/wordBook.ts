import { create } from "zustand";
import { t } from "@content/text";
import { campaignContent } from "./campaignStore";

/** 풀이가 있는 말의 목록과 셈(T159). 그리는 쪽은 Words.tsx다. */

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
export const WORDS = [...RANK_WORDS, ...PLAIN_WORDS] as const;
export type WordId = (typeof WORDS)[number];

/** 가신의 안내에서 풀어 줄 말. 거의 줄마다 나오는 공물은 뺀다. */
export const GUIDE_WORDS: readonly WordId[] = WORDS.filter((id) => id !== "tribute");

function isRank(id: WordId): boolean {
  return (RANK_WORDS as readonly string[]).includes(id);
}

export function wordName(id: WordId): string {
  return t(isRank(id) ? `rank.${id}` : `word.${id}.name`);
}

export function wordText(id: WordId): string {
  const { levels, season, unrest } = campaignContent().campaign;
  const at = levels.ranks.findIndex((r) => r.id === id);
  const next = levels.ranks[at + 1];
  return t(`word.${id}.text`, {
    level: levels.ranks[at]?.level ?? 0,
    ...(next === undefined ? {} : { nextLevel: next.level }),
    n: season.decisions,
    th: unrest.rebelThreshold,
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
