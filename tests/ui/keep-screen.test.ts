import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { keepScreenIds } from "@content/schema";
import { t } from "@content/text";
import { newGame } from "@game/newGame";
import { KeepScreen } from "@ui/campaign/KeepScreen";
import { nearestPlace } from "@ui/campaign/keepNav";

/** 6단계 K1: 거점 화면의 장소, 들어가는 화면, 방향키 이동. */

const content = loadContent();
const places = content.keep.places;

describe("거점 장소 (keep.json)", () => {
  it("장소 8곳, id가 겹치지 않고 이름 문자열이 있다", () => {
    expect(places).toHaveLength(8);
    expect(new Set(places.map((p) => p.id)).size).toBe(places.length);
    for (const p of places) expect(content.strings[`keep.${p.id}`], p.id).toBeTruthy();
  });

  it("탭 줄의 기능 화면이 모두 어느 장소에서 한 번씩 들어가진다", () => {
    const reached = places.flatMap((p) => p.screens);
    expect([...reached].sort()).toEqual([...keepScreenIds].sort());
  });

  it("화면에 장소 이름과 계절 끝내기가 보인다(그림 없이도)", () => {
    const html = renderToStaticMarkup(createElement(KeepScreen, { game: newGame(1, content) }));
    for (const p of places) expect(html).toContain(t(`keep.${p.id}`));
    expect(html).toContain(t("ui.hq.endSeason"));
  });
});

describe("방향키 이동", () => {
  const pts = [
    { id: "c", x: 50, y: 50 },
    { id: "r", x: 70, y: 52 },
    { id: "far", x: 95, y: 50 },
    { id: "u", x: 48, y: 20 },
    { id: "d", x: 52, y: 80 },
    { id: "l", x: 30, y: 45 },
  ];

  it("그 방향의 가장 가까운 장소", () => {
    expect(nearestPlace(pts, "c", "right")).toBe("r");
    expect(nearestPlace(pts, "c", "left")).toBe("l");
    expect(nearestPlace(pts, "c", "up")).toBe("u");
    expect(nearestPlace(pts, "c", "down")).toBe("d");
  });

  it("그 방향에 아무것도 없으면 undefined", () => {
    expect(nearestPlace(pts, "far", "right")).toBeUndefined();
  });

  it("실제 장소에서 어느 장소든 방향키만으로 닿는다", () => {
    const dirs = ["left", "right", "up", "down"] as const;
    for (const start of places) {
      const seen = new Set([start.id]);
      const queue = [start.id];
      while (queue.length > 0) {
        const at = queue.shift()!;
        for (const d of dirs) {
          const next = nearestPlace(places, at, d);
          if (next !== undefined && !seen.has(next)) {
            seen.add(next);
            queue.push(next);
          }
        }
      }
      expect(seen.size, start.id).toBe(places.length);
    }
  });
});
