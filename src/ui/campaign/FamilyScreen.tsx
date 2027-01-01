import { nameText, t } from "@content/text";
import type { StatId } from "@engine/battle/types";
import { childCap } from "@game/birth";
import { birthChance, compatibility } from "@game/compat";
import { coupleTimeBlock } from "@game/coupleTime";
import { eduSlots, inSchoolAge, projectChild } from "@game/education";
import { childGrowth } from "@game/growth";
import { FAMILY_CONSTRUCTION_KINDS } from "@game/facilities";
import {
  actGains,
  affinityForecast,
  familyUpkeep,
  lordAway,
  neglectStreak,
  manorLevel,
  plannedFamilyCosts,
  tutorCount,
} from "@game/family";
import { marriageBlock, spouseCap, spouseCount } from "@game/marriage";
import type { Child, Clock, EduPolicy, FamilyMember, GameState } from "@game/types";
import { Bar, Win } from "@ui/theme/Win";
import { Fragment, useState } from "react";
import { campaignContent, useCampaignStore } from "./campaignStore";
import { BloodMark } from "./BloodMark";
import { BuildMenu } from "./BuildMenu";
import { CoupleScene } from "./CoupleScene";
import { GrowthHistory } from "./GrowthHistory";
import { PortraitZoom } from "./PortraitZoom";
import { money, placeName } from "./format";
import { Part, Parts } from "./Parts";
import { Word } from "./Words";

/**
 * 가문(4단계 T46): 배우자·후보 카드, 아이 목록, 축제, 가문 시설, 이번 계절 가문 지출.
 * 값은 game 함수가 계산한 것을 보인다. 아이는 이름·나이·가문 문장·교육 기록만 보인다(수위 규칙).
 */

const STATS: readonly StatId[] = ["hp", "def", "thr", "atk", "crit", "mind", "spd", "sup"];
const EDU: readonly EduPolicy[] = ["front", "middle", "back", "lead", "neg"];

/** 부부의 시간 대사의 가짓수. 계절마다 다음 대사로 넘어간다(T152). */
const COUPLE_LINES = 3;
const SEASONS = 4;
function coupleLineAt(c: Clock): number {
  return (c.year * SEASONS + c.season) % COUPLE_LINES;
}

/**
 * 이번 계절 행동 하나(선물·공동 행사). 누르면 켜고 끄는 단추다. 행동은 계절 끝에 한다(기획서 15.4절).
 * 켜진 단추는 금 테두리와 체크 표시(CSS)로 보인다.
 */
function ActToggle({
  on,
  title,
  sub,
  warn,
  onToggle,
}: {
  on: boolean;
  title: string;
  sub: string;
  warn?: string;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      className={on ? "family-act active" : "family-act"}
      aria-pressed={on}
      onClick={onToggle}
    >
      <span className="family-act-title">{title}</span>
      <span className="tiny dim">{sub}</span>
      {warn !== undefined && <span className="tiny red">{warn}</span>}
    </button>
  );
}

function MemberCard({
  m,
  game,
  forecast,
}: {
  m: FamilyMember;
  game: GameState;
  forecast: number | undefined;
}) {
  const content = campaignContent();
  const f = content.campaign.family;
  const setPolicy = useCampaignStore((s) => s.setFamilyPolicy);
  const marry = useCampaignStore((s) => s.marry);
  const policy = m.policy ?? { gift: false, event: false };
  const gains = actGains(game, m, content);
  const gain = (x: number) => String(Math.round(x * 10) / 10);
  const block = marriageBlock(game, m.id, content);
  const married = m.marriedAt !== undefined;
  const neglect = neglectStreak(game, content);
  return (
    <div className="family-card">
      <div className="family-card-top">
        <PortraitZoom
          id={m.profile.portraitId}
          label={nameText(m.profile.name)}
          caption={
            <>
              <b className="gold">{nameText(m.profile.name)}</b>{" "}
              <span className="small dim">
                {t("ui.family.age", { n: m.age })} · {placeName(m.kingdomId)}
              </span>
            </>
          }
        />
        <div className="family-card-info">
          <div className="family-card-head">
            <b className="gold">{nameText(m.profile.name)}</b>{" "}
            <span className="tiny dim">
              {t("ui.family.age", { n: m.age })} · {placeName(m.kingdomId)}
            </span>{" "}
            <span className="pill">{t(`ui.family.joined.${m.joinedBy}`)}</span>
            {married && <span className="pill ok">{t("ui.family.married")}</span>}
            {m.grudge === true && (
              <span className="pill rumor">
                <Word id="grudge">{t("ui.family.grudge")}</Word>
              </span>
            )}
            {m.twistedPride === true && (
              <span className="pill">
                <Word id="pride">{t("ui.family.twistedPride")}</Word>
              </span>
            )}
          </div>
          <div className="small family-affinity">
            <span className="dim">
              <Word id="affinity">{t("ui.family.affinity")}</Word>
            </span>{" "}
            <b>{Math.round(m.affinity)}</b>
            <Bar ratio={m.affinity / f.affinityMax} />
          </div>
          <div className="tiny">
            {t("ui.family.aura")}{" "}
            <span className={m.grudge === true ? "red" : "gold"}>
              <Word id={`aura.${m.profile.aura}`}>{t(`aura.${m.profile.aura}`)}</Word>
            </span>
            {m.grudge === true && <span className="dim"> ({t("ui.family.auraPenalty")})</span>} ·{" "}
            {t("ui.family.traits")}{" "}
            {m.profile.traits.map((x, i) => (
              <Fragment key={x}>
                {i > 0 && "·"}
                <Word id={`trait.${x}`}>{t(`trait.${x}`)}</Word>
              </Fragment>
            ))}
          </div>
          <CompatLine m={m} game={game} />
        </div>
      </div>
      <div className="family-actions">
        <div className="family-act-row">
          <ActToggle
            on={policy.gift}
            title={t("ui.family.act.gift")}
            sub={t("ui.family.act.giftSub", { n: gain(gains.gift), cost: f.gift.cost })}
            onToggle={() => {
              setPolicy(m.id, { ...policy, gift: !policy.gift });
            }}
          />
          <ActToggle
            on={policy.event}
            title={t("ui.family.act.event")}
            sub={t("ui.family.act.eventSub", { n: gain(gains.event), cost: f.event.cost })}
            {...(lordAway(game) ? { warn: t("ui.family.act.eventAway") } : {})}
            onToggle={() => {
              setPolicy(m.id, { ...policy, event: !policy.event });
            }}
          />
        </div>
        <div className="tiny">
          {forecast !== undefined &&
            t("ui.family.act.forecast", {
              from: Math.round(m.affinity),
              to: Math.round(forecast),
            })}
          {!policy.gift && !policy.event && <span className="dim"> · {t("ui.family.stay")}</span>}
          {neglect !== undefined && (
            <div className="red">
              {t("ui.family.neglect", { n: neglect, drop: Math.abs(f.neglect) })}
            </div>
          )}
        </div>
      </div>
      {married && <CoupleTime m={m} game={game} />}
      {!married && (
        <div className="family-marry">
          <button
            type="button"
            disabled={block !== undefined || game.decisionsLeft <= 0}
            onClick={() => {
              marry(m.id);
            }}
          >
            {t("ui.family.marry")}
          </button>{" "}
          <span className="tiny dim">
            {block !== undefined
              ? t(`error.${block}`)
              : t("ui.family.marryNote", { n: content.campaign.marriage.minAffinity })}
          </span>
        </div>
      )}
    </div>
  );
}

/** 부부 상성과 그 이유(2026-12-07 개정). 값은 game/compat이 정한다. */
function CompatLine({ m, game }: { m: FamilyMember; game: GameState }) {
  const content = campaignContent();
  const c = compatibility(game, m, content);
  return (
    <div className="tiny family-compat">
      <Word id="compat">{t("ui.family.compat")}</Word>{" "}
      <b className={c.grade === "high" ? "gold" : c.grade === "low" ? "red" : ""}>
        {t(`ui.family.compat.${c.grade}`)}
      </b>
      {c.reasons.length > 0 && (
        <span className="dim">
          {" "}
          ({c.reasons.map((r) => t(`ui.family.compatReason.${r}`)).join(", ")})
        </span>
      )}
    </div>
  );
}

/**
 * 부부의 시간(2026-12-07 개정, 기획서 16장): 확인 창 → 큰 결정 → 그 자리의 결과.
 * 결정하면 그림자 장면(T103)이 뜨고, 그 뒤로는 대사 한 줄과 결과 한 줄을 줄에 남긴다. 결과는 game.coupleTime에서 읽는다.
 */
function CoupleTime({ m, game }: { m: FamilyMember; game: GameState }) {
  const content = campaignContent();
  const take = useCampaignStore((s) => s.coupleTime);
  const [asking, setAsking] = useState(false);
  const [scene, setScene] = useState(false);
  const done = (game.coupleTime ?? []).find((x) => x.memberId === m.id);
  const grade = compatibility(game, m, content).grade;
  if (done !== undefined) {
    const child = (game.children ?? []).find((c) => c.id === done.childId);
    const result = (
      <>
        <div className="family-couple-line">
          {t(`ui.family.coupleLine.${grade}.${coupleLineAt(game.clock)}`)}
        </div>
        <div className={child === undefined ? "dim" : "gold"}>
          {child === undefined
            ? t("ui.family.coupleNone")
            : t("ui.family.coupleBorn", { child: child.name })}
        </div>
      </>
    );
    return (
      <div className="family-couple family-couple-scene small">
        <span className="pill">{t("ui.family.coupleDone")}</span>
        {result}
        {scene && (
          <CoupleScene
            onClose={() => {
              setScene(false);
            }}
          >
            {result}
          </CoupleScene>
        )}
      </div>
    );
  }
  const block = coupleTimeBlock(game, m.id, content);
  const p = Math.round(birthChance(game, m, content) * 100);
  const blocked = block !== undefined || game.decisionsLeft <= 0;
  return (
    <div className="family-couple">
      <button
        type="button"
        disabled={blocked}
        onClick={() => {
          setAsking(true);
        }}
      >
        {t("ui.family.coupleTime")}
      </button>{" "}
      <span className="tiny dim">
        {block !== undefined
          ? t(`error.${block}`)
          : game.decisionsLeft <= 0
            ? t("error.noDecisionsLeft")
            : t("ui.family.coupleTimeNote", { p })}
      </span>
      {asking && !blocked && (
        <div className="confirm-box small">
          <div>
            {t("ui.family.coupleTimeAsk", { name: m.profile.name, n: game.decisionsLeft, p })}
          </div>
          <div className="confirm-actions">
            <button
              type="button"
              autoFocus
              onClick={() => {
                setAsking(false);
                setScene(true);
                take(m.id);
              }}
            >
              {t("ui.family.coupleTimeYes")}
            </button>
            <button
              type="button"
              onClick={() => {
                setAsking(false);
              }}
            >
              {t("ui.family.coupleTimeNo")}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** 가문 문장 실루엣. 아이에게는 얼굴 초상을 쓰지 않는다. */
function Crest() {
  return <span className="family-crest" aria-hidden="true" />;
}

function bandText(b: [number, number]): string {
  return `${Math.round(b[0])}~${Math.round(b[1])}`;
}

function ChildRow({ c, game }: { c: Child; game: GameState }) {
  const content = campaignContent();
  const setEdu = useCampaignStore((s) => s.setEducation);
  const view = projectChild(c);
  const mother = game.family.find((m) => m.id === c.motherId)?.profile.name;
  const school = inSchoolAge(c.age, content);
  return (
    <>
      <tr>
        <td>
          <Crest />
        </td>
        <td className="gold">
          {nameText(c.name)}
          {c.bloodTrait !== undefined && (
            <div className="tiny">
              <BloodMark trait={c.bloodTrait} />
            </div>
          )}
        </td>
        <td className="num">{c.age}</td>
        <td className="tiny dim">{nameText(mother) ?? "—"}</td>
        <td className="tiny family-pot">
          {STATS.map((s) => (
            <span key={s} className="family-band">
              {t(`stat.${s}`)} {bandText(view.seedBand[s])}
            </span>
          ))}
          <span className="family-band">
            {t("ui.roster.col.lead")} {bandText(view.seedBand.lead)}
          </span>
        </td>
        <td className="num">{t("ui.family.eduYears", { n: view.eduYears })}</td>
        <td>
          {view.aptitude === undefined ? (
            <span className="faint">—</span>
          ) : (
            t(`row.${view.aptitude}`)
          )}
        </td>
        <td>
          {school ? (
            <select
              value={c.eduPolicy ?? ""}
              aria-label={t("ui.family.eduPolicy")}
              onChange={(e) => {
                const v = e.target.value;
                setEdu(c.id, v === "" ? null : (v as EduPolicy));
              }}
            >
              <option value="">{t("ui.family.edu.none")}</option>
              {EDU.map((p) => (
                <option key={p} value={p}>
                  {t(`ui.family.edu.${p}`)}
                </option>
              ))}
            </select>
          ) : (
            <span className="tiny dim">
              {c.age < content.campaign.education.ages[0]
                ? t("ui.family.tooYoung")
                : t("ui.family.schoolDone")}
            </span>
          )}
        </td>
      </tr>
      <tr className="growth-row">
        <td />
        <td colSpan={7}>
          <details>
            <summary className="tiny">{t("ui.growth.title")}</summary>
            <GrowthHistory growth={childGrowth(game, c, content)} />
          </details>
        </td>
      </tr>
    </>
  );
}

function Children({ game }: { game: GameState }) {
  const content = campaignContent();
  const children = game.children ?? [];
  const taught = children.filter((c) => c.eduPolicy !== undefined).length;
  return (
    <Win
      title={t("ui.family.children")}
      sub={t("ui.family.childrenSub", {
        n: children.length,
        cap: childCap(game, content),
        taught,
        slots: eduSlots(game, content),
      })}
      help={t("ui.family.childNote")}
      className="family-children"
    >
      {children.length === 0 ? (
        <div className="small dim">{t("ui.family.noChildren")}</div>
      ) : (
        <table className="table family-table">
          <thead>
            <tr>
              <th />
              <th>{t("ui.roster.col.name")}</th>
              <th className="num">{t("ui.roster.col.age")}</th>
              <th>{t("ui.family.col.mother")}</th>
              <th>
                <Word id="potential">{t("ui.family.col.potential")}</Word>
              </th>
              <th className="num">{t("ui.family.col.edu")}</th>
              <th>
                <Word id="aptitude">{t("ui.family.col.aptitude")}</Word>
              </th>
              <th>{t("ui.family.eduPolicy")}</th>
            </tr>
          </thead>
          <tbody>
            {children.map((c) => (
              <ChildRow key={c.id} c={c} game={game} />
            ))}
          </tbody>
        </table>
      )}
    </Win>
  );
}

/** 이번 계절 가문 지출: 유지비(정산), 선물·공동 행사·축제(방침, 공물이 모자라면 일어나지 않는다). */
function Expenses({ game }: { game: GameState }) {
  const content = campaignContent();
  const f = content.campaign.family;
  const setFestival = useCampaignStore((s) => s.setFestival);
  const { gift: gifts, event: events, festival } = plannedFamilyCosts(game, content);
  const upkeep = familyUpkeep(game, content);
  return (
    <Win
      title={t("ui.family.expenses")}
      help={
        <>
          <div>{t("ui.family.expensesNote")}</div>
          <div>{t("ui.family.eventNote", { unrest: f.event.unrest })}</div>
        </>
      }
      className="family-expenses"
    >
      <div className="small family-festival">
        <label>
          <input
            type="checkbox"
            checked={game.festival === true}
            onChange={() => {
              setFestival(game.festival !== true);
            }}
          />{" "}
          {t("ui.family.festival", { cost: f.festival.cost, n: f.festival.gain })}
        </label>
      </div>
      <table className="table small">
        <tbody>
          <tr>
            <td>{t("ledger.upkeep.family")}</td>
            <td className="num red">{money(-upkeep)}</td>
          </tr>
          <tr>
            <td>{t("ledger.family.gift")}</td>
            <td className="num red">{money(-gifts)}</td>
          </tr>
          <tr>
            <td>{t("ledger.family.event")}</td>
            <td className="num red">{money(-events)}</td>
          </tr>
          <tr>
            <td>{t("ledger.family.festival")}</td>
            <td className="num red">{money(-festival)}</td>
          </tr>
          <tr>
            <td className="gold">{t("ui.family.total")}</td>
            <td className="num gold">{money(-(upkeep + gifts + events + festival))}</td>
          </tr>
        </tbody>
      </table>
    </Win>
  );
}

function Facilities({ game }: { game: GameState }) {
  const content = campaignContent();
  return (
    <Win title={t("ui.family.facilities")} className="family-facilities">
      <div className="small">
        {t("ui.family.manorLine", {
          level: manorLevel(game),
          spouses: spouseCount(game),
          cap: spouseCap(game, content),
        })}
      </div>
      {game.construction !== null && (
        <div className="small gold">
          {t("ui.hq.waitBuild", { facility: t(`facility.${game.construction.kind}`) })}
        </div>
      )}
      <BuildMenu
        game={game}
        kinds={FAMILY_CONSTRUCTION_KINDS}
        level={(k) => (k === "manor" ? manorLevel(game) : tutorCount(game))}
      />
    </Win>
  );
}

export function FamilyScreen({ game }: { game: GameState }) {
  const forecast = affinityForecast(game, campaignContent());
  return (
    <Parts
      className="family"
      tabs={[
        { id: "spouse", label: t("ui.part.spouse") },
        { id: "children", label: t("ui.family.children") },
        { id: "house", label: t("ui.part.house") },
      ]}
    >
      <Part id="spouse">
        <Win
          title={t("ui.family.members")}
          sub={t("ui.family.membersSub", { n: game.family.length })}
          help={t("ui.family.policy")}
          className="family-members"
        >
          {game.family.length === 0 ? (
            <div className="small dim">{t("ui.family.noMembers")}</div>
          ) : (
            <div className="family-cards">
              {game.family.map((m) => (
                <MemberCard key={m.id} m={m} game={game} forecast={forecast[m.id]} />
              ))}
            </div>
          )}
        </Win>
      </Part>
      <Part id="children">
        <Children game={game} />
      </Part>
      <Part id="house">
        <Expenses game={game} />
        <Facilities game={game} />
      </Part>
    </Parts>
  );
}
