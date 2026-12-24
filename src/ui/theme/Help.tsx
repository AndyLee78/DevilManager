import { useId, useState, type ReactNode } from "react";
import { t } from "@content/text";

/**
 * 「?」 단추(기획서 24.1.1절, T98). 규칙 설명과 계산식은 눌렀을 때만 펼친다.
 * 비용, 효과, 불이익, 누를 수 없는 이유는 접지 않고 늘 보인다.
 */
export function HelpButton({
  open,
  onToggle,
  label,
  controls,
}: {
  open: boolean;
  onToggle: () => void;
  label?: string;
  controls?: string;
}) {
  const name = label ?? t("ui.help.show");
  return (
    <button
      type="button"
      className="help-btn"
      aria-expanded={open}
      aria-controls={open ? controls : undefined}
      aria-label={name}
      title={name}
      onClick={onToggle}
    >
      {t("ui.help.mark")}
    </button>
  );
}

/** 「?」가 붙은 제목. 설명은 제목 바로 아래에 펼쳐진다. */
export function HelpTitle({
  className,
  children,
  help,
}: {
  className: string;
  children: ReactNode;
  help?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  if (help === undefined) return <h3 className={className}>{children}</h3>;
  return (
    <>
      <h3 className={className}>
        {children}{" "}
        <HelpButton
          open={open}
          controls={id}
          onToggle={() => {
            setOpen(!open);
          }}
        />
      </h3>
      {open && (
        <div id={id} className="help-note">
          {help}
        </div>
      )}
    </>
  );
}
