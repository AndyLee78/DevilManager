import { t } from "@content/text";
import { Portrait } from "@ui/theme/Portrait";
import { portraitUrl } from "@ui/theme/portraitUrl";
import { useEffect, useState, type ReactNode } from "react";

/**
 * 누르면 크게 보는 초상(가문 화면의 배우자·후보 카드).
 * 작은 초상은 단추이고, 누르면 화면을 덮는 장막 위에 큰 그림과 이름(caption)을 띄운다.
 * 장막 아무 데나 누르거나 Esc를 누르면 닫힌다. 초상이 없으면 단추 없이 빈 틀만 그린다.
 */
export function PortraitZoom({
  id,
  label,
  caption,
  open: initialOpen = false,
}: {
  id: string | undefined;
  label: string;
  caption: ReactNode;
  /** 시험용: 처음부터 열어 둔다. */
  open?: boolean;
}) {
  const [open, setOpen] = useState(initialOpen);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);
  if (id === undefined) return <Portrait id={undefined} size="md" />;
  return (
    <>
      <button
        type="button"
        className="portrait-zoom-btn"
        aria-label={t("ui.portrait.open", { name: label })}
        title={t("ui.portrait.open", { name: label })}
        onClick={() => {
          setOpen(true);
        }}
      >
        <Portrait id={id} size="md" />
      </button>
      {open && (
        <div
          className="portrait-zoom-veil"
          role="dialog"
          aria-modal="true"
          aria-label={label}
          onClick={() => {
            setOpen(false);
          }}
        >
          <figure className="portrait-zoom">
            <img src={portraitUrl(id)} alt={label} draggable={false} />
            <figcaption>{caption}</figcaption>
            <div className="tiny dim">{t("ui.portrait.close")}</div>
          </figure>
        </div>
      )}
    </>
  );
}
