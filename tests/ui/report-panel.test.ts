import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { t } from "@content/text";
import { createRng } from "@engine/rng";
import { projectReport } from "@game/intel";
import { newGame } from "@game/newGame";
import type { IntelLevel, IntelReport } from "@game/types";
import { ReportPanel } from "@ui/campaign/ReportPanel";

/** 2단계 T21 완료 기준: 등급 0~3 리포트가 표대로 보인다(기획서 11.2절). */

const content = loadContent();
const kingdom = newGame(1, content).kingdoms.bern!;

function report(level: IntelLevel, extra: Partial<IntelReport> = {}): IntelReport {
  return {
    kingdomId: "bern",
    level,
    takenAt: { year: 1, season: 0, week: 2 },
    takenLevel: level,
    detected: false,
    snapshot: projectReport(kingdom, level, content, createRng(3)),
    ...extra,
  };
}

function html(r: IntelReport | undefined): string {
  return renderToStaticMarkup(createElement(ReportPanel, { title: "x", report: r }));
}

const count = (s: string, needle: string) => s.split(needle).length - 1;
const fielded = Object.keys(kingdom.formation.cells).length;
const firstUnit = kingdom.units[0]!.name;

describe("리포트 화면 (기획서 11.2절 표)", () => {
  it("리포트가 없으면 안개와 「정찰한 적이 없다」", () => {
    const h = html(undefined);
    expect(h).toContain(t("ui.report.none"));
    expect(h).toContain(t("ui.report.fog0"));
    expect(h).not.toContain("silo-grid");
  });

  it("등급 0: 전력 눈금 ±1만, 병종·전술·부대는 잠김", () => {
    const h = html(report(0));
    expect(h).toContain("maybe");
    expect(h).toContain(t("ui.report.g1Locked"));
    expect(h).toContain(t("ui.report.g2Locked"));
    expect(h).toContain(t("ui.report.fog0"));
    expect(h).not.toContain(firstUnit);
  });

  it("등급 1: 병종 수(±1 구간)와 재정, 칸과 부대 이름은 없음", () => {
    const h = html(report(1));
    expect(h).toContain(t("treasury.normal"));
    expect(h).toContain(t("ui.report.fog1"));
    expect(h).toContain(t("ui.report.g2Locked"));
    expect(h).not.toContain(firstUnit);
    expect(h).not.toContain("silo-grid");
  });

  it("등급 2: 부대 목록(칸은 ?)과 자주 쓰는 전술, 칸 배치는 없음", () => {
    const h = html(report(2));
    expect(h).toContain(t("ui.report.formationList"));
    expect(h).toContain(t("ui.report.usualTactic"));
    expect(h).toContain(firstUnit);
    expect(count(h, '<span class="faint">?</span>')).toBe(kingdom.units.length);
    expect(h).not.toContain("silo-grid");
    for (const cell of Object.keys(kingdom.formation.cells)) {
      expect(h).not.toContain(`>${cell}<`);
    }
  });

  it("등급 3: 21칸 실루엣 격자에 출전 부대가 서 있다", () => {
    const h = html(report(3));
    expect(h).toContain("silo-grid");
    expect(count(h, "silo-figs")).toBe(fielded);
    expect(h).toContain(t("ui.report.gridFresh"));
  });

  it("낡은 등급 3과 발각: 빗금 칸, 다를 수 있다는 경고, 발각 도장", () => {
    const stale = html(report(3, { level: 2 }));
    expect(stale).toContain('class="stale"');
    expect(stale).toContain(t("ui.report.stale"));
    expect(stale).toContain(t("ui.report.gridStale"));
    const spotted = html(report(3, { level: 2, detected: true }));
    expect(spotted).toContain(t("ui.report.detectedNote"));
    expect(spotted).toContain("stamp");
  });
});
