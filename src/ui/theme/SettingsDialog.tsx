import { useEffect, useRef } from "react";
import { t } from "@content/text";
import { LanguagePicker } from "./LanguagePicker";
import { useSettings } from "./settings";
import { Win } from "./Win";
import "./settings.css";

/**
 * 설정 창(6단계 T85). 타이틀과 캠페인에서 연다. 바꾸는 즉시 쓰이고 기기에 남는다.
 * 브라우저의 모달 dialog라 초점이 창 안에 머물고 Esc로 닫힌다. 음량은 소리가 생기는 T86에서 더한다.
 */
export function SettingsDialog({ onClose }: { onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const screenShake = useSettings((s) => s.screenShake);
  const setScreenShake = useSettings((s) => s.setScreenShake);
  useEffect(() => {
    const dialog = ref.current;
    if (dialog !== null && !dialog.open) dialog.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      className="settings-dialog"
      tabIndex={-1}
      aria-label={t("ui.settings.title")}
      onClose={onClose}
      // 뒤 화면의 단축키(타이틀 메뉴, Esc로 거점)가 함께 움직이지 않게 한다.
      onKeyDown={(e) => {
        e.stopPropagation();
      }}
    >
      <Win title={t("ui.settings.title")}>
        <div className="settings-row">
          <span>{t("ui.language.label")}</span>
          <LanguagePicker className="settings-lang" />
        </div>
        <label className="settings-row">
          <span>{t("ui.settings.shake")}</span>
          <input
            type="checkbox"
            checked={screenShake}
            onChange={(e) => {
              setScreenShake(e.target.checked);
            }}
          />
        </label>
        <div className="tiny dim">{t("ui.settings.note")}</div>
        <div className="confirm-actions">
          <button type="button" onClick={() => ref.current?.close()}>
            {t("ui.settings.close")}
          </button>
        </div>
      </Win>
    </dialog>
  );
}
