import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { startBattle } from "@engine/battle/simulate";
import type { BattleSession, CellId, TroopId, UnitInput } from "@engine/battle/types";
import { createRng } from "@engine/rng";
import { substitutionAdvice } from "@game/substitutionAdvice";

/** T93 참모의 교체 제안: 언제 말하고, 어느 칸에 누구를 넣자고 하는가. */

const content = loadContent();
const { routAtOrBelow, maxRounds } = content.balance.outcome;

const unit = (id: string, troop: TroopId, cell: CellId, ability = 70): UnitInput => ({
  id,
  troop,
  cell,
  ability,
  cohesion: 50,
});

function open(reserves: UnitInput[]): BattleSession {
  const field = (side: string) =>
    content.tactics.bulwark.map((s) =>
      unit(`${side}-${s.cell}`, s.troop as TroopId, s.cell as CellId),
    );
  const input = { a: { units: field("a"), reserves }, b: { units: field("b") } };
  return startBattle(input, content, createRng(1));
}

const RESERVES = [
  unit("r-archer", "archer", "F1", 90),
  unit("r-shield", "shield", "F1"),
  unit("r-priest", "priest", "F1"),
];

function fell(session: BattleSession, ...cells: string[]): void {
  for (const u of session.units) if (u.side === "a" && cells.includes(u.cell)) u.alive = false;
}

type Extra = Partial<Omit<Parameters<typeof substitutionAdvice>[0], "session">>;
const ask = (session: BattleSession, more: Extra = {}) =>
  substitutionAdvice({
    units: session.units,
    session,
    side: "a",
    pending: [],
    dismissed: new Set(),
    ...more,
  });

describe("참모의 교체 제안 (T93)", () => {
  it("아무도 쓰러지지 않았으면 말하지 않는다. 처음부터 비워 둔 칸도 마찬가지다", () => {
    const s = open(RESERVES);
    expect(s.units.filter((u) => u.side === "a" && u.cell.startsWith("F")).length).toBeLessThan(7);
    expect(ask(s)).toBeUndefined();
  });

  it("전열이 비면 그 칸에 가장 알맞은 예비대를 권한다. 능력만 높은 궁수대가 아니다", () => {
    const s = open(RESERVES);
    fell(s, "F3");
    expect(ask(s)).toMatchObject({
      reason: "front",
      cell: "F3",
      fallenId: "a-F3",
      inReserveId: "r-shield",
    });
  });

  it("군대의 패주 기준이 따로 있으면 그 기준으로 센다(T113)", () => {
    const s = open(RESERVES);
    s.input = { ...s.input, a: { ...s.input.a, routAtOrBelow: 2 } };
    const { nearRout } = content.campaign.substitutionAdvice;
    const own = s.units.filter((u) => u.side === "a");
    for (const u of own.slice(2 + nearRout)) u.alive = false;
    expect(2 + nearRout).toBeLessThanOrEqual(routAtOrBelow);
    expect(ask(s)?.toRout).toBe(nearRout);
  });

  it("중열·후열은 패주가 가까울 때만 말한다", () => {
    const s = open(RESERVES);
    const back = s.units.filter((u) => u.side === "a" && !u.cell.startsWith("F"));
    fell(s, back[0]!.cell);
    expect(ask(s)).toBeUndefined();
    // 전열이 모두 남아 있어도 전체 수가 패주 문턱에 다가서면 말한다.
    const near = routAtOrBelow + content.campaign.substitutionAdvice.nearRout;
    const front = s.units.filter((u) => u.side === "a" && u.cell.startsWith("F"));
    const units = [...front, ...back.slice(1)].slice(0, near).concat(back[0]!);
    expect(ask(s, { units })).toMatchObject({ reason: "rout", cell: back[0]!.cell });
  });

  it("이미 패주했거나 마지막 라운드면 말하지 않는다", () => {
    const s = open(RESERVES);
    fell(s, "F3");
    s.round = maxRounds;
    expect(ask(s)).toBeUndefined();
    s.round = 1;
    const own = s.units.filter((u) => u.side === "a");
    for (const u of own.slice(routAtOrBelow)) u.alive = false;
    expect(ask(s)).toBeUndefined();
  });

  it("교체를 다 썼거나, 예비대가 없거나, 거절했거나, 그 칸을 이미 예약했으면 말하지 않는다", () => {
    const s = open(RESERVES);
    fell(s, "F3");
    expect(ask(s, { dismissed: new Set(["a-F3"]) })).toBeUndefined();
    const pending = [{ side: "a" as const, emptyCell: "F3" as const, inReserveId: "r-shield" }];
    expect(ask(s, { pending })).toBeUndefined();
    s.subsUsed.a = content.balance.substitution.maxSubs;
    expect(ask(s)).toBeUndefined();
    const bare = open([]);
    fell(bare, "F3");
    expect(ask(bare)).toBeUndefined();
  });

  it("보여 준 제안이 아직 맞으면 다른 칸이 비어도 바꾸지 않는다", () => {
    const s = open(RESERVES);
    fell(s, "F3", "F5");
    expect(ask(s)?.cell).toBe("F3");
    expect(ask(s, { keep: "a-F5" })?.cell).toBe("F5");
    expect(ask(s, { keep: "a-F5", dismissed: new Set(["a-F5"]) })?.cell).toBe("F3");
  });
});
