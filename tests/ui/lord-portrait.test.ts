import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { migrateV17toV18 } from "@game/migrations/v17to18";
import { newGame } from "@game/newGame";
import { lordPortraits } from "@game/portraits";
import { parseSave, serializeGame } from "@game/save";
import type { GameState, LineageId } from "@game/types";
import { LineageScreen } from "@ui/title/LineageScreen";

/** T84: 군주 초상. */

const content = loadContent();
const LINEAGES = content.campaign.lineages.map((l) => l.id as LineageId);

/** 군주 초상이 없던 버전 17의 세이브. */
function v17(state: GameState): Record<string, unknown> {
  const raw = JSON.parse(serializeGame(state)) as Record<string, unknown>;
  raw.saveVersion = 17;
  delete (raw.lord as Record<string, unknown>).portraitId;
  return raw;
}

function load(raw: unknown): GameState {
  const r = parseSave(JSON.stringify(raw), content);
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

describe("군주 초상", () => {
  it("혈족마다 7장, 모두 28장이고 서로 겹치지 않으며 그림 파일이 있다", () => {
    const all = LINEAGES.flatMap((l) => lordPortraits(l, content));
    for (const l of LINEAGES) expect(lordPortraits(l, content), l).toHaveLength(7);
    expect(new Set(all).size).toBe(28);
    for (const id of all) expect(existsSync(`public/portraits/${id}.webp`), id).toBe(true);
  });

  it("고른 얼굴로 시작하고, 얼굴 말고는 아무것도 달라지지 않는다", () => {
    const [a, b] = lordPortraits("shadow", content);
    const one = newGame(4, content, "shadow", a);
    const two = newGame(4, content, "shadow", b);
    expect(one.lord.portraitId).toBe(a);
    expect({ ...two, lord: { ...two.lord, portraitId: a } }).toEqual(one);
  });

  it("고르지 않았거나 다른 혈족의 얼굴이면 그 혈족 안에서 정한다", () => {
    const mine = lordPortraits("ironhorn", content);
    const other = lordPortraits("ember", content)[0];
    expect(mine).toContain(newGame(4, content, "ironhorn").lord.portraitId);
    expect(mine).toContain(newGame(4, content, "ironhorn", other).lord.portraitId);
  });

  it("세이브 17 → 18: 혈족 안의 한 장이 붙고, 두 번 열어도 같은 얼굴이다", () => {
    for (const l of LINEAGES) {
      const raw = v17(newGame(9, content, l));
      const first = load(raw);
      expect(first.saveVersion).toBe(18);
      expect(lordPortraits(l, content)).toContain(first.lord.portraitId);
      expect(load(raw).lord.portraitId).toBe(first.lord.portraitId);
      expect(load(JSON.parse(serializeGame(first))).lord).toEqual(first.lord);
      const once = migrateV17toV18(raw, content);
      expect(migrateV17toV18(once, content)).toEqual(once);
    }
  });

  it("고른 얼굴은 저장하고 불러와도 그대로다", () => {
    const pick = lordPortraits("windmane", content)[4]!;
    const s = newGame(2, content, "windmane", pick);
    expect(load(JSON.parse(serializeGame(s))).lord.portraitId).toBe(pick);
  });

  it("새 게임 화면에 기본 혈족의 얼굴 7장이 있고, 첫 장이 골라져 있다", () => {
    const html = renderToStaticMarkup(
      createElement(LineageScreen, { content, onPick: () => {}, onBack: () => {} }),
    );
    const faces = lordPortraits(content.campaign.lineageDefault, content);
    for (const id of faces) expect(html).toContain(id);
    expect(html.match(/lineage-face on/g)).toHaveLength(1);
  });
});
