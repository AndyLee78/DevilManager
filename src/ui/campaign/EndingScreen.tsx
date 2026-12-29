import { useEffect, useRef, useState, type ReactNode } from "react";
import { nameText, t } from "@content/text";
import { chronicleName } from "@game/chronicle";
import { endingSummary, type EndingSummary } from "@game/ending";
import type { GameState } from "@game/types";
import {
  ENDING_H,
  ENDING_MS,
  ENDING_STEP_MS,
  ENDING_W,
  endingFrame,
  type EndingArt,
} from "@render/art/ending";
import { prefersCalm } from "@render/calm";
import { useSettings } from "@ui/theme/settings";
import { campaignContent, useCampaignStore } from "./campaignStore";
import { placeName } from "./format";

/**
 * 엔딩 화면(T109, 기획서 21장). 그림이 끝나면 엔딩의 이름과 이 판의 기록, 단추 둘을 보인다.
 * 그림을 누르거나 Esc, 「건너뛰기」로 바로 끝을 본다. 움직임을 줄이면 처음부터 끝 장면이다.
 */

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt className="dim">{label}</dt>
      <dd>{children}</dd>
    </>
  );
}

/** 단추에 초점을 주되 화면을 밀지 않는다. 작은 화면에서 제목이 위로 숨지 않게 한다. */
function focusStill(el: HTMLButtonElement | null): void {
  el?.focus({ preventScroll: true });
}

/** 이 판의 기록. 없는 항목은 줄째로 뺀다. */
export function EndingRecord({ game, sum }: { game: GameState; sum: EndingSummary }) {
  const name = (no: number) => nameText(chronicleName(game.chronicle, no));
  const list = (nos: readonly number[]) => nos.map(name).join(" · ");
  return (
    <dl className="ending-record small">
      <Row label={t("ui.ending.years")}>{t("ui.ending.yearsValue", { n: sum.years })}</Row>
      <Row label={t("ui.ending.realms")}>
        {t("ui.ending.realmsValue", { ruined: sum.ruined, vassal: sum.vassal })}
      </Row>
      {sum.ally !== undefined && <Row label={t("ui.pill.alliance")}>{placeName(sum.ally)}</Row>}
      <Row label={t("ui.ending.last")}>{placeName(sum.kingdomId)}</Row>
      {sum.oldestUnit !== undefined && (
        <Row label={t("ui.ending.oldest")}>
          {t("ui.ending.oldestValue", {
            unit: name(sum.oldestUnit.no),
            n: sum.oldestUnit.battles,
          })}
        </Row>
      )}
      {sum.commanders.length > 0 && (
        <Row label={t("ui.ending.commanders")}>{list(sum.commanders)}</Row>
      )}
      {sum.children.length > 0 && <Row label={t("ui.ending.children")}>{list(sum.children)}</Row>}
    </dl>
  );
}

export function EndingScreen({ game, onTitle }: { game: GameState; onTitle: () => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const reduceFlash = useSettings((s) => s.reduceFlash);
  const back = useCampaignStore((s) => s.endingBack);
  const setScreen = useCampaignStore((s) => s.setScreen);
  const [done, setDone] = useState(() => reduceFlash || prefersCalm());
  const [sum] = useState(() => endingSummary(game));

  useEffect(() => {
    const ctx = canvasRef.current?.getContext("2d");
    if (ctx === null || ctx === undefined || sum === undefined) return;
    const { kingdoms } = campaignContent();
    const art: EndingArt = {
      kind: sum.kind,
      ruined: sum.ruined,
      coats: kingdoms.filter((k) => sum.vassals.includes(k.id)).map((k) => k.colors),
    };
    if (done) {
      endingFrame(art, 1).copyTo(ctx);
      return;
    }
    let raf = 0;
    let start: number | undefined;
    let step = -1;
    const tick = (now: number) => {
      start ??= now;
      const ms = now - start;
      if (ms >= ENDING_MS) {
        setDone(true);
        return;
      }
      const at = Math.floor(ms / ENDING_STEP_MS);
      if (at !== step) {
        step = at;
        endingFrame(art, (at * ENDING_STEP_MS) / ENDING_MS).copyTo(ctx);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
    };
  }, [done, sum]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setDone(true);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
    };
  }, []);

  if (sum === undefined) return null;
  return (
    <div className="ending">
      <div className="ending-inner">
        <div
          className="ending-stage"
          onClick={() => {
            setDone(true);
          }}
        >
          <canvas ref={canvasRef} width={ENDING_W} height={ENDING_H} aria-hidden="true" />
        </div>
        <div className="ending-side" aria-live="polite">
          {done ? (
            <div className="ending-text">
              <h2 className="gold">{t(`ending.${sum.kind}`)}</h2>
              <p>{t(`ending.${sum.kind}.line`)}</p>
              <EndingRecord game={game} sum={sum} />
              <div className="confirm-actions">
                <button
                  type="button"
                  className="active"
                  ref={focusStill}
                  onClick={() => {
                    setScreen(back);
                  }}
                >
                  {t(back === "keep" ? "ui.ending.continue" : "ui.ending.back")}
                </button>
                <button type="button" onClick={onTitle}>
                  {t("ui.ending.toTitle")}
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              ref={focusStill}
              onClick={() => {
                setDone(true);
              }}
            >
              {t("ui.ending.skip")}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
