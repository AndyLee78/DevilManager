import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { LOCALES, setLocale, t } from "@content/text";
import type { LossReason } from "@game/lossReason";
import { LossReasonLines } from "@ui/battle/LossReasonBox";

/** T175: 까닭 하나와 다음에 할 일 하나. 승률과 적의 수치는 보이지 않는다. */

const plain = (html: string) => html.replace(/<[^>]+>/g, "");
const show = (reason: LossReason | null) =>
  plain(renderToStaticMarkup(createElement(LossReasonLines, { reason })));

afterEach(() => setLocale("ko"));

describe("진 까닭의 줄", () => {
  const cases: [LossReason, string][] = [
    [{ kind: "close" }, "close"],
    [{ kind: "formation", tactic: "wings" }, "formation"],
    [{ kind: "power", lack: "cohesion" }, "cohesion"],
    [{ kind: "power", lack: "ability" }, "ability"],
    [{ kind: "power", lack: "numbers" }, "numbers"],
    [{ kind: "power" }, "power"],
  ];
  it.each(cases)("%o", (reason, key) => {
    for (const locale of LOCALES) {
      setLocale(locale);
      const text = show(reason);
      const tactic = t("tactic.wings");
      expect(text).toContain(t(`ui.loss.why.${key}`, { tactic }));
      expect(text).toContain(t(`ui.loss.next.${key}`, { tactic }));
      expect(text).not.toMatch(/\{|%|\d/);
    }
  });

  it("아직 셈하는 중이면 그렇다고 적는다", () => {
    expect(show(null)).toContain(t("ui.loss.wait"));
  });
});
