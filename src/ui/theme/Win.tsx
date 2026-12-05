import type { ReactNode } from "react";

/** mockup.html의 창: 이중 테두리, 홍색 ◆ 제목. */
export function Win({
  title,
  sub,
  className,
  children,
  as = "section",
}: {
  title?: ReactNode;
  sub?: ReactNode;
  className?: string;
  children?: ReactNode;
  as?: "section" | "aside" | "div";
}) {
  const Tag = as;
  return (
    <Tag className={className === undefined ? "win" : `win ${className}`}>
      {title !== undefined && (
        <h3 className="win-title">
          {title}
          {sub !== undefined && <span className="win-sub">{sub}</span>}
        </h3>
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
