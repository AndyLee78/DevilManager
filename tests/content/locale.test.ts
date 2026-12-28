import { afterEach, describe, expect, it } from "vitest";
import namesEn from "@content/data/names.en.json";
import namesKo from "@content/data/names.ko.json";
import stringsEn from "@content/data/strings.en.json";
import stringsKo from "@content/data/strings.ko.json";
import { loadContent } from "@content/load";
import { namesSchema } from "@content/schema";
import {
  LOCALES,
  PLACEHOLDER,
  nameText,
  ordinalText,
  setLocale,
  t,
  type Locale,
} from "@content/text";
import { createNameBook, demonName, personName, unitName } from "@game/names";
import { createRng } from "@engine/rng";
import { browserLocale } from "@ui/theme/locale";

const tables: Record<Locale, Record<string, string>> = { ko: stringsKo, en: stringsEn };
const HANGUL = /[가-힣]/;
/** 언어 이름은 그 언어로 적는다(영어판에도 「한국어」가 보인다). */
const ENDONYMS = new Set(["ui.language.ko"]);

/** 자리표시자 이름 집합. 복수 꼴 `{n|one:…|other:…}`도 n으로 센다. */
function placeholders(s: string): string[] {
  return [...new Set([...s.matchAll(PLACEHOLDER)].map((m) => m[1]!))].sort();
}

/** 복수 꼴은 모든 범주가 other를 갖는다. */
function badPluralForms(s: string): string[] {
  return [...s.matchAll(PLACEHOLDER)]
    .filter((m) => m[2] !== undefined)
    .filter((m) => !m[2]!.split("|").some((f) => f.startsWith("other:")))
    .map((m) => m[0]);
}

afterEach(() => {
  setLocale("ko");
});

describe("문자열 리소스", () => {
  it.each(LOCALES)("%s 키 집합이 한국어와 같다", (locale) => {
    expect(Object.keys(tables[locale]).sort()).toEqual(Object.keys(stringsKo).sort());
  });

  it.each(LOCALES)("%s 자리표시자가 한국어와 같다", (locale) => {
    const diff = Object.entries(stringsKo)
      .filter(([key, ko]) => {
        const other = tables[locale][key];
        return other !== undefined && placeholders(other).join() !== placeholders(ko).join();
      })
      .map(([key]) => key);
    expect(diff).toEqual([]);
  });

  it.each(LOCALES)("%s 빈 문자열이 없다", (locale) => {
    expect(Object.entries(tables[locale]).filter(([, v]) => v.trim() === "")).toEqual([]);
  });

  it("영어 문자열에 한글이 없다(언어 이름 제외)", () => {
    const left = Object.entries(stringsEn)
      .filter(([key, v]) => !ENDONYMS.has(key) && HANGUL.test(v))
      .map(([key]) => key);
    expect(left).toEqual([]);
  });

  it.each(LOCALES)("%s 복수 꼴에 other가 있다", (locale) => {
    expect(Object.values(tables[locale]).flatMap(badPluralForms)).toEqual([]);
  });

  it("한국어 조사는 앞 글자의 받침에 맞춘다", () => {
    const border = (kingdom: string) =>
      t("news.war.border", { kingdom, other: "린", loser: "린" }).split(" ")[0];
    expect(border("바이엔")).toBe("바이엔과");
    expect(border("크로나")).toBe("크로나와");
    const back = (kingdom: string) => t("news.transfer.mercenaryDone", { name: "가", kingdom });
    expect(back("린")).toContain("린으로");
    expect(back("에델")).toContain("에델로");
    expect(back("오스테라")).toContain("오스테라로");
    const sold = (unit: string) => t("news.transfer.kingdomSold", { kingdom: "린", unit });
    expect(sold("새벽 제2방패대")).toContain("방패대를");
    expect(t("staff.report.comingOfAge", { name: "벨엘" })).toContain("벨엘이 ");
  });

  it("숫자 뒤의 조사는 읽은 소리에 맞춘다(T127)", () => {
    const floor = (n: number) => t("ui.conquest.threatFloor", { n });
    expect([4, 6, 8, 9, 10].map((n) => floor(n).match(/몫 (\S+)/)![1])).toEqual([
      "4는",
      "6은",
      "8은",
      "9는",
      "10은",
    ]);
    const drop = (to: number) => t("staff.report.affinityDrop", { name: "린", from: 50, to });
    expect(drop(38)).toContain("38로 ");
    expect(drop(30)).toContain("30으로 ");
  });

  it("자리표시자 바로 뒤에 조사를 하나로 못박지 않는다(T127)", () => {
    const fixed = Object.entries(stringsKo as Record<string, string>)
      .filter(([, text]) => /\{\w+\}(?:이|가|을|를|은|는|과|와|으로|로)(?=[ ,."]|$)/.test(text))
      .map(([key]) => key);
    expect(fixed).toEqual([]);
  });

  it("조사 표기는 모두 받침에 맞춰 풀리는 꼴이다", () => {
    const left = Object.keys(stringsKo).filter((key) => {
      const names = placeholders((stringsKo as Record<string, string>)[key]!);
      return /[을이은과]\((?:를|가|는|와)\)|\(으\)로/.test(
        t(key, Object.fromEntries(names.map((n) => [n, "린"]))),
      );
    });
    expect(left).toEqual([]);
  });

  it("복수 꼴은 수에 맞는 낱말을 고른다", () => {
    setLocale("en");
    expect(t("ui.map.route", { n: 1 })).toBe("1 week from the Keep");
    expect(t("ui.map.route", { n: 3 })).toBe("3 weeks from the Keep");
  });

  it("t()는 지금 언어의 문자열을 읽는다", () => {
    setLocale("en");
    expect(t("app.title")).toBe("Devil Manager");
    expect(t("ui.clock", { year: 2, season: t("season.0"), week: 1 })).toBe(
      "Year 2 · Spring · Week 1",
    );
    setLocale("ko");
    expect(t("app.title")).toBe("데빌 매니저");
  });
});

describe("이름 리소스", () => {
  it("영어 이름 조각은 스키마를 지킨다", () => {
    expect(() => namesSchema.parse(namesEn)).not.toThrow();
  });

  it("영어 이름 조각은 한국어와 자리마다 하나씩 맞는다", () => {
    const shape = (n: typeof namesKo) => ({
      prefixes: Object.fromEntries(Object.entries(n.unitPrefixes).map(([k, v]) => [k, v.length])),
      person: Object.fromEntries(
        Object.entries(n.person).map(([k, v]) => [
          k,
          [v.front.length, v.middle.length, v.endM.length, v.endF.length],
        ]),
      ),
      demon: [n.demon.front.length, n.demon.end.length],
    });
    expect(shape(namesEn)).toEqual(shape(namesKo));
    expect(placeholders(namesEn.unitPattern)).toEqual(placeholders(namesKo.unitPattern));
  });

  it("영어 이름 조각에 한글이 없다", () => {
    expect(HANGUL.test(JSON.stringify(namesEn))).toBe(false);
  });
});

describe("자동 이름 바꾸기", () => {
  const content = loadContent();

  it("한국어에서는 그대로 둔다", () => {
    expect(nameText("지그하르트", "ko")).toBe("지그하르트");
  });

  it("문화별 철자로 바꾼다", () => {
    expect(nameText("지그하르트", "en")).toBe("Sieghardt");
    expect(nameText("세라핀", "en")).toBe("Seraphine");
    expect(nameText("이실도르", "en")).toBe("Isildor");
    expect(nameText("둔가르", "en")).toBe("Dungar");
    expect(nameText("아스카르", "en")).toBe("Askar");
  });

  it("부대 이름은 서수와 병종으로 바꾼다", () => {
    expect(nameText("흑기 제1방패대", "en")).toBe("1st Blackbanner Shieldmen");
    expect(nameText("포구 제2궁대", "en")).toBe("2nd Harbor Archers");
    expect(nameText("성소 제13경기병", "en")).toBe("13th Sanctum Light Cavalry");
    expect(nameText("바위 제23사제대", "en")).toBe("23rd Rock Priests");
  });

  it("모르는 이름(플레이어가 지은 이름)은 그대로 둔다", () => {
    expect(nameText("홍길동", "en")).toBe("홍길동");
  });

  it("이어 붙인 목록도 조각마다 바꾼다", () => {
    expect(nameText("지그하르트, 세라핀", "en")).toBe("Sieghardt, Seraphine");
  });

  it("t()의 자리표시자로 들어온 이름도 바꾼다", () => {
    setLocale("en");
    expect(t("ui.dev.retired", { name: "둔가르" })).toBe("Dungar retired");
  });

  it("엔진이 지은 이름은 모두 영어로 바뀐다", () => {
    const book = createNameBook();
    const rng = createRng(7);
    const made: string[] = [];
    const cultures = Object.keys(content.names.person) as (keyof typeof content.names.person)[];
    for (let i = 0; i < 300; i += 1) {
      const culture = cultures[i % cultures.length]!;
      made.push(personName(content, book, rng, culture, i % 2 === 0 ? "m" : "f"));
      made.push(unitName(content, book, rng, i % 3 === 0 ? "legion" : culture, "shield"));
    }
    for (let i = 0; i < 40; i += 1) made.push(demonName(content, book, rng));
    const left = made.filter((n) => HANGUL.test(nameText(n, "en")));
    expect(left).toEqual([]);
  });

  it("서수 꼴", () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 101].map((n) => ordinalText(n, "en"))).toEqual([
      "1st",
      "2nd",
      "3rd",
      "4th",
      "11th",
      "12th",
      "13th",
      "21st",
      "22nd",
      "101st",
    ]);
    expect(ordinalText(3, "ko")).toBe("3");
  });
});

describe("기본 언어", () => {
  it("브라우저 언어가 한국어면 한국어, 아니면 영어", () => {
    expect(browserLocale(["ko-KR", "en-US"])).toBe("ko");
    expect(browserLocale(["ko"])).toBe("ko");
    expect(browserLocale(["en-US", "ko-KR"])).toBe("en");
    expect(browserLocale(["ja-JP"])).toBe("en");
    expect(browserLocale([])).toBe("en");
  });
});
