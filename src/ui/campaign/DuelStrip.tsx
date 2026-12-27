import { nameText, t } from "@content/text";
import type { CellId } from "@engine/battle/types";
import type { DuelForecast, DuelMark } from "@game/duelForecast";
import { heroJobText } from "./heroLook";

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
  heroDuel,
}: {
  duels: readonly DuelForecast[];
  /** 가리키거나 고른 칸. */
  cell: CellId | undefined;
  unitName: (id: string) => string | undefined;
  stale: boolean;
  /** 적이 용사일 때(T118) 용사가 결투에서 주는 피해의 배율. */
  heroDuel?: number;
}) {
  const at = duels.find((d) => d.cell === cell);
  return (
    <div className="duel-strip small" role="status">
      {at === undefined ? (
        duels.length === 0 ? (
          <span className="dim">
            {t(heroDuel === undefined ? "ui.duel.none" : "ui.heroes.clear")}
          </span>
        ) : (
          <>
            <span>
              {t(heroDuel === undefined ? "ui.duel.count" : "ui.heroes.overlap", {
                n: duels.length,
              })}
            </span>
            {heroDuel !== undefined && (
              <b className="red">{t("ui.heroes.duel", { n: heroDuel })}</b>
            )}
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
              enemy:
                at.hero === undefined
                  ? t(at.enemyHasGeneral ? "ui.duel.withGeneral" : "ui.duel.noGeneral", {
                      troop: t(`troop.${at.enemyTroop}`),
                    })
                  : `${heroJobText(at.hero)} ${nameText(at.hero)}`,
            })}
          </span>
          <MarkText mark={at.mark} />
          {at.hero !== undefined && heroDuel !== undefined && (
            <b className="red">{t("ui.heroes.duel", { n: heroDuel })}</b>
          )}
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
