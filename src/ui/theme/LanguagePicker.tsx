import { LOCALES, t } from "@content/text";
import { useLocale } from "./locale";

/** 언어 단추 묶음. 타이틀과 설정 창이 함께 쓴다. */
export function LanguagePicker({ className }: { className: string }) {
  const locale = useLocale((s) => s.locale);
  const setLocale = useLocale((s) => s.setLocale);
  return (
    <div className={className} role="group" aria-label={t("ui.language.label")}>
      {LOCALES.map((l) => (
        <button
          key={l}
          type="button"
          lang={l}
          aria-pressed={locale === l}
          className={locale === l ? "on" : undefined}
          onClick={() => {
            setLocale(l);
          }}
        >
          {t(`ui.language.${l}`)}
        </button>
      ))}
    </div>
  );
}
