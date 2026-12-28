import type {
  ChronicleEvent,
  ChronicleKind,
  ChronicleName,
  ChronicleState,
  ChronicleTenure,
  Clock,
  GameState,
  UnitTradition,
} from "./types";

/**
 * 연대기(T70, 개선 기획서 I-10). 내 군대와 가문에 일어난 일만 영구히 남긴다. 능력에는 쓰지 않는다.
 *
 * - 사건(events): 고유 번호로 한 번만 기록한다. 일어난 차례로 쌓인다.
 * - 이름(names): 부대와 사람에게 연대기 번호를 주고 그때의 이름을 남긴다. 게임의 부대·장군 id는
 *   떠난 뒤 새 부대가 다시 쓸 수 있으므로(nextUnitId) 사건은 id가 아니라 이 번호를 가리킨다.
 * - 재임(tenures): 부대와 지휘관. 배속을 바꾸는 곳마다 적지 않고 syncChronicle이 지금 배속과 맞춘다.
 *
 * 모두 state를 직접 바꾼다(호출하는 쪽이 복사본을 넘긴다).
 */

export function emptyChronicle(): ChronicleState {
  return { events: [], names: [], tenures: [] };
}

/** 왕국과의 전투. */
export const BATTLE_KINDS: ReadonlySet<ChronicleKind> = new Set<ChronicleKind>([
  "fieldWon",
  "fieldLost",
  "siegeWon",
  "siegeLost",
  "rebellionWon",
  "rebellionLost",
  "coalitionWon",
  "coalitionLost",
  "heroesWon",
  "heroesLost",
]);

interface Named {
  id: string;
  name: string;
}

function findName(
  c: ChronicleState,
  kind: ChronicleName["kind"],
  who: Named,
): ChronicleName | undefined {
  return c.names.find(
    (n) => n.gone !== true && n.kind === kind && n.id === who.id && n.name === who.name,
  );
}

function register(c: ChronicleState, kind: ChronicleName["kind"], who: Named): ChronicleName {
  const known = findName(c, kind, who);
  if (known !== undefined) return known;
  const entry: ChronicleName = { no: c.names.length + 1, kind, id: who.id, name: who.name };
  c.names.push(entry);
  return entry;
}

function sameClock(a: Clock | undefined, b: Clock): boolean {
  return a !== undefined && a.year === b.year && a.season === b.season && a.week === b.week;
}

/** 사건 하나를 남긴다. 같은 때, 같은 곳, 같은 사람의 같은 사건은 다시 남기지 않는다. */
export function chronicle(
  state: GameState,
  kind: ChronicleKind,
  opts: {
    place?: string;
    units?: readonly Named[];
    people?: readonly Named[];
    tradition?: UnitTradition["id"];
    relic?: string;
  } = {},
): void {
  const c = state.chronicle;
  const units = (opts.units ?? []).map((u) => register(c, "unit", u).no);
  const people = (opts.people ?? []).map((p) => register(c, "person", p).no);
  const w = state.clock;
  // 곳이 있는 사건은 곳으로, 없는 사건은 첫 사람이나 부대로 가른다.
  const about = opts.place ?? `${people[0] ?? ""}/${units[0] ?? ""}`;
  const what = opts.tradition === undefined ? kind : `${kind}/${opts.tradition}`;
  const id = `${what}:${w.year}.${w.season}.${w.week}:${about}`;
  if (c.events.some((e) => e.id === id)) return;
  const event: ChronicleEvent = { id, when: { ...w }, kind };
  if (opts.tradition !== undefined) event.tradition = opts.tradition;
  if (opts.relic !== undefined) event.relic = opts.relic;
  if (opts.place !== undefined) event.place = opts.place;
  if (units.length > 0) event.units = units;
  if (people.length > 0) event.people = people;
  c.events.push(event);
}

/**
 * 이긴 전투에서 우리 군의 첫 승리를 거둔 부대들. 세이브 15까지의 부대는 지난 승리를 알 수 없어
 * firstWinDone으로 시작하므로 남기지 않는다.
 */
export function chronicleFirstWins(
  state: GameState,
  sortie: ReadonlySet<string>,
  place?: string,
): void {
  const fresh = state.player.units.filter((u) => {
    if (!sortie.has(u.id)) return false;
    const entry = register(state.chronicle, "unit", u);
    if (entry.firstWinDone === true) return false;
    entry.firstWinDone = true;
    return true;
  });
  if (fresh.length === 0) return;
  chronicle(state, "firstWin", { ...(place === undefined ? {} : { place }), units: fresh });
}

/**
 * 왕국과의 전투. before는 전투 전 상태(쓰러진 장군도 그 전투를 지휘했다). 던전 전투는 부르지 않는다.
 * 첫 승리는 따로 chronicleFirstWins가 남긴다.
 */
export function chronicleBattle(
  state: GameState,
  before: Pick<GameState, "player">,
  kind: ChronicleKind,
  place: string,
  sortie: ReadonlySet<string>,
): void {
  const units = before.player.units.filter((u) => sortie.has(u.id));
  const led = new Set(units.flatMap((u) => (u.generalId === undefined ? [] : [u.generalId])));
  chronicle(state, kind, {
    place,
    units,
    people: before.player.generals.filter((g) => led.has(g.id)),
  });
}

/**
 * 최종전(T108). 그 원정에 선 부대와 지휘관을 적는다: 마지막 왕국에서 가장 최근에 이긴 야전과 공성에 나온
 * 번호를 합친다. 쓰러진 장군도 남도록 이름을 새로 등록하지 않고 번호를 그대로 옮긴다.
 */
export function chronicleFinale(state: GameState, place: string): void {
  const c = state.chronicle;
  const won = (kind: ChronicleKind) =>
    c.events.filter((e) => e.kind === kind && e.place === place).at(-1);
  const fights = [won("fieldWon"), won("siegeWon")];
  const merge = (pick: (e: ChronicleEvent) => number[] | undefined) => [
    ...new Set(fights.flatMap((e) => (e === undefined ? [] : (pick(e) ?? [])))),
  ];
  chronicle(state, "finale", { place });
  const event = c.events.at(-1)!;
  const units = merge((e) => e.units);
  const people = merge((e) => e.people);
  if (units.length > 0) event.units = units;
  if (people.length > 0) event.people = people;
}

/**
 * 지금 배속과 재임 기록을 맞춘다. 끝난 재임을 닫고, 떠난 부대와 사람에 표시를 달고, 새 재임을 연다.
 * 몇 번을 불러도 결과가 같다. 배속, 전투, 매각, 계절 끝 뒤에 부른다.
 */
export function syncChronicle(state: GameState): void {
  const c = state.chronicle;
  const now = state.clock;
  const { units, generals } = state.player;
  const byNo = new Map(c.names.map((n) => [n.no, n]));
  const unitOf = (n: ChronicleName) => units.find((u) => u.id === n.id && u.name === n.name);
  const generalOf = (n: ChronicleName) => generals.find((g) => g.id === n.id && g.name === n.name);

  c.tenures = c.tenures.filter((x) => {
    if (x.to !== undefined) return true;
    const un = byNo.get(x.unit)!;
    const gn = byNo.get(x.general)!;
    const unit = un.gone === true ? undefined : unitOf(un);
    const general = gn.gone === true ? undefined : generalOf(gn);
    if (unit !== undefined && general !== undefined && unit.generalId === general.id) return true;
    x.to = { ...now };
    x.end =
      general === undefined
        ? "fell"
        : general.retired
          ? "retired"
          : unit === undefined
            ? "unitGone"
            : "moved";
    // 같은 주에 붙였다 뗀 것은 싸우지 않았으면 남기지 않는다.
    const fought = c.events.some(
      (e) =>
        BATTLE_KINDS.has(e.kind) && sameClock(e.when, now) && e.units?.includes(x.unit) === true,
    );
    return !sameClock(x.from, now) || x.end !== "moved" || fought;
  });

  const people = [
    ...generals,
    ...(state.children ?? []),
    ...state.family.map((m) => ({ id: m.id, name: m.profile.name })),
  ];
  for (const n of c.names) {
    if (n.gone === true) continue;
    const alive =
      n.kind === "unit"
        ? unitOf(n) !== undefined
        : people.some((p) => p.id === n.id && p.name === n.name);
    if (!alive) n.gone = true;
  }

  for (const u of units) {
    if (u.generalId === undefined) continue;
    const g = generals.find((x) => x.id === u.generalId);
    if (g === undefined) continue;
    const unit = register(c, "unit", u).no;
    if (c.tenures.some((x) => x.unit === unit && x.to === undefined)) continue;
    c.tenures.push({ unit, general: register(c, "person", g).no, from: { ...now } });
  }
}

/** 연대기 번호의 이름. */
export function chronicleName(c: ChronicleState, no: number): string {
  return c.names.find((n) => n.no === no)?.name ?? "";
}

/** 지금 부대나 사람의 연대기 번호. 아직 아무 일도 없었으면 undefined. */
export function chronicleNo(
  c: ChronicleState,
  kind: ChronicleName["kind"],
  who: Named,
): number | undefined {
  return findName(c, kind, who)?.no;
}

export function chronicleUnitNo(c: ChronicleState, unit: Named): number | undefined {
  return chronicleNo(c, "unit", unit);
}

/** 부대 역사: 첫 승리, 역대 지휘관, 왕국과의 전투. 차례는 일어난 차례다. */
export interface UnitHistory {
  firstWin?: ChronicleEvent;
  commanders: ChronicleTenure[];
  battles: ChronicleEvent[];
  /** 얻은 전통(T125). 원한처럼 나중에 사라진 것도 남는다. */
  traditions: ChronicleEvent[];
}

export function unitHistory(c: ChronicleState, no: number): UnitHistory {
  const own = c.events.filter((e) => e.units?.includes(no) === true);
  const firstWin = own.find((e) => e.kind === "firstWin");
  return {
    ...(firstWin === undefined ? {} : { firstWin }),
    commanders: c.tenures.filter((x) => x.unit === no),
    battles: own.filter((e) => BATTLE_KINDS.has(e.kind)),
    traditions: own.filter((e) => e.kind === "tradition"),
  };
}

/** 떠난 부대(매각, 계약 끝). 나중에 떠난 부대가 앞에 온다. */
export function goneUnits(c: ChronicleState): ChronicleName[] {
  const left = c.events.filter((e) => e.kind === "unitSold" || e.kind === "unitLeft");
  return left
    .flatMap((e) => e.units ?? [])
    .reverse()
    .flatMap((no) => c.names.filter((n) => n.no === no));
}
