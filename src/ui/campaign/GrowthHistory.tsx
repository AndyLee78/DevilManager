import { t } from "@content/text";
import type { Growth, GrowthGain, GrowthStep } from "@game/growth";
import { clockText, signed } from "./format";

/** 성장 이력(T68): 출생 → 교육 → 적성 발현 → 성년. game/growth가 엮은 차례를 그대로 적는다. */

function gainText(gains: readonly GrowthGain[]): string {
  return gains
    .map(({ stat, amount }) => {
      const name =
        stat === "lead" || stat === "neg" ? t(`ui.family.edu.${stat}`) : t(`stat.${stat}`);
      return `${name} ${signed(amount)}`;
    })
    .join(" · ");
}

function Step({ s }: { s: GrowthStep }) {
  switch (s.kind) {
    case "born":
      return <li>{t("ui.growth.born", { when: clockText(s.at) })}</li>;
    case "school":
      return (
        <li className={s.policy === null ? "dim" : ""}>
          {t(s.from === s.to ? "ui.growth.age" : "ui.growth.ages", { a: s.from, b: s.to })}{" "}
          {s.policy === null
            ? t("ui.growth.neglected")
            : `${t("ui.growth.taught", { policy: t(`ui.family.edu.${s.policy}`) })} (${gainText(s.gains)})`}
        </li>
      );
    case "aptitude":
      return s.row === undefined ? (
        <li className="faint">{t("ui.growth.aptitudeNext", { age: s.age, year: s.year })}</li>
      ) : (
        <li className="gold">
          {t("ui.growth.aptitude", { age: s.age, year: s.year, row: t(`row.${s.row}`) })}
        </li>
      );
    case "adult":
      return (
        <li className={s.done ? "gold" : "faint"}>
          {t(s.done ? "ui.growth.adult" : "ui.growth.adultNext", { age: s.age, year: s.year })}
        </li>
      );
  }
}

export function GrowthHistory({ growth }: { growth: Growth }) {
  return (
    <div className="growth">
      <ol className="growth-steps small">
        {growth.steps.map((s, i) => (
          <Step key={i} s={s} />
        ))}
      </ol>
      <div className="tiny dim">
        {t("ui.growth.sum", {
          n: growth.taught,
          total: growth.schoolYears,
          p: Math.round(growth.potential * 1000) / 10,
        })}
        {growth.bonus.length > 0 && (
          <> · {t("ui.growth.bonus", { list: gainText(growth.bonus) })}</>
        )}
      </div>
    </div>
  );
}
