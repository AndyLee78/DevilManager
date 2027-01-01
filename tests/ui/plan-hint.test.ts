import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { LOCALES, setLocale, t } from "@content/text";
import type { CellId } from "@engine/battle/types";
import { deployView, type DeployView } from "@game/deployView";
import { TACTIC_IDS } from "@game/formation";
import { newGame } from "@game/newGame";
import { planHint, planReason, type PlanHint } from "@game/planHint";
import { countersAt } from "@game/tacticAdvice";
import type { TacticId } from "@game/types";
import { PlanStep, type TacticOption } from "@ui/campaign/TacticPanel";

/** T160: 작전 고르기의 첫 줄이 무엇을 왜 고를지 알려 준다. */

const content = loadContent();
const plain = (html: string) => html.replace(/<[^>]+>/g, "");
const shape = (tactic: TacticId) =>
  Object.fromEntries(content.tactics[tactic].map((s, i) => [s.cell, `u${i}`])) as Partial<
    Record<CellId, string>
  >;

/** 우리 연대가 모두 같고, 적은 자주 쓰는 전술만 아는 배치 화면. 병종은 fit의 예시 배치대로다. */
function view(cohesion: number, usualTactic?: TacticId, fit: TacticId = "bulwark"): DeployView {
  const base = deployView(newGame(1, content), content)!;
  return {
    ...base,
    targetKind: "kingdom",
    pool: content.tactics[fit].map((s, i) => ({
      id: `u${i}`,
      name: "",
      troop: s.troop,
      ability: 60,
      cohesion,
    })),
    formation: { cells: shape(fit), reserves: [] },
    enemy: {
      kind: "fog",
      level: usualTactic === undefined ? 0 : 2,
      ...(usualTactic === undefined ? {} : { usualTactic }),
    },
  };
}

afterEach(() => {
  setLocale("ko");
});

describe("무엇을 권하는가", () => {
  it("적의 전술을 알면 그 연대에서 이기는 전술을 권한다", () => {
    expect(planHint(view(60, "wedge"), shape("wings"), content)).toEqual({
      kind: "better",
      tactics: ["bulwark"],
      enemy: "wedge",
    });
    // 연대가 낮으면 상성이 뒤집힌다.
    expect(planHint(view(20, "bulwark", "wedge"), shape("wings"), content)).toMatchObject({
      tactics: ["wedge"],
    });
  });

  it("뚜렷이 이기는 기본 전술이 없으면 사선 둘을 권한다", () => {
    expect(countersAt(25, content).wedge).toBeUndefined();
    expect(planHint(view(25, "wedge"), shape("wings"), content)).toEqual({
      kind: "better",
      tactics: ["obliqueLeft", "obliqueRight"],
      enemy: "wedge",
    });
  });

  it("지금 편성이 이미 유리하면 그대로 두라고 한다", () => {
    expect(planHint(view(60, "wedge"), shape("bulwark"), content).kind).toBe("already");
    expect(planHint(view(60, "wedge", "obliqueLeft"), shape("obliqueLeft"), content).kind).toBe(
      "already",
    );
    // 같은 쪽에 몰린 사선끼리는 유리하지 않다.
    expect(planHint(view(60, "obliqueLeft"), shape("obliqueLeft"), content)).toMatchObject({
      kind: "better",
      tactics: ["obliqueRight"],
    });
  });

  it("모르는 적, 던전, 용사는 전술을 권하지 않는다", () => {
    const now = shape("wings");
    expect(planHint(view(60), now, content)).toEqual({ kind: "unknown" });
    expect(planHint({ ...view(60), targetKind: "dungeon" }, now, content).kind).toBe("dungeon");
    expect(planHint({ ...view(60, "wedge"), targetKind: "heroes" }, now, content).kind).toBe(
      "heroes",
    );
  });
});

describe("까닭과 화면", () => {
  it("데이터에 있는 상성마다 두 언어의 까닭이 있다", () => {
    const pairs = content.campaign.tacticMatchups.flatMap(({ counters }) =>
      (Object.entries(counters) as [TacticId, TacticId][]).map(([foe, ours]) =>
        planReason(ours, foe),
      ),
    );
    for (const locale of LOCALES) {
      setLocale(locale);
      for (const reason of [...pairs, planReason("obliqueLeft", "wedge")]) {
        const key = `ui.deploy.plan.why.${reason}`;
        expect(t(key), key).not.toBe(key);
      }
    }
  });

  const options: TacticOption[] = TACTIC_IDS.map((tactic) => ({
    tactic,
    cells: shape(tactic),
    current: tactic === "wings",
  }));
  const page = (hint: PlanHint) =>
    renderToStaticMarkup(
      createElement(PlanStep, {
        advice: {
          ours: 60,
          counters: countersAt(60, content),
          picks: [],
          out: {},
          ...("enemy" in hint ? { enemy: { tactic: hint.enemy, seen: false } } : {}),
        },
        hint,
        options,
        onApply: () => undefined,
        onSkip: () => undefined,
      }),
    );

  it("권하는 전술에만 금테를 두르고 까닭을 적는다", () => {
    const html = page({ kind: "better", tactics: ["bulwark"], enemy: "wedge" });
    expect(html.match(/<li class="good"/g)).toHaveLength(1);
    expect(html).not.toContain("plan-good");
    expect(plain(html)).toContain(t("ui.deploy.plan.better", { tactic: t("tactic.bulwark") }));
    expect(html).toContain(t("ui.deploy.plan.why.bulwark.wedge"));
    expect(
      page({ kind: "better", tactics: ["obliqueLeft", "obliqueRight"], enemy: "wedge" }).match(
        /<li class="good"/g,
      ),
    ).toHaveLength(2);
  });

  it("상성이 이기는 전술을 권하지 않을 때는 그 까닭을 적는다 (T174)", () => {
    for (const locale of LOCALES) {
      setLocale(locale);
      const passed = { tactic: "bulwark", out: 3 } as const;
      const line = t("ui.deploy.plan.passed", { tactic: t("tactic.bulwark"), n: 3 });
      const hint = { kind: "better", tactics: ["obliqueLeft"], enemy: "wedge" } as const;
      expect(plain(page({ ...hint, passed }))).toContain(line);
      expect(plain(page(hint))).not.toContain(line);
    }
  });

  it("그대로 두면 될 때는 「지금 편성으로 배치하기」에 금테를 두른다", () => {
    for (const hint of [
      { kind: "unknown" },
      { kind: "dungeon" },
      { kind: "already", now: "bulwark", enemy: "wedge" },
    ] as const) {
      const html = page(hint);
      expect(html, hint.kind).toContain('class="plan-good"');
      expect(html, hint.kind).not.toContain('<li class="good"');
    }
  });

  it("추천 배치 단추의 이름을 그대로 부른다", () => {
    for (const locale of LOCALES) {
      setLocale(locale);
      expect(t("ui.deploy.plan.keep")).toContain(t("ui.deploy.recommend"));
    }
  });
});

describe("전력에서 밀릴 때 (T172)", () => {
  const html = (mark: "bad" | "even") =>
    plain(
      renderToStaticMarkup(
        createElement(PlanStep, {
          advice: { ours: 20, counters: {}, picks: [], out: {} },
          hint: { kind: "already", now: "wings", enemy: "bulwark" },
          odds: { mark, ours: 3.7, theirs: 5 },
          options: [],
          onApply: () => undefined,
          onSkip: () => undefined,
        }),
      ),
    );
  it("작전이 유리해도 지기 쉽다고 말한다. 밀리지 않으면 말하지 않는다", () => {
    const line = t("ui.odds.plan", { ours: "3.7", theirs: 5 });
    expect(html("bad")).toContain(line);
    expect(html("even")).not.toContain(line);
  });
});
