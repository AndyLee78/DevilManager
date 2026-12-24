import { useEffect, useRef } from "react";
import { loadAudio } from "@content/audio";
import { t } from "@content/text";
import { LanguagePicker } from "./LanguagePicker";
import { useSettings, VOLUME_CHANNELS } from "./settings";
import { Win } from "./Win";
import "./settings.css";

/** 만든 소리가 하나라도 있는가. 없으면 음량을 바꿔도 들리지 않는다고 알린다. */
const HAS_SOUND = Object.values(loadAudio().sounds).some((s) => s.ready);

/** 음량 막대의 한 칸(%). */
const VOLUME_STEP = 5;

/**
 * 설정 창(6단계 T85). 타이틀과 캠페인에서 연다. 바꾸는 즉시 쓰이고 기기에 남는다.
 * 브라우저의 모달 dialog라 초점이 창 안에 머물고 Esc로 닫힌다.
 */
export function SettingsDialog({
  onClose,
  onTitle,
}: {
  onClose: () => void;
  /** 캠페인에서만 준다: 타이틀로 돌아가는 단추(T99). */
  onTitle?: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const screenShake = useSettings((s) => s.screenShake);
  const setScreenShake = useSettings((s) => s.setScreenShake);
  const reduceFlash = useSettings((s) => s.reduceFlash);
  const setReduceFlash = useSettings((s) => s.setReduceFlash);
  const pauseOnAdvice = useSettings((s) => s.pauseOnAdvice);
  const setPauseOnAdvice = useSettings((s) => s.setPauseOnAdvice);
  const fitScreen = useSettings((s) => s.fitScreen);
  const setFitScreen = useSettings((s) => s.setFitScreen);
  const volumes = useSettings((s) => s.volumes);
  const setVolume = useSettings((s) => s.setVolume);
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
      <Win important title={t("ui.settings.title")}>
        <div className="settings-row">
          <span>{t("ui.language.label")}</span>
          <LanguagePicker className="settings-lang" />
        </div>
        <label className="settings-row">
          <span>{t("ui.settings.fitScreen")}</span>
          <input
            type="checkbox"
            checked={fitScreen}
            onChange={(e) => {
              setFitScreen(e.target.checked);
            }}
          />
        </label>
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
        <label className="settings-row">
          <span>{t("ui.settings.reduceFlash")}</span>
          <input
            type="checkbox"
            checked={reduceFlash}
            onChange={(e) => {
              setReduceFlash(e.target.checked);
            }}
          />
        </label>
        <label className="settings-row">
          <span>{t("ui.settings.pauseOnAdvice")}</span>
          <input
            type="checkbox"
            checked={pauseOnAdvice}
            onChange={(e) => {
              setPauseOnAdvice(e.target.checked);
            }}
          />
        </label>
        {VOLUME_CHANNELS.map((c) => {
          const percent = Math.round(volumes[c] * 100);
          return (
            <label key={c} className="settings-row">
              <span>{t(`ui.settings.volume.${c}`)}</span>
              <input
                type="range"
                min={0}
                max={100}
                step={VOLUME_STEP}
                value={percent}
                aria-valuetext={t("ui.settings.percent", { n: percent })}
                onChange={(e) => {
                  setVolume(c, Number(e.target.value) / 100);
                }}
              />
              <output>{t("ui.settings.percent", { n: percent })}</output>
            </label>
          );
        })}
        {!HAS_SOUND && <div className="tiny gold">{t("ui.settings.noSound")}</div>}
        <div className="tiny dim">{t("ui.settings.note")}</div>
        <div className="confirm-actions">
          {onTitle !== undefined && (
            <button type="button" className="settings-title" onClick={onTitle}>
              {t("ui.camp.nav.title")}
            </button>
          )}
          <button type="button" data-sfx="sfx.ui.close" onClick={() => ref.current?.close()}>
            {t("ui.settings.close")}
          </button>
        </div>
      </Win>
    </dialog>
  );
}
