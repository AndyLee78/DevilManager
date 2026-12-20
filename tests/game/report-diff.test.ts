import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { t } from "@content/text";
import { createRng } from "@engine/rng";
import { arriveScouts, decayReport, fieldSighting, projectReport } from "@game/intel";
import { CURRENT_SAVE_VERSION } from "@game/migrations";
import { newGame } from "@game/newGame";
import { reportDiff } from "@game/reportDiff";
import { parseSave, serializeGame } from "@game/save";
import type { GameState, IntelLevel, IntelReport, KingdomState } from "@game/types";
import { ReportPanel } from "@ui/campaign/ReportPanel";

/** T64(개선 기획서 I-04): 지난 리포트를 한 장 남기고, 두 장에 적힌 것만 비교한다. */

const content = loadContent();
const ID = "bern";

function shot(k: KingdomState, level: IntelLevel, extra: Partial<IntelReport> = {}): IntelReport {
  return {
    kingdomId: k.id,
    level,
    takenAt: { year: 1, season: 0, week: 2 },
    takenLevel: level,
    detected: false,
    snapshot: projectReport(k, level, content, createRng(3)),
    ...extra,
  };
}

/** 이번 주에 정찰이 도착한다. */
function scout(s: GameState, kingdomId = ID, detected = false): void {
  s.pendingScouts.push({ kingdomId, kind: "scout", arriveWeek: s.clock.week, detected });
  arriveScouts(s, s.clock.week, content, createRng(5));
}

const html = (report: IntelReport, prev?: IntelReport) =>
  renderToStaticMarkup(
    createElement(ReportPanel, { title: "x", report, ...(prev === undefined ? {} : { prev }) }),
  );

describe("지난 리포트 보관", () => {
  it("첫 정찰에는 지난 리포트가 없고, 두 번째부터 바로 앞 것이 남는다", () => {
    const s = newGame(1, content);
    scout(s);
    expect(s.prevIntel).toEqual({});
    expect(html(s.intel[ID]!)).toContain(t("ui.compare.first"));
    const first = structuredClone(s.intel[ID]!);
    s.clock.week += 1;
    scout(s);
    expect(s.prevIntel[ID]).toEqual(first);
    expect(s.intel[ID]!.takenAt.week).toBe(s.clock.week);
  });

  it("왕국끼리 섞이지 않는다", () => {
    const s = newGame(1, content);
    scout(s);
    scout(s, "edel");
    expect(s.prevIntel).toEqual({});
    scout(s);
    expect(Object.keys(s.prevIntel)).toEqual([ID]);
    expect(s.prevIntel[ID]!.kingdomId).toBe(ID);
  });

  it("등급만 낡으면 기록을 더하지 않고, 비교 결과도 그대로다", () => {
    const s = newGame(1, content);
    scout(s);
    scout(s);
    const prev = structuredClone(s.prevIntel);
    const diff = reportDiff(s.prevIntel[ID]!, s.intel[ID]!);
    const level = s.intel[ID]!.level;
    decayReport(s, ID, 1, content);
    expect(s.intel[ID]!.level).toBeLessThan(level);
    expect(s.prevIntel).toEqual(prev);
    expect(reportDiff(s.prevIntel[ID]!, s.intel[ID]!)).toEqual(diff);
  });

  it("저장하고 불러와도 수집 시점과 비교가 같다", () => {
    const s = newGame(1, content);
    scout(s);
    s.clock.week += 1;
    scout(s);
    const r = parseSave(serializeGame(s), content);
    if (!r.ok) throw new Error(r.error);
    expect(r.state.prevIntel).toEqual(s.prevIntel);
    expect(reportDiff(r.state.prevIntel[ID]!, r.state.intel[ID]!)).toEqual(
      reportDiff(s.prevIntel[ID]!, s.intel[ID]!),
    );
  });

  it("세이브 13은 지난 리포트 없이 이어진다", () => {
    const s = newGame(1, content);
    scout(s);
    const raw = JSON.parse(serializeGame(s)) as Record<string, unknown>;
    raw.saveVersion = 13;
    delete raw.prevIntel;
    const r = parseSave(JSON.stringify(raw), content);
    if (!r.ok) throw new Error(r.error);
    expect(r.state.saveVersion).toBe(CURRENT_SAVE_VERSION);
    expect(r.state.prevIntel).toEqual({});
    expect(r.state.intel).toEqual(s.intel);
  });
});

describe("비교", () => {
  const base = () => newGame(1, content).kingdoms[ID]!;

  it("같은 왕국을 두 번 같은 등급으로 보면 변화가 없다(오차가 있는 등급 0·1도)", () => {
    const k = base();
    for (const level of [0, 1, 2, 3, 4] as const) {
      for (let seed = 1; seed <= 20; seed += 1) {
        const a = shot(k, level, { snapshot: projectReport(k, level, content, createRng(seed)) });
        const b = shot(k, level, {
          snapshot: projectReport(k, level, content, createRng(seed + 100)),
        });
        const d = reportDiff(a, b);
        expect(d.power.changed).toBe(false);
        if (d.troops.known) expect(d.troops.value).toEqual([]);
        if (d.units.known) expect(d.units.value).toEqual({ seen: [], unseen: [], trends: [] });
        if (d.cells.known) expect(d.cells.value).toEqual([]);
      }
    }
  });

  it("등급 3 다음 등급 2: 칸은 알 수 없음이고, 부대가 사라진 것으로 세지 않는다", () => {
    const k = base();
    const prev = shot(k, 3);
    const cur = shot(k, 2);
    const d = reportDiff(prev, cur);
    expect(d.cells).toEqual({ known: false, only: "past" });
    expect(d.units).toEqual({ known: true, value: { seen: [], unseen: [], trends: [] } });
    const page = html(cur, prev);
    expect(page).toContain(t("ui.compare.unknown.past"));
    // 지난 칸 배치는 기록으로 펼쳐 본다.
    expect(page).toContain("silo-grid");
    expect(page).toContain(t("ui.report.gridStale"));
  });

  it("부대가 빠지고 들어오고 연대가 구간을 넘게 바뀌면 그것만 적는다", () => {
    const k = base();
    const prev = shot(k, 3);
    const next = structuredClone(k);
    const cellIds = new Set(Object.values(next.formation.cells));
    const [x, y] = next.units.filter((u) => cellIds.has(u.id));
    x!.name = "새로 온 부대";
    y!.cohesion = y!.cohesion >= 50 ? y!.cohesion - 30 : y!.cohesion + 30;
    const d = reportDiff(prev, shot(next, 3));
    if (!d.units.known) throw new Error("units");
    expect(d.units.value.seen).toEqual(["새로 온 부대"]);
    expect(d.units.value.unseen).toEqual([k.units.find((u) => u.id === x!.id)!.name]);
    expect(d.units.value.trends.map((z) => z.name)).toEqual([y!.name]);
    expect(d.cells).toEqual({ known: true, value: [] });
  });

  it("야전에서 본 목록은 왕국 전체가 아니라서 목록을 비교하지 않는다", () => {
    const s = newGame(1, content);
    scout(s);
    const seen = Object.values(s.kingdoms[ID]!.formation.cells) as string[];
    fieldSighting(s, ID, seen, content);
    expect(s.intel[ID]!.sighting).toBe(true);
    const d = reportDiff(s.prevIntel[ID]!, s.intel[ID]!);
    expect(d.troops).toEqual({ known: false, only: "sighting" });
    expect(d.units).toEqual({ known: false, only: "sighting" });
  });

  it("발각 경고는 관측과 따로 적고, 숨은 편성이 바뀌어도 화면이 같다", () => {
    const s = newGame(1, content);
    scout(s);
    scout(s, ID, true);
    const page = html(s.intel[ID]!, s.prevIntel[ID]);
    expect(page).toContain(t("ui.compare.detected"));
    s.kingdoms[ID]!.units.forEach((u) => {
      u.cohesion = 99;
    });
    s.kingdoms[ID]!.formation = { cells: {}, reserves: [] };
    expect(html(s.intel[ID]!, s.prevIntel[ID])).toBe(page);
  });
});
