import type { Content, CultureId, PortraitDef } from "@content/schema";
import type { GameState, GeneralState, LineageId, ReportL2, TraitId } from "./types";

/**
 * 초상 배정. 기획서 24.3절, 초상 지침 1.1·7절.
 * - 플레이어의 시작 가신과 각성 장군은 악마 풀의 가신 몫(role "retainer"). 다 쓰면 혼혈 장군.
 * - 왕국 장군은 사람 장군 풀에서, 그 장군의 문화와 성별로 좁힌다(24.3절 2번). 나이대가 맞으면 먼저.
 * - 이미 다른 인물에게 배정된 초상은 뺀다(4번). 다 떨어지면 같은 조건에서 다시 쓴다(5번의 단순화).
 * - 성년 공주(신상이 있는 왕족)와 가문의 배우자는 공주 풀에서, 출신 왕국의 문화로 좁힌다.
 *   신상에 붙이므로 공주가 가문에 들어도 같은 얼굴이다.
 * - 성년 왕자와 왕자 장군은 왕자 풀에서 같은 식으로 고른다(T144). 장군이 되거나 망명해도 같은 얼굴이다.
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

/** 외교 혼인으로 보냈거나 볼모로 잡힌 우리 사람(T148). 얼굴을 다른 사람에게 주지 않는다. */
function abroad(state: GameState): GeneralState[] {
  return [
    ...(state.alliance === undefined ? [] : [state.alliance.person]),
    ...(state.captives ?? []).map((c) => c.person),
  ];
}

/**
 * 초상이 없는 장군과 성년 왕족·배우자에게 초상을 붙이고, 리포트 속 같은 사람에게도 옮겨 적는다.
 * `princesses: false`는 장군만(세이브 5 → 6처럼 공주 초상이 없던 때의 단계를 재현할 때).
 */
export function assignPortraits(
  state: GameState,
  content: Content,
  opts: { princesses?: boolean } = {},
): void {
  const all = [
    ...state.player.generals,
    ...abroad(state),
    ...Object.keys(state.kingdoms)
      .sort()
      .flatMap((id) => state.kingdoms[id]!.generals),
  ];
  const kings = Object.values(state.territories).flatMap((t) => t.king ?? []);
  const used = new Set(
    [...all, ...kings].map((g) => g.portraitId).filter((id): id is string => id !== undefined),
  );
  const give = (g: GeneralState, key: string, stages: readonly Filter[]) => {
    if (g.portraitId !== undefined) return;
    const id = choose(key, stages, used, content);
    if (id === undefined) return;
    g.portraitId = id;
    used.add(id);
  };
  for (const g of state.player.generals) {
    // 왕자는 악마가 아니다. assignPrinces가 왕자 풀에서 붙인다.
    if (g.origin !== "prince") give(g, `${state.seed}:${g.id}`, playerStages());
  }
  for (const id of Object.keys(state.kingdoms).sort()) {
    const k = state.kingdoms[id]!;
    const def = content.kingdoms.find((d) => d.id === id);
    const cultures = def?.cultures ?? [];
    for (const g of k.generals) {
      if (g.origin !== "prince") give(g, g.id, kingdomStages(g, cultures, content));
    }
  }
  if (opts.princesses !== false) {
    assignPrincesses(state, content);
    assignPrinces(state, content);
  }
  copyToReports(state);
}

/** 왕족의 문화: 출신 왕국의 문화. 왕국이 아닌 곳(탈환 공주의 본거지)이면 첫 혈통 특성의 혈족 문화. */
function cultureOf(kingdomId: string, trait: TraitId | undefined, content: Content): CultureId[] {
  const def = content.kingdoms.find((d) => d.id === kingdomId);
  if (def !== undefined) return [...def.cultures];
  const lineage = content.campaign.lineages.find((l) => l.trait === trait);
  return lineage === undefined ? [] : [lineage.culture];
}

/** 왕족의 후보 단계: 출신 왕국의 문화 → 그 풀 전체. */
function royalStages(pool: "princess" | "prince", cultures: readonly CultureId[]): Filter[] {
  const royal: Filter = (p) => p.pool === pool;
  return [
    (p) => royal(p) && p.culture.some((c) => (cultures as readonly string[]).includes(c)),
    royal,
  ];
}

interface RoyalFace {
  id: string;
  kingdomId: string;
  trait: TraitId | undefined;
  /** 초상 id를 적는 곳: 신상이나 장군. */
  holder: { portraitId?: string };
}

/** 아직 초상이 없는 왕족에게 그 풀의 초상을 붙인다. 열쇠는 왕족 id다. */
function giveRoyals(people: RoyalFace[], pool: "princess" | "prince", content: Content): void {
  const used = new Set(
    people.map((x) => x.holder.portraitId).filter((id): id is string => id !== undefined),
  );
  for (const x of people) {
    if (x.holder.portraitId !== undefined) continue;
    const cultures = cultureOf(x.kingdomId, x.trait, content);
    const id = choose(x.id, royalStages(pool, cultures), used, content);
    if (id === undefined) continue;
    x.holder.portraitId = id;
    used.add(id);
  }
}

/** 신상이 있는 왕족(성년 공주)과 가문의 배우자에게 공주 초상을 붙인다. */
function assignPrincesses(state: GameState, content: Content): void {
  const people: RoyalFace[] = state.family.map((m) => ({
    id: m.id,
    kingdomId: m.kingdomId,
    trait: m.profile.traits[0],
    holder: m.profile,
  }));
  for (const kingdomId of Object.keys(state.kingdoms).sort()) {
    for (const { id, profile } of state.kingdoms[kingdomId]!.royals) {
      if (profile === undefined) continue;
      people.push({ id, kingdomId, trait: profile.traits[0], holder: profile });
    }
  }
  giveRoyals(people, "princess", content);
}

/** 왕자 장군(우리에게 온 사람과 돌아간 사람)과 왕국의 성년 왕자에게 왕자 초상을 붙인다. */
function assignPrinces(state: GameState, content: Content): void {
  const people: RoyalFace[] = [];
  const addGenerals = (generals: GeneralState[], fallback: string) => {
    for (const g of generals) {
      if (g.origin !== "prince") continue;
      people.push({
        id: g.id,
        kingdomId: g.homeland ?? fallback,
        trait: g.traits?.[0],
        holder: g,
      });
    }
  };
  // 괴뢰 왕조의 왕(T149): 얼굴을 다른 왕자에게 주지 않게 적어 둔다.
  for (const { kingdomId, king } of Object.values(state.territories)) {
    if (king?.portraitId === undefined) continue;
    people.push({ id: king.id, kingdomId, trait: undefined, holder: king });
  }
  addGenerals([...state.player.generals, ...abroad(state)], "");
  for (const kingdomId of Object.keys(state.kingdoms).sort()) {
    const k = state.kingdoms[kingdomId]!;
    addGenerals(k.generals, kingdomId);
    for (const { id, prince } of k.royals) {
      if (prince === undefined) continue;
      people.push({ id, kingdomId, trait: prince.traits[0], holder: prince });
    }
  }
  giveRoyals(people, "prince", content);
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
      // 등급 4의 왕족(이름이 보인다). 찍은 뒤 가문에 든 공주는 가문에서 찾는다.
      const royals = state.kingdoms[kingdomId]?.royals ?? [];
      for (const p of snap.adultPrincesses) {
        if (p.portraitId !== undefined) continue;
        const id =
          royals.find((r) => r.id === p.royalId)?.profile?.portraitId ??
          state.family.find((m) => m.id === p.royalId)?.profile.portraitId;
        if (id !== undefined) p.portraitId = id;
      }
      for (const p of snap.adultPrinces ?? []) {
        if (p.portraitId !== undefined) continue;
        const id =
          royals.find((r) => r.id === p.royalId)?.prince?.portraitId ??
          state.player.generals.find((g) => g.id === p.royalId)?.portraitId;
        if (id !== undefined) p.portraitId = id;
      }
    }
  }
}
