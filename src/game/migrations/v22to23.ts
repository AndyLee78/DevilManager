/**
 * 세이브 22 → 23: 부대 전통(T124, Q-068).
 *
 * 남아 있는 기록만 쓴다. 연대기의 공성 승리와 용사 격퇴에 나온 부대는 그때의 전통을 얻는다. 떠난 부대도
 * 연대기에는 남는다. 용병은 뺀다. 창설 연도와 이탈은 기록이 없어 버전을 올린 때부터 센다.
 * 장군 셋과 창설 10년은 다음 전투나 봄에 게임이 판정한다.
 */

type Raw = Record<string, unknown>;

interface RawEvent {
  id: string;
  when: { year: number; season: number; week: number };
  kind: string;
  place?: string;
  units?: number[];
  tradition?: string;
}
interface RawUnit extends Raw {
  id: string;
  name: string;
}

const FROM: Readonly<Record<string, string>> = {
  siegeWon: "underWalls",
  heroesWon: "heroHunter",
};

export function migrateV22toV23(raw: Raw): Raw {
  const next = structuredClone(raw);
  const clock = next.clock as RawEvent["when"];
  const units = (next.player as { units: RawUnit[] }).units;
  const c = next.chronicle as {
    events: RawEvent[];
    names: { no: number; kind: string; id: string; name: string; gone?: true }[];
  };
  const own = units.filter((u) => u.mercenary === undefined);
  for (const u of own) u.since = clock.year;

  const unitOf = new Map(
    c.names
      .filter((n) => n.kind === "unit" && n.gone !== true)
      .map((n) => [n.no, units.find((u) => u.id === n.id && u.name === n.name)]),
  );
  const hired = new Set(
    c.events.filter((e) => e.kind === "unitLeft").flatMap((e) => e.units ?? []),
  );
  for (const [no, u] of unitOf) if (u?.mercenary !== undefined) hired.add(no);

  const have = new Set<string>();
  c.events = c.events.flatMap((e) => {
    const tradition = FROM[e.kind];
    if (tradition === undefined) return [e];
    const fresh = (e.units ?? []).filter((no) => !hired.has(no) && !have.has(`${tradition}/${no}`));
    if (fresh.length === 0) return [e];
    for (const no of fresh) {
      have.add(`${tradition}/${no}`);
      const unit = unitOf.get(no);
      if (unit === undefined) continue;
      const list = ((unit.traditions as unknown[] | undefined) ?? []).concat({
        id: tradition,
        at: { ...e.when },
        ...(e.place === undefined ? {} : { place: e.place }),
      });
      unit.traditions = list;
    }
    const w = e.when;
    return [
      e,
      {
        id: `tradition/${tradition}:${w.year}.${w.season}.${w.week}:${e.place ?? ""}`,
        when: { ...w },
        kind: "tradition",
        tradition,
        ...(e.place === undefined ? {} : { place: e.place }),
        units: fresh,
      },
    ];
  });
  return next;
}
