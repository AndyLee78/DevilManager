import { t } from "@content/text";
import type { SubstitutionAdvice } from "@game/substitutionAdvice";

/** 참모의 교체 제안 한 줄(T93). 전투를 멈추지 않는다. */
export function BattleAdviceBar({
  advice,
  reserve,
  subsLeft,
  onAccept,
  onDismiss,
}: {
  advice: SubstitutionAdvice;
  /** 넣자고 하는 예비대의 표시 이름. */
  reserve: string;
  subsLeft: number;
  onAccept: () => void;
  onDismiss: () => void;
}) {
  const place = { row: t(`row.${advice.cell[0]!}`), lane: advice.cell.slice(1) };
  return (
    <section className="battle-advice" aria-label={t("ui.advice.title")}>
      <p role="status">
        <b className="gold">{t("ui.advice.title")}</b>{" "}
        {t(`ui.advice.${advice.reason}`, { ...place, n: advice.toRout })}{" "}
        {t("ui.advice.reserve", { unit: reserve })}
      </p>
      <div className="battle-advice-actions">
        <button type="button" className="active" onClick={onAccept}>
          {t("ui.advice.accept", { n: subsLeft })}
        </button>
        <button type="button" onClick={onDismiss}>
          {t("ui.advice.dismiss")}
        </button>
      </div>
    </section>
  );
}
