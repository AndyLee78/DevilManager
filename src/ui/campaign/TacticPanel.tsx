import { t } from "@content/text";
import { TACTIC_IDS } from "@game/formation";
import type { TacticId } from "@game/types";
import { counterOf, type CycleTacticId, TACTIC_BEATS, TACTIC_ORDER } from "./deployPanel";

/**
 * 배치 화면의 전술 탭. 기본 전술 셋의 상성 순환을 그림으로 보이고, 전술마다 한 줄 설명과 다시 배치 단추를 둔다.
 * 사선 좌·우는 순환 밖이라 그림에 없고 설명 한 줄과 단추만 둔다(Q-037 답 C).
 * 적이 자주 쓰는 전술을 알면(정찰 리포트) 그 전술과 그것을 이기는 전술을 그림과 단추에 표시한다.
 * 전술에는 따로 붙는 효과가 없다. 차이는 배치 모양에서 나온다(기획서 13장).
 */

const W = 240;
const H = 190;
/** 원 반지름. 영어 「Bulwark」(14px에서 59px)가 들어가는 크기. */
const R = 33;
/** 시계 방향 세 꼭짓점: 위, 오른쪽 아래, 왼쪽 아래. 아래 원 밑에는 표시(적·유리) 자리를 둔다. */
const POS: readonly { x: number; y: number }[] = [
  { x: W / 2, y: R + 4 },
  { x: W - 42, y: H - R - 20 },
  { x: 42, y: H - R - 20 },
];

function at(tactic: CycleTacticId): { x: number; y: number } {
  return POS[TACTIC_ORDER.indexOf(tactic)]!;
}

/** from 원의 가장자리에서 to 원의 가장자리 조금 앞까지. */
function arrow(
  from: CycleTacticId,
  to: CycleTacticId,
): { x1: number; y1: number; x2: number; y2: number } {
  const a = at(from);
  const b = at(to);
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  const ux = dx / len;
  const uy = dy / len;
  const gap = R + 6;
  return {
    x1: a.x + ux * gap,
    y1: a.y + uy * gap,
    x2: b.x - ux * (gap + 4),
    y2: b.y - uy * (gap + 4),
  };
}

export function TacticCycle({ usual }: { usual?: TacticId }) {
  const good = usual === undefined ? undefined : counterOf(usual);
  return (
    <svg
      className="tactic-cycle"
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label={t("ui.deploy.tacticCycleTitle")}
    >
      <defs>
        <marker
          id="tactic-cycle-head"
          viewBox="0 0 10 10"
          refX="5"
          refY="5"
          markerWidth="7"
          markerHeight="7"
          orient="auto-start-reverse"
        >
          <path d="M0 0 L10 5 L0 10 z" className="tactic-cycle-head" />
        </marker>
      </defs>
      {TACTIC_ORDER.map((from) => {
        const to = TACTIC_BEATS[from];
        const l = arrow(from, to);
        const hot = from === good && to === usual;
        return (
          <line
            key={`${from}-${to}`}
            {...l}
            className={hot ? "tactic-cycle-arrow hot" : "tactic-cycle-arrow"}
            markerEnd="url(#tactic-cycle-head)"
          />
        );
      })}
      {TACTIC_ORDER.map((tac) => {
        const p = at(tac);
        const mark = tac === usual ? "enemy" : tac === good ? "good" : undefined;
        return (
          <g key={tac} className={mark === undefined ? "tactic-node" : `tactic-node ${mark}`}>
            <circle cx={p.x} cy={p.y} r={R} />
            <text x={p.x} y={p.y + 5} textAnchor="middle">
              {t(`tactic.${tac}`)}
            </text>
            {mark !== undefined && (
              <text className="tactic-node-tag" x={p.x} y={p.y + R + 14} textAnchor="middle">
                {t(mark === "enemy" ? "ui.deploy.tacticEnemy" : "ui.deploy.tacticGood")}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}

export function TacticPanel({
  usual,
  onApply,
}: {
  usual?: TacticId;
  onApply: (tactic: TacticId) => void;
}) {
  const good = usual === undefined ? undefined : counterOf(usual);
  return (
    <div className="tactic-panel">
      <TacticCycle {...(usual === undefined ? {} : { usual })} />
      <div className="tiny dim">{t("ui.deploy.tacticCycle")}</div>
      <div className="tiny dim">{t("ui.deploy.tacticOblique")}</div>
      {usual !== undefined && good !== undefined && (
        <div className="small gold">
          {t("ui.deploy.tacticAdvice", {
            tactic: t(`tactic.${usual}`),
            counter: t(`tactic.${good}`),
          })}
        </div>
      )}
      <div className="tiny dim">{t("ui.deploy.tactic")}</div>
      <ul className="deploy-tactics">
        {TACTIC_IDS.map((tac) => (
          <li key={tac} className={tac === good ? "good" : undefined}>
            <button
              type="button"
              onClick={() => {
                onApply(tac);
              }}
            >
              {t(`tactic.${tac}`)}
            </button>
            <span className="tiny">
              {tac === good && <span className="gold">{t("ui.deploy.tacticGood")} · </span>}
              {t(`ui.deploy.tacticDesc.${tac}`)}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
