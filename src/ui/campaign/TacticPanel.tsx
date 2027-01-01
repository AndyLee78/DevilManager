import { HelpTitle } from "@ui/theme/Help";
import { t } from "@content/text";
import type { CellId } from "@engine/battle/types";
import type { DuelForecast } from "@game/duelForecast";
import { planReason, type PlanHint } from "@game/planHint";
import type { Odds } from "@game/odds";
import type { TacticAdvice } from "@game/tacticAdvice";
import type { TacticId } from "@game/types";
import { type Cells, type CycleTacticId, TACTIC_ORDER } from "./deployPanel";
import { WordText } from "./Words";

/**
 * 배치 화면의 전술 탭. 기본 전술 셋의 상성을 그림으로 보이고(연대에 따라 화살표가 다르다, T92), 전술마다 한 줄 설명과 다시 배치 단추를 둔다.
 * 사선 좌·우는 순환 밖이라 그림에 없고 설명 한 줄과 단추만 둔다(Q-037 답 C).
 * 적의 전술을 알면(정찰 리포트) 그 전술과 그것을 이기는 전술을 그림과 단추에 표시한다.
 * 전술에는 따로 붙는 효과가 없다. 차이는 배치 모양에서 나온다(기획서 13장).
 */

const OBLIQUE: ReadonlySet<TacticId> = new Set(["obliqueLeft", "obliqueRight"]);
const MINI_ROWS = ["B", "M", "F"] as const;
const MINI_LANES = [1, 2, 3, 4, 5, 6, 7] as const;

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

export function TacticCycle({ advice }: { advice: TacticAdvice }) {
  const usual = advice.enemy?.tactic;
  const good = advice.good;
  /** [이기는 전술, 지는 전술]. 이 연대에서 뚜렷한 상성만 그린다. */
  const beats = TACTIC_ORDER.flatMap((to) => {
    const from = TACTIC_ORDER.find((x) => x === advice.counters[to]);
    return from === undefined ? [] : [{ from, to }];
  });
  return (
    <svg
      className="tactic-cycle"
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label={beats
        .map(({ from, to }) =>
          t("ui.deploy.tacticBeats", { a: t(`tactic.${from}`), b: t(`tactic.${to}`) }),
        )
        .join(" ")}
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
      {beats.map(({ from, to }) => {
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

/** 전술의 칸 모양. 왼쪽이 후열, 오른쪽이 전열이다(전장의 우리 쪽과 같다). 적과 겹치는 칸은 금색이다. */
function MiniBoard({ cells, shared }: { cells: readonly CellId[]; shared: ReadonlySet<CellId> }) {
  const filled = new Set(cells);
  return (
    <svg className="mini-board" viewBox="0 0 30 58" aria-hidden="true">
      {MINI_ROWS.flatMap((row, x) =>
        MINI_LANES.map((lane) => {
          const cell = `${row}${lane}` as CellId;
          const kind = !filled.has(cell) ? "empty" : shared.has(cell) ? "duel" : "unit";
          return (
            <rect
              key={cell}
              className={`mini-${kind}`}
              x={1 + x * 10}
              y={1 + (lane - 1) * 8}
              width={8}
              height={6}
            />
          );
        }),
      )}
    </svg>
  );
}

/** 상성을 어느 연대로 보았는가. */
function CohesionBasis({ advice: { ours, theirs } }: { advice: TacticAdvice }) {
  return (
    <WordText
      text={
        theirs === undefined
          ? t("ui.deploy.tacticBasisOurs", { ours: Math.round(ours) })
          : t("ui.deploy.tacticBasis", { ours: Math.round(ours), theirs: Math.round(theirs) })
      }
      words={["cohesion"]}
    />
  );
}

/** 조언 줄들. 적의 전술을 모르면 상성의 근거(연대)만 적는다. */
export function TacticAdviceLines({ advice }: { advice: TacticAdvice }) {
  const { enemy, picks } = advice;
  return (
    <>
      {enemy !== undefined && (
        <div className="small gold">
          {t(enemy.seen ? "ui.deploy.tacticSeen" : "ui.deploy.tacticUsual", {
            tactic: t(`tactic.${enemy.tactic}`),
          })}
          {" → "}
          {advice.counters[enemy.tactic] === undefined
            ? t("ui.deploy.tacticNoCounter")
            : t("ui.deploy.usualCounter", {
                counter: picks.map((x) => t(`tactic.${x}`)).join(" · "),
              })}
        </div>
      )}
      {enemy !== undefined && ![enemy.tactic, ...picks].some((x) => OBLIQUE.has(x)) && (
        <div className="tiny">{t("ui.deploy.tacticObliqueToo")}</div>
      )}
      <div className="tiny dim">
        <CohesionBasis advice={advice} />
      </div>
    </>
  );
}

/** 고를 수 있는 전술 하나. 지금 부대로 세웠을 때의 칸과, 적의 칸을 알면 결투 예상까지 담는다. */
export interface TacticOption {
  tactic: TacticId;
  cells: Cells;
  duels?: readonly DuelForecast[];
  /** 지금 편성과 칸 모양이 같다. */
  current: boolean;
}

export function TacticChoices({
  options,
  good,
  onApply,
}: {
  options: readonly TacticOption[];
  /** 유리하다고 표시할 전술. */
  good: readonly TacticId[];
  onApply: (tactic: TacticId) => void;
}) {
  return (
    <ul className="deploy-tactics">
      {options.map(({ tactic, cells, duels, current }) => {
        const wins = duels?.filter((d) => d.mark === "good").length;
        const losses = duels?.filter((d) => d.mark === "bad").length;
        return (
          <li key={tactic} className={good.includes(tactic) ? "good" : undefined}>
            <button
              type="button"
              onClick={() => {
                onApply(tactic);
              }}
            >
              <MiniBoard
                cells={Object.keys(cells) as CellId[]}
                shared={new Set(duels?.map((d) => d.cell))}
              />
              <span>{t(`tactic.${tactic}`)}</span>
            </button>
            <span className="tiny">
              {good.includes(tactic) && <span className="gold">{t("ui.deploy.tacticGood")} </span>}
              {current && <span className="green">{t("ui.deploy.tacticNow")}</span>}
              <span className="tactic-desc">{t(`ui.deploy.tacticDesc.${tactic}`)}</span>
              {duels !== undefined && (
                <span className="tactic-duels">
                  {t("ui.duel.count", { n: duels.length })}
                  {duels.length > 0 && (
                    <>
                      {" · "}
                      {t("ui.deploy.tacticDuels", { good: wins ?? 0, bad: losses ?? 0 })}
                    </>
                  )}
                </span>
              )}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

interface PanelProps {
  advice: TacticAdvice;
  options: readonly TacticOption[];
  onApply: (tactic: TacticId) => void;
}

/** 무엇을 고르면 좋은지와 그 까닭(T160). */
export function PlanHintLines({ hint }: { hint: PlanHint }) {
  if (hint.kind === "heroes") return <div className="small gold">{t("ui.heroes.tipText")}</div>;
  if (hint.kind === "dungeon" || hint.kind === "unknown") {
    return (
      <>
        <div className="small gold">{t(`ui.deploy.plan.${hint.kind}`)}</div>
        <div className="small">{t("ui.deploy.plan.keep")}</div>
      </>
    );
  }
  const ours = hint.kind === "already" ? hint.now : hint.tactics[0]!;
  return (
    <>
      {hint.kind === "already" ? (
        <div className="small gold">
          {t("ui.deploy.plan.already", { tactic: t(`tactic.${hint.now}`) })}
        </div>
      ) : (
        <div className="small gold">
          {t("ui.deploy.plan.better", {
            tactic: hint.tactics.map((x) => t(`tactic.${x}`)).join(" · "),
          })}
        </div>
      )}
      <div className="small">{t(`ui.deploy.plan.why.${planReason(ours, hint.enemy)}`)}</div>
      {hint.kind === "better" && hint.passed !== undefined && (
        <div className="tiny dim">
          {t("ui.deploy.plan.passed", {
            tactic: t(`tactic.${hint.passed.tactic}`),
            n: hint.passed.out,
          })}
        </div>
      )}
    </>
  );
}

/** 배치의 첫 단계(T92). 고르지 않고 지금 편성 그대로 시작할 수도 있다. */
export function PlanStep({
  advice,
  hint,
  odds,
  options,
  onApply,
  onSkip,
}: PanelProps & { hint: PlanHint; odds?: Odds | undefined; onSkip: () => void }) {
  const better = hint.kind === "better";
  return (
    <div className="tactic-panel plan-step">
      <div className="small plan-intro">{t("ui.deploy.planIntro")}</div>
      {advice.enemy !== undefined && (
        <div className="tiny dim">
          {t(advice.enemy.seen ? "ui.deploy.tacticSeen" : "ui.deploy.tacticUsual", {
            tactic: t(`tactic.${advice.enemy.tactic}`),
          })}
        </div>
      )}
      <PlanHintLines hint={hint} />
      {/* 작전이 맞아도 전력에서 밀리면 진다(T172). 밀리지 않을 때는 말하지 않는다. */}
      {odds?.mark === "bad" && (
        <div className="small red">
          {t("ui.odds.plan", { ours: odds.ours.toFixed(1), theirs: odds.theirs! })}
        </div>
      )}
      {/* 적을 모르면 상성의 근거를 적어도 쓸 데가 없다. 전술 탭에는 늘 있다. */}
      {advice.enemy !== undefined && (
        <div className="tiny dim plan-basis">
          <CohesionBasis advice={advice} />
        </div>
      )}
      <button type="button" className={better ? undefined : "plan-good"} onClick={onSkip}>
        {t("ui.deploy.planSkip")}
      </button>
      <TacticChoices options={options} good={better ? hint.tactics : []} onApply={onApply} />
    </div>
  );
}

export function TacticPanel({ advice, options, onApply }: PanelProps) {
  return (
    <div className="tactic-panel">
      <HelpTitle
        className="win-sub-title"
        help={
          <>
            <div>{t("ui.deploy.tacticCycle")}</div>
            <div>{t("ui.deploy.tacticOblique")}</div>
          </>
        }
      >
        {t("ui.deploy.tactic")}
      </HelpTitle>
      <TacticCycle advice={advice} />
      <TacticAdviceLines advice={advice} />
      <TacticChoices options={options} good={advice.picks} onApply={onApply} />
    </div>
  );
}
