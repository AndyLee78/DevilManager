import { nameText, t } from "@content/text";
import { STAFF_ROLES, delegated, staffEfficiency, staffMember } from "@game/staff";
import type { GameState, StaffReportItem, StaffRole } from "@game/types";
import { Portrait } from "@ui/theme/Portrait";
import { HelpTitle } from "@ui/theme/Help";
import { Win } from "@ui/theme/Win";
import { campaignContent, useCampaignStore } from "./campaignStore";
import { placeName } from "./format";
import { StaffAdvicePanel } from "./StaffAdvicePanel";

/**
 * 참모(5단계 T59). 기획서 4.2절, 데이터 명세 11.8절.
 * 자리 넷(교관·집사·첩보관·총독), 앉힐 수 있는 은퇴 장군, 위임 켜고 끄기, 효율. 지난 계절의 예외 보고.
 */

/** 자리의 능력 이름: 교관·총독은 통솔, 집사·첩보관은 교섭. */
function statOf(role: StaffRole): "lead" | "neg" {
  return role === "drill" || role === "governor" ? "lead" : "neg";
}

function pct(n: number): number {
  return Math.round(n * 100);
}

function Seat({ game, role }: { game: GameState; role: StaffRole }) {
  const content = campaignContent();
  const appoint = useCampaignStore((s) => s.appointStaff);
  const setDelegate = useCampaignStore((s) => s.setDelegate);
  const member = staffMember(game, role);
  const on = delegated(game, role);
  const stat = statOf(role);
  const seatedElsewhere = new Set(
    STAFF_ROLES.filter((r) => r !== role)
      .map((r) => game.staff.seats[r])
      .filter((x): x is string => x !== undefined),
  );
  const anyRetired = game.player.generals.some((g) => g.retired);
  const candidates = game.player.generals.filter((g) => g.retired && !seatedElsewhere.has(g.id));
  return (
    <Win
      title={t(`staff.role.${role}`)}
      sub={t("ui.staff.efficiency", { n: pct(staffEfficiency(game, role, content)) })}
      help={
        <>
          <div>{t(`staff.duty.${role}`)}</div>
          <div>{t(on ? "ui.staff.delegateOn" : "ui.staff.delegateOff")}</div>
        </>
      }
      className="staff-seat"
    >
      <div className="staff-member small">
        <Portrait id={member?.portraitId} size="sm" />
        <div>
          {member === undefined ? (
            <span className="dim">{t("ui.staff.empty")}</span>
          ) : (
            <>
              <b>{nameText(member.name)}</b>
              <div className="tiny dim">
                {t(`ui.staff.stat.${stat}`)} {Math.round(member[stat])}
              </div>
            </>
          )}
        </div>
      </div>
      <label className="small staff-pick">
        {t("ui.staff.seat")}{" "}
        <select
          value={member?.id ?? ""}
          onChange={(e) => {
            appoint(role, e.target.value === "" ? null : e.target.value);
          }}
        >
          <option value="">{t("ui.staff.none")}</option>
          {candidates.map((g) => (
            <option key={g.id} value={g.id}>
              {nameText(g.name)} · {t(`ui.staff.stat.${stat}`)} {Math.round(g[stat])}
            </option>
          ))}
        </select>
      </label>
      {candidates.length === 0 && anyRetired && (
        <div className="tiny dim">{t("ui.staff.noRetired")}</div>
      )}
      <label className="small staff-delegate">
        <input
          type="checkbox"
          checked={on}
          onChange={(e) => {
            setDelegate(role, e.target.checked);
          }}
        />{" "}
        {t("ui.staff.delegate")}
      </label>
    </Win>
  );
}

function reportParams(item: StaffReportItem): Record<string, string | number> {
  const out: Record<string, string | number> = {};
  for (const [k, v] of Object.entries(item.params)) {
    out[k] = k === "kingdom" || k === "other" ? placeName(String(v)) : v;
  }
  return out;
}

/** 지난 계절의 예외 보고. 본부 소식 아래와 참모 화면에 같이 보인다. */
export function StaffReport({ game }: { game: GameState }) {
  const items = game.staff.report;
  if (items.length === 0) return null;
  return (
    <Win
      title={t("ui.staff.report")}
      sub={t("ui.hq.newsCount", { n: items.length })}
      className="staff-report"
    >
      {items.map((item, i) => (
        <div key={i} className="news-item small">
          <span className="pill">{t(`staff.role.${item.role}`)}</span>{" "}
          {t(`staff.report.${item.kind}`, reportParams(item))}
        </div>
      ))}
    </Win>
  );
}

export function StaffScreen({ game }: { game: GameState }) {
  const content = campaignContent();
  const s = content.campaign.staff;
  return (
    <div className="staff">
      <div className="staff-head">
        <HelpTitle
          className="win-sub-title"
          help={t("ui.staff.head", {
            empty: pct(s.emptyEfficiency),
            base: s.statBase,
            per: Math.round(s.perPoint * 1000) / 10,
          })}
        >
          {t("ui.staff.headTitle")}
        </HelpTitle>
        {!game.player.generals.some((g) => g.retired) && (
          <div className="dim">{t("ui.staff.noRetired")}</div>
        )}
      </div>
      <div className="staff-seats">
        {STAFF_ROLES.map((role) => (
          <Seat key={role} game={game} role={role} />
        ))}
      </div>
      <StaffAdvicePanel game={game} />
      <StaffReport game={game} />
    </div>
  );
}
