import namesEnData from "@content/data/names.en.json";
import namesKoData from "@content/data/names.ko.json";
import stringsEnData from "@content/data/strings.en.json";
import stringsKoData from "@content/data/strings.ko.json";

/**
 * 화면 문자열과 언어. 로케일마다 `strings.<locale>.json`과 `names.<locale>.json`을 둔다.
 * 게임 상태에 저장된 자동 이름(장군·부대·악마)은 한국어가 기준이고, 다른 언어에서는
 * 화면에 낼 때 이름 조각 단위로 바꾼다(`nameText`). 세이브는 언어와 무관하다.
 */

export const LOCALES = ["ko", "en"] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = "ko";

interface NameBook {
  unitPattern: string;
  unitOrdinal: Record<string, string>;
  unitPrefixes: Record<string, string[]>;
  person: Record<string, Record<"front" | "middle" | "endM" | "endF", string[]>>;
  demon: { front: string[]; end: string[] };
}

const tables: Record<Locale, Record<string, string>> = { ko: stringsKoData, en: stringsEnData };
const nameBooks: Record<Locale, NameBook> = { ko: namesKoData, en: namesEnData };

let current: Locale = DEFAULT_LOCALE;

export function isLocale(value: unknown): value is Locale {
  return typeof value === "string" && (LOCALES as readonly string[]).includes(value);
}

export function getLocale(): Locale {
  return current;
}

export function setLocale(locale: Locale): void {
  current = locale;
}

const HANGUL = /[가-힣]/;

export function t(key: string, params?: Record<string, string | number>): string {
  const template = tables[current][key];
  if (template === undefined) {
    if (import.meta.env.DEV) {
      console.warn(`missing string: ${key}`);
    }
    return key;
  }
  if (params === undefined) {
    return template;
  }
  const filled = template.replace(PLACEHOLDER, (match, name: string, forms: string | undefined) => {
    const value = params[name];
    if (value === undefined) return match;
    if (forms !== undefined) return pluralForm(value, forms) ?? match;
    // 자동 이름은 상태에 한국어로 들어 있다. 자리표시자로 들어온 이름은 여기서 바꾼다.
    return typeof value === "string" ? nameText(value) : String(value);
  });
  return current === "ko" ? resolveParticles(filled) : filled;
}

/** 한국어 문자열에 쓰는 조사 표기 → [받침이 있을 때, 없을 때]. */
const PARTICLES: Record<string, readonly [string, string]> = {
  "을(를)": ["을", "를"],
  "이(가)": ["이", "가"],
  "은(는)": ["은", "는"],
  "과(와)": ["과", "와"],
  "(으)로": ["으로", "로"],
};
/** 숫자는 끝자리를 읽은 소리로 고른다(6은 「육」, 4는 「사」). 0으로 끝나면 영·십·백·천·만이라 늘 받침이 있다. */
const DIGITS = "영일이삼사오육칠팔구";
const PARTICLE = /([가-힣0-9])(을\(를\)|이\(가\)|은\(는\)|과\(와\)|\(으\)로)/g;
const HANGUL_BASE = 0xac00;
const FINALS = 28;
/** 받침 ㄹ의 번호. 「(으)로」는 ㄹ 뒤에서 「로」다. */
const FINAL_RIEUL = 8;

/** 앞 글자의 받침을 보고 조사를 고른다. 한글도 숫자도 아닌 글자 뒤의 표기는 그대로 둔다. */
function resolveParticles(text: string): string {
  return text.replace(PARTICLE, (_, before: string, mark: string) => {
    const sound = DIGITS[Number(before)] ?? before;
    const final = (sound.charCodeAt(0) - HANGUL_BASE) % FINALS;
    const closed = final !== 0 && !(mark === "(으)로" && final === FINAL_RIEUL);
    return before + PARTICLES[mark]![closed ? 0 : 1];
  });
}

/**
 * 자리표시자. `{n}`은 값을 넣고, `{n|one:week|other:weeks}`는 n의 복수 범주(Intl.PluralRules)에
 * 맞는 낱말만 넣는다. 한국어는 복수 꼴이 없어 쓰지 않는다.
 */
export const PLACEHOLDER = /\{(\w+)(?:\|([^{}]*))?\}/g;

function pluralForm(value: string | number, forms: string): string | undefined {
  const n = Number(value);
  if (!Number.isFinite(n)) return undefined;
  const table = new Map(
    forms.split("|").map((f) => {
      const at = f.indexOf(":");
      return [f.slice(0, at), f.slice(at + 1)] as const;
    }),
  );
  return table.get(new Intl.PluralRules(current).select(n)) ?? table.get("other");
}

// ---------------------------------------------------------------------------
// 자동 이름 바꾸기

/** 한국어 이름 → 그 로케일 이름. 로케일마다 한 번 만든다. */
const nameMaps = new Map<Locale, Map<string, string>>();

/** 조각 목록의 모든 조합을 한국어 → 대상 언어로 넣는다. 먼저 넣은 쪽이 이긴다. */
function addCombos(map: Map<string, string>, ko: string[][], to: string[][]): void {
  const walk = (i: number, k: string, o: string) => {
    const ks = ko[i];
    if (ks === undefined) {
      if (!map.has(k)) map.set(k, o);
      return;
    }
    ks.forEach((part, j) => {
      walk(i + 1, k + part, o + (to[i]?.[j] ?? part));
    });
  };
  walk(0, "", "");
}

function nameMap(locale: Locale): Map<string, string> {
  const cached = nameMaps.get(locale);
  if (cached !== undefined) return cached;
  const ko = nameBooks.ko;
  const to = nameBooks[locale];
  const map = new Map<string, string>();
  for (const [culture, parts] of Object.entries(ko.person)) {
    const other = to.person[culture];
    if (other === undefined) continue;
    for (const end of ["endM", "endF"] as const) {
      addCombos(map, [parts.front, parts[end]], [other.front, other[end]]);
      addCombos(
        map,
        [parts.front, parts.middle, parts[end]],
        [other.front, other.middle, other[end]],
      );
    }
  }
  addCombos(map, [ko.demon.front, ko.demon.end], [to.demon.front, to.demon.end]);
  nameMaps.set(locale, map);
  return map;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

interface UnitMatcher {
  re: RegExp;
  slots: string[];
}

let unitMatcher: UnitMatcher | undefined;

/** 한국어 부대 이름 꼴(`unitPattern`)을 정규식으로 바꾼다. 접두어·번호·병종을 꺼낸다. */
function koUnitMatcher(): UnitMatcher {
  if (unitMatcher !== undefined) return unitMatcher;
  const slots: string[] = [];
  const source = nameBooks.ko.unitPattern.replace(
    /\{(\w+)\}|[^{]+/g,
    (text: string, slot: string | undefined) => {
      if (slot === undefined) return escapeRegExp(text);
      slots.push(slot);
      return slot === "n" ? "(\\d+)" : "(.+?)";
    },
  );
  unitMatcher = { re: new RegExp(`^${source}$`), slots };
  return unitMatcher;
}

function prefixText(prefix: string, locale: Locale): string | undefined {
  for (const [set, list] of Object.entries(nameBooks.ko.unitPrefixes)) {
    const i = list.indexOf(prefix);
    if (i >= 0) return nameBooks[locale].unitPrefixes[set]?.[i];
  }
  return undefined;
}

function troopText(troop: string, locale: Locale): string | undefined {
  for (const [key, value] of Object.entries(tables.ko)) {
    if (key.startsWith("troop.") && value === troop) return tables[locale][key];
  }
  return undefined;
}

/** 부대 번호의 서수 꼴(영어 1st, 2nd …). 로케일의 `unitOrdinal`에서 복수 범주로 고른다. */
export function ordinalText(n: number, locale: Locale = current): string {
  const forms = nameBooks[locale].unitOrdinal;
  const category = new Intl.PluralRules(locale, { type: "ordinal" }).select(n);
  const form = forms[category] ?? forms.other ?? "{n}";
  return form.replace("{n}", String(n));
}

function unitText(name: string, locale: Locale): string | undefined {
  const { re, slots } = koUnitMatcher();
  const m = re.exec(name);
  if (m === null) return undefined;
  const parts = new Map(slots.map((slot, i) => [slot, m[i + 1] ?? ""]));
  const prefix = prefixText(parts.get("prefix") ?? "", locale);
  const troop = troopText(parts.get("troop") ?? "", locale);
  const n = Number(parts.get("n"));
  if (prefix === undefined || troop === undefined || !Number.isInteger(n)) return undefined;
  return nameBooks[locale].unitPattern
    .replace("{prefix}", prefix)
    .replace("{n}", ordinalText(n, locale))
    .replace("{troop}", troop);
}

function oneName(name: string, locale: Locale): string | undefined {
  return nameMap(locale).get(name) ?? unitText(name, locale);
}

/**
 * 상태에 한국어로 저장된 자동 이름을 지금 언어로 낸다. 모르는 이름(플레이어가 지은 이름 등)은
 * 그대로 둔다. 「A, B」처럼 이어 붙인 목록도 조각마다 바꾼다.
 */
export function nameText(name: string, locale?: Locale): string;
export function nameText(name: string | undefined, locale?: Locale): string | undefined;
export function nameText(name: string | undefined, locale: Locale = current): string | undefined {
  // 용사(T118)는 상태에 id만 있고 이름은 문자열에 있다.
  const hero = name === undefined ? undefined : tables[locale][`hero.${name}`];
  if (hero !== undefined) return hero;
  if (name === undefined || locale === "ko" || !HANGUL.test(name)) return name;
  const whole = oneName(name, locale);
  if (whole !== undefined) return whole;
  return name.replace(/[^,·/()]+/g, (piece) => {
    const trimmed = piece.trim();
    if (!HANGUL.test(trimmed)) return piece;
    const found = oneName(trimmed, locale);
    return found === undefined ? piece : piece.replace(trimmed, found);
  });
}
