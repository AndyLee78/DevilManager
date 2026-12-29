import type { Content, CultureId, PortraitDef } from "@content/schema";
import type { GameState, GeneralState, LineageId, ReportL2, RoyalProfile } from "./types";

/**
 * 초상 배정. 기획서 24.3절, 초상 지침 1.1·7절.
 * - 플레이어의 시작 가신과 각성 장군은 악마 풀의 가신 몫(role "retainer"). 다 쓰면 혼혈 장군.
 * - 왕국 장군은 사람 장군 풀에서, 그 장군의 문화와 성별로 좁힌다(24.3절 2번). 나이대가 맞으면 먼저.
 * - 이미 다른 인물에게 배정된 초상은 뺀다(4번). 다 떨어지면 같은 조건에서 다시 쓴다(5번의 단순화).
 * - 성년 공주(신상이 있는 왕족)와 가문의 배우자는 공주 풀에서, 출신 왕국의 문화로 좁힌다.
 *   신상에 붙이므로 공주가 가문에 들어도 같은 얼굴이다. 왕자는 신상이 7단계라 아직 없다.
 * - 한 번 배정한 초상은 바꾸지 않는다. 고르는 순서는 해시라 무작위 상태를 쓰지 않는다.
 *   플레이어 장군은 게임 시드와 장군 id, 왕국 장군은 장군 id만 쓴다. 왕국은 게임 시드와 상관없이
 *   kingdoms.json의 seed로 정해지므로(T14) 그 장군의 얼굴도 판마다 같다.
 * state를 직접 바꾼다(호출하는 쪽이 복사본을 넘긴다).
 */

type Filter = (p: PortraitDef) => boolean;

/** 문자열 해시(FNV-1a 32비트). 같은 시드·같은 id면 같은 초상을 고른다. */
function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function ageBand(age: number): string {
  if (age < 30) return "20s";
  if (age < 40) return "30s";
  return "40s";
}

/**
 * 사람 장군 이름의 끝 음절로 문화와 성별을 찾는다. 이름은 「앞 + (가운데) + 끝 음절(성별)」이다.
 * 왕국이 가진 문화 중 가장 긴 끝 음절이 맞는 쪽. 못 찾으면 undefined.
 */
export function personTraits(
  name: string,
  cultures: readonly CultureId[],
  content: Content,
): { culture: CultureId; sex: "m" | "f" } | undefined {
  let best: { culture: CultureId; sex: "m" | "f"; len: number } | undefined;
  for (const culture of cultures) {
    const parts = content.names.person[culture];
    for (const [sex, ends] of [
      ["m", parts.endM],
      ["f", parts.endF],
    ] as const) {
      for (const end of ends) {
        if (name.endsWith(end) && (best === undefined || end.length > best.len)) {
          best = { culture, sex, len: end.length };
        }
      }
    }
  }
  return best === undefined ? undefined : { culture: best.culture, sex: best.sex };
}

/** 그 혈족의 군주 초상(T84). 목록의 차례 그대로다. 새 게임의 고르는 화면과 배정이 함께 쓴다. */
export function lordPortraits(lineage: LineageId, content: Content): string[] {
  return content.portraits
    .filter((p) => p.pool === "demon" && p.role === "lord" && p.culture.includes(lineage))
    .map((p) => p.id);
}

/** 고르지 않았을 때의 군주 초상. 게임 시드와 혈족만 보므로 언제 불러도 같은 얼굴이다. */
export function defaultLordPortrait(seed: number, lineage: LineageId, content: Content): string {
  const list = lordPortraits(lineage, content);
  return list[hash(`${seed}:lord`) % list.length]!;
}

/** 플레이어 장군(악마 군단)의 후보 단계. */
function playerStages(): Filter[] {
  return [
    (p) => p.pool === "demon" && p.role === "retainer",
    (p) => p.pool === "general" && p.race === "half-demon",
  ];
}

/** 왕국 장군의 후보 단계: 좁은 조건부터. */
function kingdomStages(
  g: GeneralState,
  cultures: readonly CultureId[],
  content: Content,
): Filter[] {
  const human: Filter = (p) => p.pool === "general" && p.race === "human";
  const t = personTraits(g.name, cultures, content);
  const inKingdom: Filter = (p) =>
    p.culture.some((c) => (cultures as readonly string[]).includes(c));
  if (t === undefined) return [(p) => human(p) && inKingdom(p), human];
  const band = ageBand(g.age);
  return [
    (p) => human(p) && p.culture.includes(t.culture) && p.sex === t.sex && p.ageBand === band,
    (p) => human(p) && p.culture.includes(t.culture) && p.sex === t.sex,
    (p) => human(p) && inKingdom(p) && p.sex === t.sex,
    (p) => human(p) && p.sex === t.sex,
    human,
  ];
}

function choose(
  key: string,
  stages: readonly Filter[],
  used: ReadonlySet<string>,
  content: Content,
): string | undefined {
  let fallback: PortraitDef[] = [];
  for (const stage of stages) {
    const all = content.portraits.filter(stage);
    if (fallback.length === 0) fallback = all;
    const free = all.filter((p) => !used.has(p.id));
    if (free.length > 0) return free[hash(key) % free.length]!.id;
  }
  // 풀이 다 떨어졌다: 가장 좁은 조건의 후보를 다시 쓴다. 복식 색 변형은 아직 없다(TODO Q-019).
  return fallback.length > 0 ? fallback[hash(key) % fallback.length]!.id : undefined;
}

/**
 * 초상이 없는 장군과 성년 공주·배우자에게 초상을 붙이고, 리포트 속 같은 사람에게도 옮겨 적는다.
 * `princesses: false`는 장군만(세이브 5 → 6처럼 공주 초상이 없던 때의 단계를 재현할 때).
 */
export function assignPortraits(
  state: GameState,
  content: Content,
  opts: { princesses?: boolean } = {},
): void {
  const all = [
    ...state.player.generals,
    ...Object.keys(state.kingdoms)
      .sort()
      .flatMap((id) => state.kingdoms[id]!.generals),
  ];
  const used = new Set(all.map((g) => g.portraitId).filter((id): id is string => id !== undefined));
  const give = (g: GeneralState, key: string, stages: readonly Filter[]) => {
    if (g.portraitId !== undefined) return;
    const id = choose(key, stages, used, content);
    if (id === undefined) return;
    g.portraitId = id;
    used.add(id);
  };
  for (const g of state.player.generals) {
    // 왕자(T143)는 악마가 아니다. 왕자 초상은 T144에서 붙인다.
    if (g.origin !== "prince") give(g, `${state.seed}:${g.id}`, playerStages());
  }
  for (const id of Object.keys(state.kingdoms).sort()) {
    const k = state.kingdoms[id]!;
    const def = content.kingdoms.find((d) => d.id === id);
    const cultures = def?.cultures ?? [];
    for (const g of k.generals) give(g, g.id, kingdomStages(g, cultures, content));
  }
  if (opts.princesses !== false) assignPrincesses(state, content);
  copyToReports(state);
}

/** 공주의 문화: 출신 왕국의 문화. 왕국이 아닌 곳(탈환 공주의 본거지)이면 첫 혈통 특성의 혈족 문화. */
function cultureOf(kingdomId: string, profile: RoyalProfile, content: Content): CultureId[] {
  const def = content.kingdoms.find((d) => d.id === kingdomId);
  if (def !== undefined) return [...def.cultures];
  const lineage = content.campaign.lineages.find((l) => l.trait === profile.traits[0]);
  return lineage === undefined ? [] : [lineage.culture];
}

/** 공주의 후보 단계: 출신 왕국의 문화 → 공주 풀 전체. */
function princessStages(cultures: readonly CultureId[]): Filter[] {
  const princess: Filter = (p) => p.pool === "princess";
  return [
    (p) => princess(p) && p.culture.some((c) => (cultures as readonly string[]).includes(c)),
    princess,
  ];
}

/** 신상이 있는 왕족(성년 공주)과 가문의 배우자에게 공주 초상을 붙인다. 열쇠는 왕족 id. */
function assignPrincesses(state: GameState, content: Content): void {
  const people: { id: string; kingdomId: string; profile: RoyalProfile }[] = [
    ...state.family.map((m) => ({ id: m.id, kingdomId: m.kingdomId, profile: m.profile })),
    ...Object.keys(state.kingdoms)
      .sort()
      .flatMap((kingdomId) =>
        state.kingdoms[kingdomId]!.royals.flatMap((r) =>
          r.profile === undefined ? [] : [{ id: r.id, kingdomId, profile: r.profile }],
        ),
      ),
  ];
  const used = new Set(
    people.map((x) => x.profile.portraitId).filter((id): id is string => id !== undefined),
  );
  for (const x of people) {
    if (x.profile.portraitId !== undefined) continue;
    const cultures = cultureOf(x.kingdomId, x.profile, content);
    const id = choose(x.id, princessStages(cultures), used, content);
    if (id === undefined) continue;
    x.profile.portraitId = id;
    used.add(id);
  }
}

/** 리포트(등급 2 이상)의 장군에 초상 id를 옮겨 적는다. 등급 4는 id로, 2·3은 이름으로 찾는다. */
function copyToReports(state: GameState): void {
  for (const [kingdomId, report] of Object.entries(state.intel)) {
    const generals = state.kingdoms[kingdomId]?.generals ?? [];
    const snap = report.snapshot;
    if (snap.level >= 2 && Array.isArray((snap as { generals?: unknown }).generals)) {
      for (const rg of (snap as ReportL2).generals) {
        if (rg.portraitId !== undefined) continue;
        const g = generals.find((x) => x.name === rg.name);
        if (g?.portraitId !== undefined) rg.portraitId = g.portraitId;
      }
    }
    if (snap.level === 4) {
      for (const eg of snap.exact.generals) {
        const g = generals.find((x) => x.id === eg.id);
        if (eg.portraitId === undefined && g?.portraitId !== undefined) {
          eg.portraitId = g.portraitId;
        }
      }
      // 등급 4의 공주(이름이 보인다). 찍은 뒤 가문에 든 공주는 가문에서 찾는다.
      const royals = state.kingdoms[kingdomId]?.royals ?? [];
      for (const p of snap.adultPrincesses) {
        if (p.portraitId !== undefined) continue;
        const id =
          royals.find((r) => r.id === p.royalId)?.profile?.portraitId ??
          state.family.find((m) => m.id === p.royalId)?.profile.portraitId;
        if (id !== undefined) p.portraitId = id;
      }
    }
  }
}
