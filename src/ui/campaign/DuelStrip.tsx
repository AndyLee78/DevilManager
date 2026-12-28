import { t } from "@content/text";
import type { CellId } from "@engine/battle/types";
import { POWER_FX } from "@render/palette";
import { duelPairText, type ShownDuel } from "./duelPair";

/** 배치 화면 아래쪽 땅 위의 결투 줄(T91). 칸을 가리키면 그 결투를, 아니면 몇 곳인지를 적는다. */

type ShownMark = ShownDuel["mark"];

const MARKS: readonly ShownMark[] = ["good", "even", "bad", "unknown", "deceived"];
const MARK_SIGN: Record<ShownMark, string> = {
  good: "▲",
  even: "■",
  bad: "▼",
  unknown: "?",
  deceived: "◇",
};
const MARK_CLASS: Record<ShownMark, string> = {
  good: "gold",
  even: "",
  bad: "red",
  unknown: "dim",
  deceived: "",
};

export function MarkText({ mark, n }: { mark: ShownMark; n?: number }) {
  return (
    <b
      className={MARK_CLASS[mark]}
      style={mark === "deceived" ? { color: POWER_FX.deception } : undefined}
    >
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
  duels: readonly ShownDuel[];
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
          <span>{duelPairText(at, unitName)}</span>
          <MarkText mark={at.mark} />
          {at.hero !== undefined && heroDuel !== undefined && at.mark !== "deceived" && (
            <b className="red">{t("ui.heroes.duel", { n: heroDuel })}</b>
          )}
          <span className="dim">
            {t(
              at.mark === "deceived"
                ? "ui.duel.why.deceived"
                : at.mark === "unknown"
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
