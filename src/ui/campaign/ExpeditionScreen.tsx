import { useState } from "react";
import { nameText, t } from "@content/text";
import { battleExpedition, castleLeft, siegePending, willSurrender } from "@game/expedition";
import { detectChance } from "@game/intel";
import { canSiege } from "@game/levels";
import type { Trip } from "@game/nextDecision";
import type { Expedition, GameState } from "@game/types";
import { unitAbility } from "@game/units";
import { gearBonus } from "@game/workshop";
import { Win } from "@ui/theme/Win";
import { campaignContent, useCampaignStore } from "./campaignStore";
import { isTrial } from "@game/trial";
import { AdBonus } from "./AdBonus";
import { GainsPanel } from "./Gains";
import { TrialNote } from "./TrialNote";
import { ConquestCards } from "./ConquestCards";
import { HostageOffer } from "./FamilyPanels";
import { abilityText, clockText, placeName } from "./format";
import { GradeBoxes } from "./ReportPanel";
import { Word, WordText } from "./Words";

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
    return (
      <>
        <div className="small dim">{t("ui.exp.dungeonNote")}</div>
        {isTrial(exp.targetId, content) && exp.result === undefined && (
          <TrialNote game={game} unitIds={exp.units} />
        )}
      </>
    );
  }
  const report = game.intel[exp.targetId];
  return (
    <div className="small exp-info">
      {report === undefined ? (
        <div className="red">
          <WordText text={t("ui.exp.noReport")} words={["fog"]} />
        </div>
      ) : (
        <>
          <div>
            {t("ui.exp.report", { when: clockText(report.takenAt), level: report.takenLevel })}
          </div>
          <div>
            <Word id="intel">{t("ui.exp.trust")}</Word>{" "}
            <GradeBoxes level={report.level} taken={report.takenLevel} />{" "}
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
    id === undefined ? undefined : nameText(game.player.generals.find((g) => g.id === id)?.name);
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
            <th>
              <Word id="ability">{t("ui.barracks.col.ability")}</Word>
            </th>
            <th>
              <Word id="cohesion">{t("ui.barracks.col.cohesion")}</Word>
            </th>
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
                  {nameText(u.name)}
                  {reserve && <span className="tiny"> · {t("ui.deploy.reserves")}</span>}
                  {out && <span className="tiny red"> · {t("ui.exp.outOfSiege")}</span>}
                </td>
                <td>{t(`troop.${u.troop}`)}</td>
                <td>{abilityText(unitAbility(u, content), gearBonus(game, u.troop, content))}</td>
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
function SiegeActions({ exp, game }: { exp: Expedition; game: GameState }) {
  const advance = useCampaignStore((s) => s.advance);
  const assault = useCampaignStore((s) => s.assault);
  const acceptSurrender = useCampaignStore((s) => s.acceptSurrender);
  const fightAsIs = useCampaignStore((s) => s.fightAsIs);
  const setScreen = useCampaignStore((s) => s.setScreen);
  const def = campaignContent().kingdoms.find((k) => k.id === exp.targetId);
  // 원정이 둘이면 전투는 선포 순서대로 치른다(5단계 T52).
  const pending = siegePending(exp) && battleExpedition(game) === exp;
  const reparations = (
    <button
      type="button"
      onClick={() => {
        advance("retreat", exp.targetId);
      }}
    >
      {t("ui.exp.reparations", { n: def?.production ?? 0 })}
    </button>
  );
  // 성에 남은 부대가 패주 기준 이하면 싸우지 않는다(T156).
  if (willSurrender(game, exp, campaignContent())) {
    return (
      <div className="exp-actions">
        <span className="gold small">{t("ui.exp.surrender", { n: castleLeft(game, exp) })}</span>
        <button
          type="button"
          autoFocus
          className="active"
          onClick={() => {
            acceptSurrender(exp.targetId);
          }}
        >
          {t("ui.exp.takeSurrender")}
        </button>
        {reparations}
      </div>
    );
  }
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
            assault(exp.targetId, false);
          }}
        >
          {t("ui.exp.toSiege")}
        </button>
      )}
      {/* 야전에 이긴 편성 그대로 이어 싸우는 지름길(T152). */}
      <button
        type="button"
        onClick={() => {
          if (pending) fightAsIs();
          else assault(exp.targetId, true);
        }}
      >
        {t("ui.exp.siegeNow")}
      </button>
      {reparations}
    </div>
  );
}

/** 공성 승리 뒤 점령 선택. 점령 처리는 T32에서 연다. 지금은 점령 없이 돌아올 수만 있다. */
/**
 * 점령 선택(3단계 T32). 두 선택의 위협도와 영지 계절 수입을 나란히 보이고, 한 번 더 눌러 확정한다.
 * 카드 모양의 선택 화면은 T34.
 */
/** 「다음 결정까지」가 멈춘 까닭(T62). 그 뒤 판이 바뀌었으면 보이지 않는다. */
export function TripNotice({ trip, game }: { trip: Trip | null; game: GameState }) {
  const select = useCampaignStore((s) => s.select);
  const setScreen = useCampaignStore((s) => s.setScreen);
  if (trip === null || trip.state !== game || trip.stop.reason === "refused") return null;
  const stop = trip.stop;
  return (
    <div className="exp-trip small" role="status">
      {trip.weeks > 0 && <div className="dim">{t("ui.trip.weeks", { n: trip.weeks })}</div>}
      {stop.reason === "events" &&
        stop.events.map((e) => (
          <div key={`${e.kind}-${e.targetId}`} className="gold">
            {t(`ui.trip.${e.kind}`, { target: placeName(e.targetId) })}
            {e.kind === "scout" && e.detected && (
              <span className="red"> {t("ui.trip.detected")}</span>
            )}
            {e.kind === "scout" && (
              <button
                type="button"
                className="trip-report"
                onClick={() => {
                  select(e.targetId);
                  setScreen("report");
                }}
              >
                {t("ui.map.openReport")}
              </button>
            )}
          </div>
        ))}
      {stop.reason === "seasonEdge" && (
        <div className="gold">{t("ui.trip.seasonEdge", { n: stop.fronts })}</div>
      )}
      {stop.reason === "waiting" && (
        <div className="gold">{t("ui.trip.waiting", { target: placeName(stop.targetId) })}</div>
      )}
    </div>
  );
}

function Actions({ exp, game }: { exp: Expedition; game: GameState }) {
  const advance = useCampaignStore((s) => s.advance);
  const toDecision = useCampaignStore((s) => s.advanceToDecision);
  const fightAsIs = useCampaignStore((s) => s.fightAsIs);
  const setScreen = useCampaignStore((s) => s.setScreen);
  const [confirming, setConfirming] = useState(false);
  const content = campaignContent();
  const spec = content.campaign.intel.confirm;

  if (exp.phase === "siege") return <SiegeActions exp={exp} game={game} />;
  if (exp.phase === "conquest") return <ConquestCards exp={exp} game={game} />;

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
            setScreen("keep");
          }}
        >
          {t("ui.exp.toHq")}
        </button>
      </div>
    );
  }

  const arrived = exp.phase === "battle";
  // 같은 주에 둘이 닿았으면 선포 순서가 앞선 원정의 전투부터(5단계 T52).
  const first = battleExpedition(game);
  if (arrived && first !== undefined && first !== exp) {
    return (
      <div className="exp-actions small dim">
        {t("ui.exp.otherFirst", { target: placeName(first.targetId) })}
      </div>
    );
  }
  if (confirming) {
    return (
      <div className="confirm-box small">
        <div className="gold">
          {t("ui.exp.confirmBox", {
            cost: spec.cost,
            p: Math.round(detectChance(game, spec.detect, exp.targetId, content) * 100),
          })}
        </div>
        <div className="confirm-actions">
          <button
            type="button"
            autoFocus
            onClick={() => {
              advance("confirmScout", exp.targetId);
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
        <>
          <button type="button" autoFocus className="active" onClick={toDecision}>
            {t("ui.exp.toDecision")}
          </button>
          <button
            type="button"
            onClick={() => {
              advance("continue", exp.targetId);
            }}
          >
            {t("ui.exp.continue")}
          </button>
        </>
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
      {arrived && (
        <button type="button" onClick={fightAsIs}>
          {t("ui.exp.fightNow")}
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
            advance("retreat", exp.targetId);
          }}
        >
          {t("ui.exp.retreat")}
        </button>
      )}
    </div>
  );
}

export function ExpeditionScreen({ game }: { game: GameState }) {
  const [picked, setPicked] = useState<string | null>(null);
  const trip = useCampaignStore((s) => s.trip);
  const gains = useCampaignStore((s) => s.gains);
  const setScreen = useCampaignStore((s) => s.setScreen);
  const content = campaignContent();
  // 원정이 둘이면(5단계 T52) 고른 원정, 없으면 전투를 기다리는 원정, 그다음 선포 순서의 첫째를 본다.
  const exp =
    game.expeditions.find((e) => e.targetId === picked) ??
    battleExpedition(game) ??
    game.expeditions[0];
  if (exp === undefined) {
    return (
      <Win title={t("ui.exp.title")}>
        <div className="small dim">{t("ui.exp.none")}</div>
        <div className="small">{t("ui.exp.noneHow")}</div>
        <div className="map-actions">
          <button
            type="button"
            onClick={() => {
              setScreen("map");
            }}
          >
            {t("ui.exp.toMap")}
          </button>
        </div>
      </Win>
    );
  }
  return (
    <div className="expedition">
      {game.expeditions.length > 1 && (
        <div className="exp-fronts" role="tablist">
          {game.expeditions.map((e) => (
            <button
              key={e.targetId}
              type="button"
              role="tab"
              aria-selected={e === exp}
              className={e === exp ? "selected" : undefined}
              onClick={() => {
                setPicked(e.targetId);
              }}
            >
              {t("ui.exp.front", { target: placeName(e.targetId), phase: t(`phase.${e.phase}`) })}
            </button>
          ))}
        </div>
      )}
      <Win
        title={`${t("ui.exp.title")} · ${placeName(exp.targetId)}`}
        sub={
          exp.phase === "done"
            ? undefined
            : t("ui.exp.upkeep", {
                n: content.campaign.economy.expeditionPerUnitWeek * exp.units.length,
              })
        }
        important
        className="exp-main"
      >
        {/* 휴대폰 가로의 첫 화면에 들게 맨 위에 둔다(T158). */}
        {gains !== null && <GainsPanel gains={gains} />}
        <h3 className="win-sub-title">{t("ui.exp.progress")}</h3>
        <Timeline exp={exp} siege={exp.siege !== undefined || canSiege(game, content)} />
        <h3 className="win-sub-title">{t("ui.exp.info")}</h3>
        <Info game={game} exp={exp} />
        <TripNotice trip={trip} game={game} />
        {/* 이겨서 돌아오는 원정에만. 배치와 전투 앞에는 광고를 두지 않는다(T154). */}
        {exp.result?.won === true && (exp.phase === "return" || exp.phase === "done") && (
          <AdBonus game={game} kind="spoils" />
        )}
        <Actions key={`${exp.phase}-${exp.weeksOut}`} exp={exp} game={game} />
        {exp.targetKind === "kingdom" && <HostageOffer game={game} kingdomId={exp.targetId} />}
      </Win>
      <Sortie game={game} exp={exp} />
    </div>
  );
}
