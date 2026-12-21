import { nameText, t } from "@content/text";
import type { CellId } from "@engine/battle/types";
import type { DuelForecast, DuelMark } from "@game/duelForecast";

/** 배치 화면 아래쪽 땅 위의 결투 줄(T91). 칸을 가리키면 그 결투를, 아니면 몇 곳인지를 적는다. */

const MARKS: readonly DuelMark[] = ["good", "even", "bad", "unknown"];
const MARK_SIGN: Record<DuelMark, string> = { good: "▲", even: "■", bad: "▼", unknown: "?" };
const MARK_CLASS: Record<DuelMark, string> = { good: "gold", even: "", bad: "red", unknown: "dim" };

function MarkText({ mark, n }: { mark: DuelMark; n?: number }) {
  return (
    <b className={MARK_CLASS[mark]}>
      {MARK_SIGN[mark]} {t(`ui.duel.mark.${mark}`)}
      {n !== undefined && ` ${n}`}
    </b>
  );
}

export function DuelStrip({
  duels,
  cell,
  unitName,
  stale,
}: {
  duels: readonly DuelForecast[];
  /** 가리키거나 고른 칸. */
  cell: CellId | undefined;
  unitName: (id: string) => string | undefined;
  stale: boolean;
}) {
  const at = duels.find((d) => d.cell === cell);
  return (
    <div className="duel-strip small" role="status">
      {at === undefined ? (
        duels.length === 0 ? (
          <span className="dim">{t("ui.duel.none")}</span>
        ) : (
          <>
            <span>{t("ui.duel.count", { n: duels.length })}</span>
            {MARKS.map((mark) => {
              const n = duels.filter((d) => d.mark === mark).length;
              return n === 0 ? null : <MarkText key={mark} mark={mark} n={n} />;
            })}
          </>
        )
      ) : (
        <>
          <span>
            {t("ui.duel.pair", {
              cell: at.cell,
              our: nameText(unitName(at.ourUnitId) ?? at.ourUnitId),
              enemy: t(at.enemyHasGeneral ? "ui.duel.withGeneral" : "ui.duel.noGeneral", {
                troop: t(`troop.${at.enemyTroop}`),
              }),
            })}
          </span>
          <MarkText mark={at.mark} />
          <span className="dim">
            {t(
              at.mark === "unknown"
                ? at.enemyHasGeneral
                  ? "ui.duel.why.general"
                  : "ui.duel.why.force"
                : `ui.duel.row.${at.cell[0]!}`,
            )}
          </span>
        </>
      )}
      {stale && <span className="red">{t("ui.duel.stale")}</span>}
    </div>
  );
}
