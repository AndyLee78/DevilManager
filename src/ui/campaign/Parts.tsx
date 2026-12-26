import { createContext, useContext, useState, type ReactNode } from "react";

/**
 * 긴 화면을 부분으로 나눈다(T100). 휴대폰에서는 위의 탭으로 한 부분씩 보이고,
 * 넓은 화면에서는 탭 없이 모두 보인다. 가르는 일은 campaign.css의 미디어 쿼리가 한다.
 */
const PartContext = createContext<string | null>(null);

export interface PartTab {
  id: string;
  label: string;
}

export function Parts({
  tabs,
  value,
  first,
  onChange,
  className,
  children,
}: {
  tabs: readonly PartTab[];
  /** 밖에서 부분을 바꿔야 하는 화면만 준다. */
  value?: string;
  /** 처음 열 부분. 없으면 첫 탭. */
  first?: string;
  onChange?: (id: string) => void;
  className: string;
  children: ReactNode;
}) {
  const [own, setOwn] = useState(first ?? tabs[0]!.id);
  const asked = value ?? own;
  // 고른 탭이 없어지면(다른 왕국의 리포트 등) 첫 부분으로 돌아간다.
  const now = tabs.some((x) => x.id === asked) ? asked : tabs[0]!.id;
  return (
    <PartContext.Provider value={now}>
      <div className="parts-tabs">
        {tabs.map((x) => (
          <button
            key={x.id}
            type="button"
            className={x.id === now ? "active" : ""}
            aria-pressed={x.id === now}
            onClick={() => {
              setOwn(x.id);
              onChange?.(x.id);
            }}
          >
            {x.label}
          </button>
        ))}
      </div>
      <div className={className}>{children}</div>
    </PartContext.Provider>
  );
}

/** 부분 하나. 같은 id를 여러 번 쓸 수 있다. 감싸는 Parts가 없으면 늘 보인다. */
export function Part({ id, children }: { id: string; children: ReactNode }) {
  const now = useContext(PartContext);
  return <div className={now === null || now === id ? "part on" : "part"}>{children}</div>;
}
