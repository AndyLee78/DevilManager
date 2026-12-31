import { useState } from "react";
import { nameText, t } from "@content/text";
import {
  allianceBlock,
  allianceChance,
  allianceGift,
  allianceOpen,
  breakBlock,
  canClaim,
  canWed,
  distrustLeft,
  envoys,
  weddingBlock,
  yearsAbroad,
  type Envoy,
} from "@game/alliance";
import { activeGenerals } from "@game/generals";
import { easedThreat } from "@game/threat";
import type { GameState } from "@game/types";
import { generalAbility } from "@game/units";
import { Portrait } from "@ui/theme/Portrait";
import { Win } from "@ui/theme/Win";
import { campaignContent, useCampaignStore } from "./campaignStore";
import { RoyalName } from "./FamilyPanels";
import { money, placeName } from "./format";
import { knownRoyals, type KnownRoyal } from "./knownRoyals";

/**
 * 외교 혼인과 동맹(T148). 왕국 리포트에서 보낼 사람과 짝을 고르고, 얻는 것과 잃는 것을 본 뒤에 청한다.
 * 이미 동맹이면 동맹의 효과와 파기 단추를 보인다. 판정과 수치는 game/alliance.ts가 계산한다.
 */

const pct = (p: number) => Math.round(p * 100);

/** 보내면 우리 군대에서 비는 자리. */
function VacantSeat({ game, envoy }: { game: GameState; envoy: Envoy }) {
  const led = game.player.units.find((u) => u.generalId === envoy.general.id);
  return (
    <>
      <li className="red">{t("ui.alliance.leaves", { name: nameText(envoy.general.name) })}</li>
      {led !== undefined && (
        <li className="red">{t("ui.alliance.vacant", { unit: nameText(led.name) })}</li>
      )}
    </>
  );
}

/** 동맹의 효과. 청하기 전과 동맹 중에 같은 글을 쓴다. */
function Effects() {
  return (
    <>
      <li className="green">{t("ui.alliance.gain.peace")}</li>
      <li className="green">
        {t("ui.alliance.gain.intel", { n: campaignContent().campaign.alliance.intelFloor })}
      </li>
      <li className="green">{t("ui.alliance.gain.market")}</li>
    </>
  );
}

function ProposeConfirm({
  game,
  kingdomId,
  envoy,
  royalId,
  spouse,
  onDone,
}: {
  game: GameState;
  kingdomId: string;
  envoy: Envoy;
  royalId: string;
  /** 리포트에 보이는 짝의 이름이나 나이. */
  spouse: string;
  onDone: (refused: boolean) => void;
}) {
  const content = campaignContent();
  const propose = useCampaignStore((s) => s.proposeAlliance);
  const a = content.campaign.alliance;
  const chance = allianceChance(game, content);
  const threat = {
    from: Math.round(game.lord.threat),
    to: Math.round(easedThreat(game, a.threat, content)),
  };
  const last = activeGenerals(game.player.generals).length === 1;
  const block = weddingBlock(game, kingdomId, envoy.general.id, royalId, content);
  return (
    <div className="confirm-box small">
      <div className="gold">
        {t("ui.alliance.summary", {
          spouse,
          name: nameText(envoy.general.name),
          kingdom: placeName(kingdomId),
        })}
      </div>
      <ul className="alliance-list tiny">
        <Effects />
        <li className={threat.to < threat.from ? "green" : "dim"}>
          {t(
            threat.to < threat.from ? "ui.alliance.gain.threat" : "ui.alliance.gain.threatFloor",
            threat,
          )}
        </li>
        <VacantSeat game={game} envoy={envoy} />
        <li className="red">
          {t("ui.alliance.cost", { gift: money(allianceGift(kingdomId, content) ?? 0) })}
        </li>
      </ul>
      {chance < 1 && <div className="red">{t("ui.alliance.chance", { p: pct(chance) })}</div>}
      {last && <div className="alliance-warn">{t("ui.alliance.lastGeneral")}</div>}
      {block !== undefined && <div className="red">{t(`error.${block}`)}</div>}
      <div className="confirm-actions">
        <button
          type="button"
          autoFocus
          disabled={block !== undefined || game.decisionsLeft <= 0}
          onClick={() => {
            const reply = propose(kingdomId, envoy.general.id, royalId);
            if (reply !== undefined) onDone(reply === "refused");
          }}
        >
          {t("ui.alliance.propose")}
        </button>
        <button
          type="button"
          onClick={() => {
            onDone(false);
          }}
        >
          {t("ui.alliance.cancel")}
        </button>
      </div>
    </div>
  );
}

/** 짝의 이름. 아직 이름을 모르면 나이로 부른다. */
function royalLabel({ prince, p }: KnownRoyal): string {
  if ("name" in p) return nameText(p.name);
  return t(prince ? "ui.court.prince" : "ui.court.princess", { n: p.age });
}

/** 보낼 사람과 짝을 차례로 고른다. */
function Propose({ game, kingdomId }: { game: GameState; kingdomId: string }) {
  const content = campaignContent();
  const [sent, setSent] = useState<string | null>(null);
  const [royal, setRoyal] = useState<string | null>(null);
  const [refused, setRefused] = useState(false);
  const list = envoys(game, kingdomId, content);
  const envoy = list.find((e) => e.general.id === sent && e.block === undefined);
  const known =
    envoy === undefined
      ? []
      : knownRoyals(game, kingdomId).filter((x) => canWed(envoy.general, x.prince));
  if (list.length === 0) return <div className="small dim">{t("ui.alliance.noEnvoy")}</div>;
  return (
    <>
      {refused && <div className="small red">{t("ui.alliance.refused")}</div>}
      {game.decisionsLeft <= 0 && <div className="small red">{t("error.noDecisionsLeft")}</div>}
      <div className="tiny dim">{t("ui.alliance.pickEnvoy")}</div>
      <ul className="small court-list">
        {list.map((e) => (
          <li key={e.general.id} className="court-princess alliance-envoy">
            <Portrait id={e.general.portraitId} size="sm" />
            <span>
              {t("ui.alliance.envoy", {
                name: nameText(e.general.name),
                age: e.general.age,
                n: Math.round(generalAbility(e.general, content)),
              })}
            </span>
            <button
              type="button"
              className={`alliance-pick${e.general.id === sent ? " active" : ""}`}
              aria-pressed={e.general.id === sent}
              disabled={e.block !== undefined || game.decisionsLeft <= 0}
              onClick={() => {
                setSent(e.general.id);
                setRoyal(null);
                setRefused(false);
              }}
            >
              {t(e.general.id === sent ? "ui.alliance.picked" : "ui.alliance.pick")}
            </button>
            {e.block !== undefined && (
              <span className="tiny dim alliance-why">
                {t(`error.${e.block}`, { n: content.campaign.alliance.minLoyalty })}
              </span>
            )}
          </li>
        ))}
      </ul>
      {envoy !== undefined && (
        <>
          <div className="tiny dim">{t("ui.alliance.pickSpouse")}</div>
          {known.length === 0 ? (
            <div className="small dim">{t("ui.alliance.noSpouse")}</div>
          ) : (
            <ul className="small court-list">
              {known.map((x) => (
                <li key={x.p.royalId} className="court-princess">
                  <RoyalName {...x} />
                  <button
                    type="button"
                    className={`alliance-pick${x.p.royalId === royal ? " active" : ""}`}
                    aria-pressed={x.p.royalId === royal}
                    onClick={() => {
                      setRoyal(x.p.royalId);
                    }}
                  >
                    {t(x.p.royalId === royal ? "ui.alliance.picked" : "ui.alliance.pick")}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {royal !== null && (
            <ProposeConfirm
              key={royal}
              game={game}
              kingdomId={kingdomId}
              envoy={envoy}
              royalId={royal}
              spouse={royalLabel(known.find((x) => x.p.royalId === royal)!)}
              onDone={(no) => {
                setSent(null);
                setRoyal(null);
                setRefused(no);
              }}
            />
          )}
        </>
      )}
    </>
  );
}

/** 파기: 누르기 전에 잃는 것을 모두 보인다. */
function BreakConfirm({ game, onDone }: { game: GameState; onDone: () => void }) {
  const a = campaignContent().campaign.alliance;
  const breakUp = useCampaignStore((s) => s.breakAlliance);
  const { person, kingdomId } = game.alliance!;
  const now = Math.round(game.lord.threat);
  const claim = canClaim(game, campaignContent());
  return (
    <div className="confirm-box small">
      <div className="red">
        {t(claim ? "ui.alliance.claimTitle" : "ui.alliance.breakTitle", {
          kingdom: placeName(kingdomId),
        })}
      </div>
      <ul className="alliance-list tiny">
        {claim ? (
          <li className="gold">
            {t("ui.alliance.claim", { name: nameText(person.name) })}
            <div>{t("ui.alliance.claimNote")}</div>
          </li>
        ) : (
          <li className="red">
            {t("ui.alliance.lose.person", {
              name: nameText(person.name),
              p: pct(a.captiveChance),
              q: pct(1 - a.captiveChance),
            })}
          </li>
        )}
        <li className="red">
          {t("ui.alliance.lose.threat", {
            from: now,
            to: Math.min(100, now + a.breakThreat),
          })}
        </li>
        <li className="red">{t("ui.alliance.lose.effects")}</li>
        <li className="red">
          {t("ui.alliance.lose.trust", { y: a.breakYears, p: pct(a.breakMult) })}
        </li>
        {game.courtship?.kingdomId === kingdomId && (
          <li className="red">{t("ui.alliance.lose.courtship")}</li>
        )}
      </ul>
      {!claim && <div className="tiny dim">{t("ui.alliance.breakNote")}</div>}
      <div className="confirm-actions">
        <button
          type="button"
          className="alliance-break"
          onClick={() => {
            if (breakUp()) onDone();
          }}
        >
          {t("ui.alliance.breakConfirm")}
        </button>
        <button type="button" autoFocus onClick={onDone}>
          {t("ui.alliance.keep")}
        </button>
      </div>
    </div>
  );
}

/** 우리가 보낸 사람과 산 햇수. 리포트와 본부가 함께 쓴다. */
function livesAbroad(game: GameState): string {
  const al = game.alliance!;
  const years = yearsAbroad(al, game.clock);
  return t(years === 0 ? "ui.alliance.justWed" : "ui.alliance.lives", {
    name: nameText(al.person.name),
    spouse: nameText(al.spouse.name),
    n: years,
  });
}

function Allied({ game }: { game: GameState }) {
  const [asking, setAsking] = useState(false);
  const content = campaignContent();
  const block = breakBlock(game, content);
  const { person, kingdomId } = game.alliance!;
  return (
    <div className="small">
      <div className="court-princess">
        <Portrait id={person.portraitId} size="sm" />
        <span>{livesAbroad(game)}</span>
      </div>
      <ul className="alliance-list tiny">
        <Effects />
      </ul>
      {game.kingdoms[kingdomId]?.betrayed !== true && (
        <div className="tiny gold">
          {t(canClaim(game, content) ? "ui.alliance.throneReady" : "ui.alliance.throneWait", {
            name: nameText(person.name),
            y: content.campaign.conquest.puppet.years,
            n: yearsAbroad(game.alliance!, game.clock),
          })}
        </div>
      )}
      {asking ? (
        <BreakConfirm
          game={game}
          onDone={() => {
            setAsking(false);
          }}
        />
      ) : (
        <div className="confirm-actions">
          <button
            type="button"
            disabled={block !== undefined}
            onClick={() => {
              setAsking(true);
            }}
          >
            {t(canClaim(game, content) ? "ui.alliance.breakClaim" : "ui.alliance.break")}
          </button>
          {block !== undefined && <span className="tiny dim">{t(`error.${block}`)}</span>}
        </div>
      )}
    </div>
  );
}

/** 왕국 리포트의 외교 혼인 칸. 열리는 등급 전과 우리 영지에는 없다. */
export function AlliancePanel({ game, kingdomId }: { game: GameState; kingdomId: string }) {
  const content = campaignContent();
  const allied = game.alliance?.kingdomId === kingdomId;
  if (!allied && (!allianceOpen(game, content) || game.territories[kingdomId] !== undefined)) {
    return null;
  }
  const gift = allianceGift(kingdomId, content);
  const block = allianceBlock(game, kingdomId, content);
  const wait = distrustLeft(game, content);
  return (
    <Win
      title={t(allied ? "ui.alliance.titleAlly" : "ui.alliance.title")}
      {...(allied || gift === undefined
        ? {}
        : { sub: t("ui.alliance.terms", { gift: money(gift) }) })}
      help={t("ui.alliance.note")}
      className="court-panel"
    >
      {allied ? (
        <Allied game={game} />
      ) : block !== undefined ? (
        <div className="small dim">
          {t(`error.${block}`, {
            kingdom: game.alliance === undefined ? "" : placeName(game.alliance.kingdomId),
            n: content.campaign.alliance.threatBelow,
            now: Math.round(game.lord.threat),
          })}
        </div>
      ) : (
        <>
          {wait > 0 && (
            <div className="small red">
              {t("ui.alliance.distrust", {
                p: pct(allianceChance(game, content)),
                y: Math.ceil(wait / 4),
              })}
            </div>
          )}
          <Propose key={kingdomId} game={game} kingdomId={kingdomId} />
        </>
      )}
    </Win>
  );
}

/** 본부: 동맹과, 볼모로 잡힌 우리 사람. */
export function AllianceBox({ game }: { game: GameState }) {
  return (
    <>
      {game.alliance !== undefined && (
        <div>
          <span className="pill ok">{t("ui.pill.alliance")}</span>{" "}
          {placeName(game.alliance.kingdomId)} · {livesAbroad(game)}
        </div>
      )}
      {(game.captives ?? []).map((c) => (
        <div key={c.person.id}>
          <span className={`pill ${c.claim === true ? "gold" : "red"}`}>
            {t(c.claim === true ? "ui.pill.claimant" : "ui.pill.captive")}
          </span>{" "}
          {t(c.claim === true ? "ui.alliance.claimant" : "ui.alliance.captive", {
            name: nameText(c.person.name),
            kingdom: placeName(c.kingdomId),
          })}
        </div>
      ))}
    </>
  );
}
