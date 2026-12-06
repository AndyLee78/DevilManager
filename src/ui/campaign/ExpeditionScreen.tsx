import { useState } from "react";
import { t } from "@content/text";
import { conquestChoices, conquestPreview, type ConquestChoice } from "@game/conquest";
import { siegePending } from "@game/expedition";
import { detectChance } from "@game/intel";
import { canSiege } from "@game/levels";
import type { Expedition, GameState } from "@game/types";
import { unitAbility } from "@game/units";
import { Win } from "@ui/theme/Win";
import { campaignContent, useCampaignStore } from "./campaignStore";
import { clockText, placeName } from "./format";
import { GradeBoxes } from "./ReportPanel";

/**
 * 원정(2단계 T22): 진행 단계, 손에 든 정보, 출전 부대, 한 주씩 고르는 행동.
 * 3단계 T31: 악마 등급의 왕국 원정에는 공성 단계가 붙는다.
 */

type Step = "declare" | "gather" | "march" | "confirm" | "battle" | "siege" | "return";

function steps(exp: Expedition, siege: boolean): Step[] {
  if (exp.targetKind !== "kingdom") return ["declare", "gather", "march", "battle", "return"];
  return siege
    ? ["declare", "gather", "march", "confirm", "battle", "siege", "return"]
    : ["declare", "gather", "march", "confirm", "battle", "return"];
}

function stepState(exp: Expedition, step: Step): "done" | "now" | "todo" {
  const order: Step[] = ["declare", "gather", "march", "confirm", "battle", "siege", "return"];
  if (exp.phase === "done") return "done";
  // 점령 선택은 공성 단계의 끝이다.
  const now: Step = exp.phase === "conquest" ? "siege" : exp.phase;
  if (step === now) return "now";
  // 확인 정찰은 야전 단계 안에서 고르는 선택이라, 야전에 닿으면 함께 밝힌다.
  if (step === "confirm" && now === "battle") return "now";
  return order.indexOf(step) < order.indexOf(now) ? "done" : "todo";
}

function stepNote(step: Step, exp: Expedition): string {
  const content = campaignContent();
  if (step === "declare") {
    return exp.targetKind === "kingdom"
      ? t("ui.exp.stepNote.declare", {
          p: Math.round(content.campaign.kingdomAi.reformOnDeclare * 100),
        })
      : "";
  }
  if (step === "confirm") return t("ui.exp.stepNote.confirm");
  if (step === "battle") return t("ui.exp.stepNote.battle");
  if (step === "siege") return t("ui.exp.stepNote.siege");
  if (exp.phase === step) return t("ui.exp.stepNote.weeks", { n: exp.weeksLeftInPhase });
  return "";
}

function Timeline({ exp, siege }: { exp: Expedition; siege: boolean }) {
  return (
    <ol className="exp-timeline">
      {steps(exp, siege).map((s) => (
        <li key={s} className={`exp-step exp-step-${stepState(exp, s)}`}>
          <b>{t(`ui.exp.step.${s}`)}</b>
          <span className="tiny dim">{stepNote(s, exp)}</span>
        </li>
      ))}
    </ol>
  );
}

function Info({ game, exp }: { game: GameState; exp: Expedition }) {
  const content = campaignContent();
  if (exp.targetKind === "dungeon") {
    return <div className="small dim">{t("ui.exp.dungeonNote")}</div>;
  }
  const report = game.intel[exp.targetId];
  return (
    <div className="small exp-info">
      {report === undefined ? (
        <div className="red">{t("ui.exp.noReport")}</div>
      ) : (
        <>
          <div>
            {t("ui.exp.report", { when: clockText(report.takenAt), level: report.takenLevel })}
          </div>
          <div>
            {t("ui.exp.trust")} <GradeBoxes level={report.level} taken={report.takenLevel} />{" "}
            <span className="gold">{report.level}</span>
          </div>
          {report.detected && <div className="red">{t("ui.report.detectedNote")}</div>}
        </>
      )}
      <div className="tiny dim">
        {t("ui.exp.decayNote", { n: content.campaign.intel.expeditionDecayEveryWeeks })} ·{" "}
        {t("ui.exp.weeksOut", { n: exp.weeksOut })}
      </div>
    </div>
  );
}

function Sortie({ game, exp }: { game: GameState; exp: Expedition }) {
  const content = campaignContent();
  const byId = new Map(game.player.units.map((u) => [u.id, u]));
  const general = (id: string | undefined) =>
    id === undefined ? undefined : game.player.generals.find((g) => g.id === id)?.name;
  return (
    <Win
      title={t("ui.exp.sortie")}
      sub={t("ui.exp.reservesLine", { n: exp.reserves.length })}
      className="exp-sortie"
    >
      <table className="table">
        <thead>
          <tr>
            <th>{t("ui.barracks.col.unit")}</th>
            <th>{t("ui.barracks.col.troop")}</th>
            <th>{t("ui.barracks.col.ability")}</th>
            <th>{t("ui.barracks.col.cohesion")}</th>
            <th>{t("ui.barracks.col.general")}</th>
          </tr>
        </thead>
        <tbody>
          {[...exp.units, ...exp.reserves, ...(exp.siege?.playerOut ?? [])].map((id) => {
            const u = byId.get(id);
            if (u === undefined) return null;
            const reserve = exp.reserves.includes(id);
            const out = exp.siege?.playerOut.includes(id) === true;
            return (
              <tr key={id} className={reserve || out ? "dim" : ""}>
                <td>
                  {u.name}
                  {reserve && <span className="tiny"> · {t("ui.deploy.reserves")}</span>}
                  {out && <span className="tiny red"> · {t("ui.exp.outOfSiege")}</span>}
                </td>
                <td>{t(`troop.${u.troop}`)}</td>
                <td>{Math.round(unitAbility(u, content))}</td>
                <td>{Math.round(u.cohesion)}</td>
                <td className={u.generalId === undefined ? "faint" : "gold"}>
                  {general(u.generalId) ?? "—"}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </Win>
  );
}

/** 야전 승리 뒤: 공성으로 가거나 배상받고 회군한다. 공성 주가 되면 배치로 간다(T31). */
function SiegeActions({ exp }: { exp: Expedition }) {
  const advance = useCampaignStore((s) => s.advance);
  const setScreen = useCampaignStore((s) => s.setScreen);
  const def = campaignContent().kingdoms.find((k) => k.id === exp.targetId);
  const pending = siegePending(exp);
  return (
    <div className="exp-actions">
      <span className="gold small">
        {pending ? t("ui.exp.siegeReady") : t("ui.exp.siegeChoice")}
      </span>
      {pending ? (
        <button
          type="button"
          autoFocus
          onClick={() => {
            setScreen("deploy");
          }}
        >
          {t("ui.exp.toDeploy")}
        </button>
      ) : (
        <button
          type="button"
          autoFocus
          onClick={() => {
            advance("continue");
          }}
        >
          {t("ui.exp.toSiege")}
        </button>
      )}
      <button
        type="button"
        onClick={() => {
          advance("retreat");
        }}
      >
        {t("ui.exp.reparations", { n: def?.production ?? 0 })}
      </button>
    </div>
  );
}

/** 공성 승리 뒤 점령 선택. 점령 처리는 T32에서 연다. 지금은 점령 없이 돌아올 수만 있다. */
/**
 * 점령 선택(3단계 T32). 두 선택의 위협도와 영지 계절 수입을 나란히 보이고, 한 번 더 눌러 확정한다.
 * 카드 모양의 선택 화면은 T34.
 */
function ConquestActions({ exp, game }: { exp: Expedition; game: GameState }) {
  const conquer = useCampaignStore((s) => s.conquer);
  const [picked, setPicked] = useState<ConquestChoice | null>(null);
  const content = campaignContent();
  const allowed = conquestChoices(game, exp.targetId);
  return (
    <div className="exp-actions conquest-actions">
      <span className="gold small">{t("ui.exp.conquestTitle")}</span>
      {(["ruin", "vassal"] as const).map((choice) => {
        const p = conquestPreview(exp.targetId, choice, content);
        const ok = allowed.includes(choice);
        return (
          <button
            key={choice}
            type="button"
            disabled={!ok}
            className={picked === choice ? "selected" : undefined}
            title={ok ? undefined : t("error.betrayedRuinOnly")}
            onClick={() => {
              setPicked(choice);
            }}
          >
            {t(`ui.exp.conquest.${choice}`)}{" "}
            <span className="tiny dim">
              {t(`ui.exp.conquestInfo.${choice}`, {
                threat: p.threat,
                income: p.seasonIncome,
                loot: p.loot,
              })}
            </span>
          </button>
        );
      })}
      {picked !== null && (
        <button
          type="button"
          autoFocus
          onClick={() => {
            conquer(picked);
          }}
        >
          {t("ui.exp.conquestConfirm", { choice: t(`ui.exp.conquest.${picked}`) })}
        </button>
      )}
    </div>
  );
}

function Actions({ exp, game }: { exp: Expedition; game: GameState }) {
  const advance = useCampaignStore((s) => s.advance);
  const setScreen = useCampaignStore((s) => s.setScreen);
  const [confirming, setConfirming] = useState(false);
  const content = campaignContent();
  const spec = content.campaign.intel.confirm;

  if (exp.phase === "siege") return <SiegeActions exp={exp} />;
  if (exp.phase === "conquest") return <ConquestActions exp={exp} game={game} />;

  if (exp.phase === "done") {
    const res =
      exp.result === undefined
        ? t("ui.exp.retreated")
        : exp.result.won
          ? t("ui.exp.won")
          : t("ui.exp.lost");
    return (
      <div className="exp-actions">
        <span className={exp.result?.won === true ? "gold" : "red"}>{res}</span>
        <button
          type="button"
          autoFocus
          onClick={() => {
            setScreen("hq");
          }}
        >
          {t("ui.exp.toHq")}
        </button>
      </div>
    );
  }

  const arrived = exp.phase === "battle";
  if (confirming) {
    return (
      <div className="confirm-box small">
        <div className="gold">
          {t("ui.exp.confirmBox", {
            cost: spec.cost,
            p: Math.round(detectChance(spec.detect, exp.targetId, content) * 100),
          })}
        </div>
        <div className="confirm-actions">
          <button
            type="button"
            autoFocus
            onClick={() => {
              advance("confirmScout");
              setConfirming(false);
            }}
          >
            {t("ui.exp.confirm")}
          </button>
          <button
            type="button"
            onClick={() => {
              setConfirming(false);
            }}
          >
            {t("ui.scout.cancel")}
          </button>
        </div>
      </div>
    );
  }
  return (
    <div className="exp-actions">
      {!arrived && (
        <button
          type="button"
          autoFocus
          onClick={() => {
            advance("continue");
          }}
        >
          {t("ui.exp.continue")}
        </button>
      )}
      {arrived && (
        <button
          type="button"
          autoFocus
          onClick={() => {
            setScreen("deploy");
          }}
        >
          {t("ui.exp.toDeploy")}
        </button>
      )}
      {arrived && exp.targetKind === "kingdom" && (
        <button
          type="button"
          onClick={() => {
            setConfirming(true);
          }}
        >
          {t("ui.exp.confirm")}
        </button>
      )}
      {exp.phase !== "return" && (
        <button
          type="button"
          onClick={() => {
            advance("retreat");
          }}
        >
          {t("ui.exp.retreat")}
        </button>
      )}
    </div>
  );
}

export function ExpeditionScreen({ game }: { game: GameState }) {
  const exp = game.expedition;
  const content = campaignContent();
  if (exp === null) {
    return (
      <Win title={t("ui.exp.title")}>
        <div className="small dim">{t("ui.exp.none")}</div>
      </Win>
    );
  }
  return (
    <div className="expedition">
      <Win
        title={`${t("ui.exp.title")} · ${placeName(exp.targetId)}`}
        sub={
          exp.phase === "done"
            ? undefined
            : t("ui.exp.upkeep", {
                n: content.campaign.economy.expeditionPerUnitWeek * exp.units.length,
              })
        }
        className="exp-main"
      >
        <h3 className="win-sub-title">{t("ui.exp.progress")}</h3>
        <Timeline exp={exp} siege={exp.siege !== undefined || canSiege(game, content)} />
        <h3 className="win-sub-title">{t("ui.exp.info")}</h3>
        <Info game={game} exp={exp} />
        <Actions key={`${exp.phase}-${exp.weeksOut}`} exp={exp} game={game} />
      </Win>
      <Sortie game={game} exp={exp} />
    </div>
  );
}
