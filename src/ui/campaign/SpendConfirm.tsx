import { t } from "@content/text";

/** 누르면 바로 사라지는 것(공물, 큰 결정)을 쓰기 전에 한 번 묻는다(T167). */
export function SpendConfirm({
  summary,
  note,
  yes,
  onYes,
  onNo,
}: {
  summary: string;
  note: string;
  yes: string;
  onYes: () => void;
  onNo: () => void;
}) {
  return (
    <div className="confirm-box small" role="group" aria-label={summary}>
      <div className="gold">{summary}</div>
      <div>{note}</div>
      <div className="confirm-actions">
        <button type="button" autoFocus onClick={onYes}>
          {yes}
        </button>
        <button type="button" onClick={onNo}>
          {t("ui.spend.cancel")}
        </button>
      </div>
    </div>
  );
}
