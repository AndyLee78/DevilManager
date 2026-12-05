import type { Content, CultureId } from "@content/schema";
import type { TroopId } from "@engine/battle/types";
import type { Rng } from "@engine/rng";

/**
 * 세계관-이름 6절의 이름 짓기. 이름은 표시 문자열이지만 세이브 호환을 위해 상태에 저장한다.
 * 한 판 안에서 같은 이름이 두 번 나오지 않게 `used`를 함께 넘긴다.
 */

const MAX_TRIES = 200;

export type UnitPrefixSet = CultureId | "legion";

export interface NameBook {
  used: Set<string>;
  /** "접두어|병종" → 다음 번호 */
  counters: Map<string, number>;
}

export function createNameBook(): NameBook {
  return { used: new Set(), counters: new Map() };
}

function pick<T>(rng: Rng, items: readonly T[]): T {
  const item = items[rng.int(0, items.length - 1)];
  if (item === undefined) {
    throw new Error("pick from empty list");
  }
  return item;
}

function unique(book: NameBook, make: () => string): string {
  for (let i = 0; i < MAX_TRIES; i += 1) {
    const name = make();
    if (!book.used.has(name)) {
      book.used.add(name);
      return name;
    }
  }
  throw new Error("name pool exhausted");
}

/** 「북방 제3창병대」 꼴. 번호는 같은 접두어와 병종 안에서 1부터 센다. */
export function unitName(
  content: Content,
  book: NameBook,
  rng: Rng,
  set: UnitPrefixSet,
  troop: TroopId,
): string {
  const prefixes = content.names.unitPrefixes[set];
  const troopName = content.strings[`troop.${troop}`] ?? troop;
  return unique(book, () => {
    const prefix = pick(rng, prefixes);
    const key = `${prefix}|${troop}`;
    const n = (book.counters.get(key) ?? 0) + 1;
    book.counters.set(key, n);
    return content.names.unitPattern
      .replace("{prefix}", prefix)
      .replace("{n}", String(n))
      .replace("{troop}", troopName);
  });
}

/** 사람 이름 = 앞 음절 + (가운데 0~1개) + 끝 음절(성별). */
export function personName(
  content: Content,
  book: NameBook,
  rng: Rng,
  culture: CultureId,
  gender: "m" | "f",
): string {
  const parts = content.names.person[culture];
  return unique(book, () => {
    const front = pick(rng, parts.front);
    const middle = rng.int(0, 1) === 1 ? pick(rng, parts.middle) : "";
    const end = pick(rng, gender === "m" ? parts.endM : parts.endF);
    return front + middle + end;
  });
}

/** 악마 이름: 날카로운 소리 2~3음절(세계관-이름 6.3절). */
export function demonName(content: Content, book: NameBook, rng: Rng): string {
  const parts = content.names.demon;
  return unique(book, () => pick(rng, parts.front) + pick(rng, parts.end));
}
