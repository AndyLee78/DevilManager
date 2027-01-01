import { createElement, isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { t } from "@content/text";
import { FormationScreen } from "@ui/formation/FormationScreen";

/** T177: 연습 전투의 편성 화면에서 첫 화면으로 나간다. */

vi.mock("@render/formation/FormationCanvas", () => ({ FormationCanvas: () => null }));

/** 그려진 나무에서 그 클래스의 단추를 찾는다. */
function find(node: ReactNode, className: string): ReactElement<{ onClick: () => void }> | null {
  if (Array.isArray(node)) {
    for (const n of node as ReactNode[]) {
      const hit = find(n, className);
      if (hit !== null) return hit;
    }
    return null;
  }
  if (!isValidElement<{ className?: string; children?: ReactNode }>(node)) return null;
  if (node.props.className === className) {
    return node as unknown as ReactElement<{ onClick: () => void }>;
  }
  return find(node.props.children, className);
}

describe("연습 전투에서 나가기", () => {
  it("「타이틀로」를 누르면 나가는 일을 부른다", () => {
    const onTitle = vi.fn();
    let tree: ReactNode = null;
    const Probe = () => (tree = FormationScreen({ onTitle }));
    const html = renderToStaticMarkup(createElement(Probe));
    expect(html).toContain(t("ui.result.toTitle"));
    find(tree, "formation-exit")!.props.onClick();
    expect(onTitle).toHaveBeenCalledOnce();
  });
});
