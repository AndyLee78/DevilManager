import type { ReactNode } from "react";
import { t } from "@content/text";
import type { EndReason } from "@engine/battle/types";
import { Word, WordText } from "@ui/campaign/Words";
import type { BattleBoard, Pair, WingBoard, WingState } from "./battleBoard";

/** 전황판(T90). 값은 battleBoard가 만든 것만 그린다. 점선 밑줄이 있는 말은 누르면 풀이가 뜬다(T170). */

const STATE_CLASS: Record<WingState, string> = {
  ahead: "gold",
  noEnemy: "gold",
  even: "",
  empty: "dim",
  behind: "red",
  noAlly: "red",
};

/** 색 없이도 읽히도록 상태 글 앞에 모양을 둔다. */
const STATE_MARK: Record<WingState, string> = {
  ahead: "▲",
  noEnemy: "▲",
  even: "■",
  empty: "－",
  behind: "▼",
  noAlly: "▼",
};

/** 이 판정이 났을 때 승패를 가른 줄. */
const DECIDED_BY: Partial<Record<EndReason, "units" | "front" | "hp">> = {
  rout: "units",
  frontLanes: "front",
  hpSum: "hp",
};

function Score({ pair }: { pair: Pair }) {
  return (
    <b className="board-score">
      <span className="board-ours">{Math.round(pair.ours)}</span>
      {" : "}
      <span className="board-theirs">{Math.round(pair.theirs)}</span>
    </b>
  );
}

function WingChip({ w }: { w: WingBoard }) {
  const total = w.hp.ours + w.hp.theirs;
  const share = total === 0 ? 0 : (w.hp.ours / total) * 100;
  return (
    <li className="board-wing">
      <span className="board-wing-name">{t(`ui.board.wing.${w.wing}`)}</span>
      <b className={STATE_CLASS[w.state]}>
        {STATE_MARK[w.state]} {t(`ui.board.state.${w.state}`)}
      </b>
      <span className="board-wing-front dim">
        {t("ui.board.wingFront", { a: w.front.ours, b: w.front.theirs })}
      </span>
      <span className={total === 0 ? "board-bar none" : "board-bar"} aria-hidden="true">
        <span style={{ width: `${share}%` }} />
      </span>
    </li>
  );
}

function routText(left: number): string {
  return left === 0 ? t("ui.board.routed") : t("ui.board.toRout", { n: left });
}

export function BattleBoardPanel({
  board,
  children,
}: {
  board: BattleBoard;
  /** 참모의 제안. 좁은 화면에서는 전황판 바로 위에 붙는다. */
  children?: ReactNode;
}) {
  const { verdict, gate, boss } = board;
  return (
    <section className="battle-board" aria-label={t("ui.board.title")}>
      <div className="board-line">
        <span className="board-verdict">
          {t("ui.board.now")}{" "}
          <b className={verdict.win ? "gold" : "red"}>
            {t(verdict.win ? "ui.board.win" : "ui.board.lose")}
          </b>
          <span className="board-by dim"> · {t(`ui.board.by.${verdict.reason}`)}</span>
        </span>
        {gate !== undefined && (
          <span>
            <WordText
              text={t("ui.board.gate", { hp: Math.ceil(gate.hp), max: gate.max })}
              words={["gate"]}
            />
          </span>
        )}
        {boss !== undefined && (
          <span>
            <WordText text={t("ui.board.boss", { n: Math.ceil(boss * 100) })} words={["boss"]} />
          </span>
        )}
        <span title={`${routText(board.toRout.ours)} / ${routText(board.toRout.theirs)}`}>
          {t("ui.board.units")} <Score pair={board.units} />
          <span className="board-rout dim">
            {" "}
            (<Word id="rout">{routText(board.toRout.ours)}</Word>)
          </span>
        </span>
        {gate === undefined && (
          <>
            <span>
              <Word id="frontLanes">{t("ui.board.front")}</Word> <Score pair={board.front} />
            </span>
            <span className="board-hp">
              <Word id="hpLeft">{t("ui.board.hp")}</Word> <Score pair={board.hp} />
            </span>
          </>
        )}
      </div>
      <ul className="board-wings">
        {board.wings.map((w) => (
          <WingChip key={w.wing} w={w} />
        ))}
      </ul>
      {children}
    </section>
  );
}

/** 결과 창의 판정 숫자. 승패를 가른 줄에 표시를 단다. */
export function JudgeRows({ board, reason }: { board: BattleBoard; reason: EndReason }) {
  const decided = DECIDED_BY[reason];
  const rows: ["units" | "front" | "hp", Pair][] = [
    ["units", board.units],
    // 공성은 전열과 체력으로 가르지 않는다.
    ...(board.gate === undefined
      ? ([
          ["front", board.front],
          ["hp", board.hp],
        ] as ["front" | "hp", Pair][])
      : []),
  ];
  return (
    <>
      <h3 className="win-sub-title">{t("ui.board.judge")}</h3>
      <table className="table">
        <tbody>
          {rows.map(([key, pair]) => (
            <tr key={key}>
              <th>
                {key === "units" ? (
                  t("ui.board.units")
                ) : (
                  <Word id={key === "front" ? "frontLanes" : "hpLeft"}>{t(`ui.board.${key}`)}</Word>
                )}
              </th>
              <td>
                {t("ui.board.pair", { a: Math.round(pair.ours), b: Math.round(pair.theirs) })}
                {key === decided && <span className="gold"> ◆ {t("ui.board.decided")}</span>}
              </td>
            </tr>
          ))}
          {board.gate !== undefined && (
            <tr>
              <th colSpan={2}>
                {t("ui.board.gate", { hp: Math.ceil(board.gate.hp), max: board.gate.max })}
              </th>
            </tr>
          )}
          {board.boss !== undefined && (
            <tr>
              <th colSpan={2}>{t("ui.board.boss", { n: Math.ceil(board.boss * 100) })}</th>
            </tr>
          )}
        </tbody>
      </table>
    </>
  );
}
