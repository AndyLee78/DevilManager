import type { Content } from "@content/schema";
import { BATTLE_KINDS, chronicleFinale } from "./chronicle";
import { independentKingdoms } from "./finale";
import type { ChronicleEvent, ChronicleTenure, Clock, EndingKind, GameState } from "./types";

/**
 * 엔딩의 판정과 기록(작업 지시서-최종전 T108, 기획서 21장, Q-046·Q-047).
 * 마지막 왕국을 점령한 뒤 한 번만 정한다. 화면에 쓸 요약은 저장된 연대기에서 계산하고 따로 쌓지 않는다.
 */

function territoryCounts(state: GameState): { ruined: number; vassal: number } {
  const all = Object.values(state.territories);
  const ruined = all.filter((t) => t.status === "ruined").length;
  return { ruined, vassal: all.length - ruined };
}

/**
 * 지금 영지로 가르는 엔딩. 한쪽이 전체의 campaign.ending.share(3분의 2) 이상이면 그쪽, 아니면 두 왕좌.
 * 비율은 정수 둘로 견줘 소수 오차가 없다.
 */
export function endingKind(state: GameState, content: Content): EndingKind {
  const { ruined, vassal } = territoryCounts(state);
  const { part, whole } = content.campaign.ending.share;
  const enough = (n: number) => n * whole >= (ruined + vassal) * part;
  if (enough(ruined)) return "ruins";
  if (enough(vassal)) return "bloodline";
  return "twoThrones";
}

/**
 * 방금 점령한 왕국이 마지막이었으면 엔딩을 정하고 연대기에 최종전을 남긴다. state를 직접 바꾼다.
 * 이미 정했으면 아무것도 하지 않는다(뒤에 속국이 독립했다가 다시 점령돼도 그대로다).
 */
export function settleEnding(state: GameState, kingdomId: string, content: Content): void {
  if (state.ending !== undefined || independentKingdoms(state, content).length > 0) return;
  state.ending = {
    kind: endingKind(state, content),
    when: { ...state.clock },
    kingdomId,
    ...territoryCounts(state),
  };
  chronicleFinale(state, kingdomId);
}

/** 엔딩 화면의 기록. 부대와 사람은 연대기 번호(ChronicleName.no)다. */
export interface EndingSummary {
  kind: EndingKind;
  /** 걸린 햇수: 몇 년 차에 끝났는가. */
  years: number;
  kingdomId: string;
  ruined: number;
  vassal: number;
  /** 엔딩 때 속국이던 왕국. 연대기를 시작하기 전에 점령한 곳은 알 수 없어 빠진다. */
  vassals: string[];
  /** 엔딩 때 동맹이던 왕국(T148). */
  ally?: string;
  /** 최종전에 선 부대 가운데 기록이 가장 오래된 부대. 같으면 왕국과 더 많이 싸운 부대다. */
  oldestUnit?: { no: number; battles: number };
  /** 최종전에 선 장군. */
  commanders: number[];
  /** 그때까지 장군이 된 가문의 아이. */
  children: number[];
}

function clockIndex(c: Clock): number {
  // 때의 앞뒤만 견준다. 자리수는 계절 4개, 한 계절의 주 수보다 넉넉하면 된다.
  return (c.year * 4 + c.season) * 100 + c.week;
}

/** 저장된 엔딩의 요약. 엔딩 뒤에 이어서 다스려도 바뀌지 않는다. 엔딩이 없으면 undefined. */
export function endingSummary(state: GameState): EndingSummary | undefined {
  const e = state.ending;
  if (e === undefined) return undefined;
  const { events, tenures } = state.chronicle;
  const at = events.findIndex((x) => x.kind === "finale");
  const finale = events[at];
  const past = events.slice(0, at + 1);
  const units = (finale?.units ?? []).map((no) => ({
    no,
    since: firstTrace(
      past.filter((x) => x.units?.includes(no) === true).map((x) => x.when),
      tenures.filter((x) => x.unit === no),
    ),
    battles: past.filter((x) => BATTLE_KINDS.has(x.kind) && x.units?.includes(no) === true).length,
  }));
  const ally = allyAt(past);
  const oldest = units.sort((a, b) => a.since - b.since || b.battles - a.battles || a.no - b.no)[0];
  return {
    kind: e.kind,
    years: e.when.year,
    kingdomId: e.kingdomId,
    ruined: e.ruined,
    vassal: e.vassal,
    vassals: vassalsAt(past),
    ...(ally === undefined ? {} : { ally }),
    ...(oldest === undefined ? {} : { oldestUnit: { no: oldest.no, battles: oldest.battles } }),
    commanders: finale?.people ?? [],
    children: past.filter((x) => x.kind === "grown").flatMap((x) => x.people ?? []),
  };
}

/** 사건을 차례로 따라가, 끝에 속국으로 남은 왕국을 점령한 차례로 준다. */
function vassalsAt(events: readonly ChronicleEvent[]): string[] {
  const left = new Set<string>();
  for (const e of events) {
    if (e.place === undefined) continue;
    if (e.kind === "vassal" || e.kind === "puppet") left.add(e.place);
    else if (e.kind === "ruined" || e.kind === "independence") left.delete(e.place);
  }
  return [...left];
}

/** 끝에 동맹으로 남은 왕국. 동맹은 한 번에 하나다. */
function allyAt(events: readonly ChronicleEvent[]): string | undefined {
  const last = events.filter((e) => e.kind === "allied" || e.kind === "allianceBroken").at(-1);
  return last?.kind === "allied" ? last.place : undefined;
}

/** 부대가 기록에 처음 나온 때. from이 없는 재임은 기록을 시작하기 전부터다. */
function firstTrace(events: readonly Clock[], own: readonly ChronicleTenure[]): number {
  return Math.min(
    ...events.map(clockIndex),
    ...own.map((x) => (x.from === undefined ? -1 : clockIndex(x.from))),
  );
}

/** 엔딩이 정해진 바로 그 주인가. 화면이 이어하기에서 엔딩을 다시 보일지 가른다. */
export function endingNow(state: GameState): boolean {
  const w = state.ending?.when;
  return w !== undefined && clockIndex(w) === clockIndex(state.clock);
}
