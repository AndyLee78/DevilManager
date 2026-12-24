import type { ReactNode } from "react";
import { HelpTitle } from "./Help";

/**
 * 창: 얇은 테, 홍색 ◆ 제목. 화면 위에 뜨는 창과 지금 결정을 내리는 창만 important로 금테를 두른다.
 * help를 주면 제목 옆에 「?」가 붙는다.
 */
export function Win({
  title,
  sub,
  help,
  important = false,
  className,
  children,
  as = "section",
}: {
  title?: ReactNode;
  sub?: ReactNode;
  help?: ReactNode;
  important?: boolean;
  className?: string;
  children?: ReactNode;
  as?: "section" | "aside" | "div";
}) {
  const Tag = as;
  return (
    <Tag
      className={`win${important ? " win-key" : ""}${className === undefined ? "" : ` ${className}`}`}
    >
      {title !== undefined && (
        <HelpTitle className="win-title" help={help}>
          {title}
          {sub !== undefined && <span className="win-sub">{sub}</span>}
        </HelpTitle>
      )}
      {children}
    </Tag>
  );
}

/** 고른 항목 앞에서 ▶가 깜박이는 메뉴 항목. */
export function MenuItem({
  selected,
  onClick,
  onFocus,
  children,
  disabled,
}: {
  selected?: boolean;
  onClick: () => void;
  onFocus?: () => void;
  children: ReactNode;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      className={selected === true ? "menu-item sel" : "menu-item"}
      onClick={onClick}
      onFocus={onFocus}
      onMouseEnter={onFocus}
      disabled={disabled}
    >
      {children}
    </button>
  );
}

/** 얇은 막대. ratio는 0..1. */
export function Bar({ ratio, color }: { ratio: number; color?: string }) {
  const w = Math.max(0, Math.min(1, ratio)) * 100;
  return (
    <div className="bar">
      <i style={{ width: `${w}%`, ...(color === undefined ? {} : { background: color }) }} />
    </div>
  );
}
