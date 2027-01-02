import { nameText, t } from "@content/text";
import { chronicleName, chronicleNo } from "@game/chronicle";
import {
  commandsOf,
  nextAdults,
  successions,
  successors,
  type Command,
  type Succession,
} from "@game/succession";
import type { ChronicleState, GameState, GeneralState } from "@game/types";
import { assignCohesion, hasTradition } from "@game/traditions";
import { Win } from "@ui/theme/Win";
import { campaignContent, useCampaignStore } from "./campaignStore";
import { placeName, seasonText, signed } from "./format";
import { traditionName } from "./tradition";
import { AssignSleepNote } from "./TraditionList";

/**
 * 계승(T69, 개선 기획서 I-09): 은퇴 예고, 후임 후보, 전임 장군과 부대의 공동 기록.
 * 판정과 수치는 game/succession이 계산한다. 배속은 병영에서 한다.
 */

/** 후보는 앞의 몇 명만 보인다. 모두는 병영의 장군 목록에 있다. 화면 배치의 수다. */
const SHOWN = 3;

function CommandView({ chronicle, x }: { chronicle: ChronicleState; x: Command }) {
  const { tenure, battles } = x;
  return (
    <li>
      <span className="gold">{nameText(chronicleName(chronicle, tenure.unit))}</span>{" "}
      <span className="tiny dim">
        {tenure.from === undefined ? t("ui.history.before") : seasonText(tenure.from)} ~{" "}
        {tenure.to === undefined ? t("ui.history.now") : seasonText(tenure.to)}
        {tenure.end !== undefined && <> · {t(`ui.history.end.${tenure.end}`)}</>}
      </span>
      {battles.length === 0 ? (
        <div className="tiny dim">{t("ui.succession.noBattle")}</div>
      ) : (
        <ul className="tiny">
          {battles.map((e) => (
            <li key={e.id}>
              <span className="dim">{seasonText(e.when)}</span>{" "}
              {t(`chronicle.${e.kind}`, { place: placeName(e.place!) })}
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

/** 장군의 지휘 기록. 이끈 부대가 없으면 아무것도 보이지 않는다. */
export function CommandRecord({ g, game }: { g: GeneralState; game: GameState }) {
  const no = chronicleNo(game.chronicle, "person", g);
  const list = no === undefined ? [] : commandsOf(game.chronicle, no);
  if (list.length === 0) return null;
  return (
    <details>
      <summary className="tiny">{t("ui.succession.record")}</summary>
      <ul className="small command-record">
        {list.map((x, i) => (
          <CommandView key={i} chronicle={game.chronicle} x={x} />
        ))}
      </ul>
    </details>
  );
}

function SuccessionRow({ s, game }: { s: Succession; game: GameState }) {
  const content = campaignContent();
  const c = game.chronicle;
  const { unit, leaving, vacant } = s;
  const list = successors(game, unit, content);
  const former =
    vacant === undefined
      ? undefined
      : commandsOf(c, vacant.general).find((x) => x.tenure === vacant);
  const percent = leaving === undefined ? 0 : Math.round(leaving.outlook.nextSpring * 100);
  return (
    <li>
      <div>
        <b className="gold">{nameText(unit.name)}</b>{" "}
        <span className="dim">
          {t(`troop.${unit.troop}`)} ·{" "}
          {t("ui.succession.cohesion", { n: Math.round(unit.cohesion) })}
        </span>
      </div>
      {leaving !== undefined && (
        <div>
          {t(percent >= 100 ? "ui.succession.surely" : "ui.succession.maybe", {
            name: nameText(leaving.general.name),
            age: leaving.general.age,
            p: percent,
            n: leaving.outlook.untilForced,
          })}
        </div>
      )}
      {vacant !== undefined && (
        <div className="red">
          {t(`ui.succession.vacant.${vacant.end === "fell" ? "fell" : "retired"}`, {
            name: nameText(chronicleName(c, vacant.general)),
          })}
        </div>
      )}
      <AssignSleepNote unit={unit} />
      {hasTradition(unit, "threeGuards") && (
        <div className="tiny gold">
          {t("ui.tradition.keepsCoh", {
            name: traditionName("threeGuards"),
            n: signed(assignCohesion(unit, content)),
          })}
        </div>
      )}
      {former !== undefined && (
        <details>
          <summary className="tiny">{t("ui.succession.shared")}</summary>
          <ul className="small command-record">
            <CommandView chronicle={c} x={former} />
          </ul>
        </details>
      )}
      <div className="tiny dim">
        {list.length === 0
          ? t("ui.succession.noCandidate")
          : t("ui.succession.candidates", {
              list: list
                .slice(0, SHOWN)
                .map((x) =>
                  t("ui.succession.candidate", {
                    name: nameText(x.general.name),
                    age: x.general.age,
                    n: Math.round(x.ability),
                    fit: t(x.fits ? "ui.barracks.rowFits" : "ui.barracks.rowDiffers", {
                      row: t(`row.${x.general.naturalRow}`),
                    }),
                  }),
                )
                .join(" · "),
            })}
      </div>
    </li>
  );
}

export function SuccessionPanel({ game }: { game: GameState }) {
  const content = campaignContent();
  const setScreen = useCampaignStore((s) => s.setScreen);
  const rows = successions(game, content);
  const next = nextAdults(game, content);
  const camp = content.campaign;
  return (
    <Win title={t("ui.succession.title")} sub={String(rows.length)} className="succession">
      {rows.length === 0 ? (
        <div className="small dim">
          {t("ui.succession.none", { age: camp.aging.retireRollFrom })}
        </div>
      ) : (
        <>
          <ul className="small succession-list">
            {rows.map((s) => (
              <SuccessionRow key={s.unit.id} s={s} game={game} />
            ))}
          </ul>
          <div className="tiny dim">
            {t("ui.succession.cost", {
              coh: signed(camp.roster.assignGeneralCoh),
              w: camp.attach.adaptWeeks,
            })}
          </div>
          <button
            type="button"
            onClick={() => {
              setScreen("barracks");
            }}
          >
            {t("ui.succession.toBarracks")}
          </button>
        </>
      )}
      {next !== undefined && (
        <div className="tiny dim">
          {t("ui.succession.nextAdult", {
            list: next.names.map((n) => nameText(n)).join(", "),
            year: next.year,
          })}
        </div>
      )}
    </Win>
  );
}
