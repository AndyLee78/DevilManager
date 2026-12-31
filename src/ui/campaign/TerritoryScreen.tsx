import { useState } from "react";
import { nameText, t } from "@content/text";
import { coalitionWaiting } from "@game/coalitionView";
import { territoryIncome, taxRates, territoryKind } from "@game/territory";
import type { GameState, TerritoryState } from "@game/types";
import {
  garrisonChoices,
  garrisonOf,
  garrisonPreview,
  unrestOutlook,
  vassalTaxRate,
} from "@game/vassal";
import { canHarshTax } from "@game/levels";
import { unitAbility } from "@game/units";
import { HelpTitle } from "@ui/theme/Help";
import { Portrait } from "@ui/theme/Portrait";
import { Win } from "@ui/theme/Win";
import { campaignContent, useCampaignStore } from "./campaignStore";
import { HostageOffer, VassalCourtship } from "./FamilyPanels";
import { clockText, money, placeName, signed } from "./format";
import { WordText } from "./Words";

/**
 * 영지(3단계 T34): 속국별 주둔 지정, 불만 요인 내역, 반란 확률. 멸망 영지는 수입과 잔당.
 * 불만 전망은 game/vassal의 unrestOutlook이 계산한다.
 */

/** 주둔 지정(T33). 계절 방침이라 큰 결정을 쓰지 않는다. 고르는 동안 불만이 어떻게 될지 바로 보인다(Q-052). */
function GarrisonPicker({ kingdomId, game }: { kingdomId: string; game: GameState }) {
  const setGarrison = useCampaignStore((s) => s.setGarrison);
  const content = campaignContent();
  const t0 = game.territories[kingdomId]!;
  const max = content.campaign.conquest.maxGarrison;
  const [picked, setPicked] = useState<string[]>(t0.garrison);
  const p = garrisonPreview(game, kingdomId, picked, content);
  const changed =
    picked.length !== t0.garrison.length || picked.some((id) => !t0.garrison.includes(id));
  return (
    <div className="garrison-panel small">
      <div>
        {t("ui.map.garrison", { n: picked.length, max })}{" "}
        <span className="tiny dim">{t("ui.map.garrisonNote")}</span>
      </div>
      <div>{t("ui.terr.guardRule")}</div>
      <div className="garrison-list">
        {garrisonChoices(game, kingdomId, content).map(({ unit: u, gauge, blocked }) => {
          const on = picked.includes(u.id);
          const where = garrisonOf(game, u.id);
          return (
            <label key={u.id} className={blocked ? "dim" : undefined}>
              <input
                type="checkbox"
                checked={on}
                disabled={blocked || (!on && picked.length >= max)}
                onChange={() => {
                  setPicked(on ? picked.filter((x) => x !== u.id) : [...picked, u.id]);
                }}
              />{" "}
              {nameText(u.name)}
              {where !== undefined && where !== kingdomId && (
                <span className="tiny dim"> · {placeName(where)}</span>
              )}
              <span className="garrison-unit tiny dim">
                {t("ui.terr.guardUnit", {
                  g: gauge,
                  a: Math.round(unitAbility(u, content)),
                  c: Math.round(u.cohesion),
                })}
              </span>
            </label>
          );
        })}
      </div>
      <div className="garrison-preview" aria-live="polite">
        {t("ui.terr.gauge", { a: picked.length === 0 ? "-" : p.garrison, b: p.kingdom })}{" "}
        <b className={p.verdict === "stronger" ? "green" : "red"}>
          {t(`ui.terr.guard.${p.verdict}`)}
        </b>
        <div>{t("ui.terr.guardNext", { now: p.now, next: p.next })}</div>
      </div>
      <button
        type="button"
        disabled={!changed}
        onClick={() => {
          setGarrison(kingdomId, picked);
        }}
      >
        {t("ui.map.garrisonApply")}
      </button>
    </div>
  );
}

/** 속국 세율(5단계 T52 가혹 징수). 기본 세율 위 값은 상급 악마부터 고른다. */
function TaxPicker({ kingdomId, game }: { kingdomId: string; game: GameState }) {
  const content = campaignContent();
  const setTax = useCampaignStore((s) => s.setVassalTax);
  const c = content.campaign.conquest;
  const now = vassalTaxRate(game, kingdomId, content);
  const { base, harsh } = taxRates(game.territories[kingdomId], content);
  const open = canHarshTax(game, content);
  return (
    <div className="tax-panel small">
      {t("ui.terr.tax")}{" "}
      {[base, ...harsh].map((rate) => (
        <button
          key={rate}
          type="button"
          className={rate === now ? "selected" : undefined}
          aria-pressed={rate === now}
          disabled={rate > base && !open}
          onClick={() => {
            setTax(kingdomId, rate);
          }}
        >
          {t("ui.terr.taxRate", { n: Math.round(rate * 100) })}
        </button>
      ))}
      <div className="tiny dim">
        {t(open ? "ui.terr.taxNote" : "ui.terr.taxLocked", {
          n: c.harshTax.unrest,
          rank: t(`rank.${c.harshTax.rank}`),
        })}
      </div>
    </div>
  );
}

function VassalDetail({ tr, game }: { tr: TerritoryState; game: GameState }) {
  const content = campaignContent();
  const u = content.campaign.unrest;
  const o = unrestOutlook(game, tr.kingdomId, content);
  return (
    <>
      {tr.king !== undefined && (
        <div className="small court-princess">
          <Portrait id={tr.king.portraitId} size="sm" />
          <span>{t("ui.terr.king", { name: nameText(tr.king.name) })}</span>
        </div>
      )}
      <div className="small">
        <WordText text={t("ui.terr.unrestNow", { n: o.now })} words={["unrest"]} />
        <div className="unrest-bar">
          <span style={{ width: `${o.now}%` }} />
        </div>
      </div>
      <HelpTitle
        className="win-sub-title"
        help={t("ui.terr.chanceNote", {
          th: u.rebelThreshold,
          off: u.rebelOffset,
          spread: u.spreadToNeighbors,
        })}
      >
        {t("ui.terr.factors")}
      </HelpTitle>
      <table className="table small unrest-table">
        <tbody>
          {o.factors.map((f) => (
            <tr key={f.kind}>
              <td>{t(`unrest.factor.${f.kind}`, { n: u.veteranArmyThreshold })}</td>
              <td className={`num ${f.amount > 0 ? "red" : "green"}`}>{signed(f.amount)}</td>
            </tr>
          ))}
          <tr>
            <td>{t("ui.terr.factorSum")}</td>
            <td className={`num ${o.next >= u.rebelThreshold ? "red" : "gold"}`}>{o.next}</td>
          </tr>
          <tr>
            <td>{t("ui.terr.chance")}</td>
            <td className={`num ${o.chance > 0 ? "red" : "dim"}`}>{Math.round(o.chance * 100)}%</td>
          </tr>
        </tbody>
      </table>
      <TaxPicker kingdomId={tr.kingdomId} game={game} />
      <VassalCourtship game={game} kingdomId={tr.kingdomId} />
      <HostageOffer game={game} kingdomId={tr.kingdomId} />
      <GarrisonPicker key={tr.kingdomId} kingdomId={tr.kingdomId} game={game} />
    </>
  );
}

function Detail({ tr, game }: { tr: TerritoryState; game: GameState }) {
  const setScreen = useCampaignStore((s) => s.setScreen);
  const select = useCampaignStore((s) => s.select);
  const income = new Map(territoryIncome(game, campaignContent()));
  return (
    <Win
      title={placeName(tr.kingdomId)}
      sub={`${t(`territory.${territoryKind(tr)}`)} · ${t("ui.terr.since", { when: clockText(tr.since) })}`}
      className="terr-detail"
    >
      <div className="small gold">
        {t("ui.terr.income", { n: money(income.get(tr.kingdomId) ?? 0) })}
      </div>
      {tr.status === "ruined" && <div className="small dim">{t("ui.terr.ruinedNote")}</div>}
      {coalitionWaiting(game) !== undefined && game.coalition?.target === tr.kingdomId && (
        <div className="small red">{t("ui.terr.coalition")}</div>
      )}
      {tr.remnantDungeonId !== undefined && (
        <div className="small red">
          {t("ui.terr.remnant")}{" "}
          <button
            type="button"
            onClick={() => {
              select(tr.remnantDungeonId!);
              setScreen("map");
            }}
          >
            {t("ui.terr.remnantGo")}
          </button>
        </div>
      )}
      {tr.status === "vassal" && <VassalDetail tr={tr} game={game} />}
    </Win>
  );
}

export function TerritoryScreen({ game }: { game: GameState }) {
  const selected = useCampaignStore((s) => s.selected);
  const select = useCampaignStore((s) => s.select);
  const list = Object.values(game.territories).sort((a, b) =>
    a.kingdomId.localeCompare(b.kingdomId),
  );
  const tr = list.find((x) => x.kingdomId === selected) ?? list[0];
  return (
    <div className="territory">
      <Win title={t("ui.terr.title")} sub={t("ui.terr.sub", { n: list.length })}>
        {list.length === 0 && <div className="small dim">{t("ui.terr.none")}</div>}
        <div className="menu">
          {list.map((x) => (
            <button
              key={x.kingdomId}
              type="button"
              className={`menu-item${x.kingdomId === tr?.kingdomId ? " sel" : ""}`}
              aria-pressed={x.kingdomId === tr?.kingdomId}
              onClick={() => {
                select(x.kingdomId);
              }}
            >
              <span className={`swatch territory-${x.status}`} />
              {placeName(x.kingdomId)} · {t(`territory.${territoryKind(x)}`)}
              {x.status === "vassal" && (
                <span
                  className={
                    (x.unrest ?? 0) >= campaignContent().campaign.unrest.rebelThreshold
                      ? "red"
                      : "dim"
                  }
                >
                  {" "}
                  · {t("ui.map.unrest")} {x.unrest ?? 0}
                </span>
              )}
              {x.status === "vassal" && (
                <span className="tiny dim">
                  {" "}
                  ·{" "}
                  {t("ui.map.garrison", {
                    n: x.garrison.length,
                    max: campaignContent().campaign.conquest.maxGarrison,
                  })}
                </span>
              )}
            </button>
          ))}
        </div>
      </Win>
      {tr === undefined ? (
        <Win className="terr-detail">
          <div className="small dim">{t("ui.terr.select")}</div>
        </Win>
      ) : (
        <Detail key={tr.kingdomId} tr={tr} game={game} />
      )}
    </div>
  );
}
