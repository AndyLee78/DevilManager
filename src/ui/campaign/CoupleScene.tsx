import { t } from "@content/text";
import {
  COUPLE_H,
  COUPLE_STEP_MS,
  COUPLE_STILL,
  COUPLE_TIMES,
  COUPLE_W,
  coupleCurtains,
  coupleFigures,
  couplePose,
  coupleRoom,
  type CouplePose,
} from "@render/art/couple";
import { prefersCalm } from "@render/calm";
import { useSettings } from "@ui/theme/settings";
import { useEffect, useRef, useState, type ReactNode } from "react";

/**
 * 부부의 시간 장면(T103). 그림이 끝나면 닫힌 커튼 위에 대사와 결과(children)를 보인다.
 * 누르면 끝으로 건너뛰고, 한 번 더 누르면 닫힌다. 움직임을 줄이면 껴안은 모습 한 장과 글을 바로 보인다.
 */
export function CoupleScene({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const reduceFlash = useSettings((s) => s.reduceFlash);
  const [calm] = useState(() => reduceFlash || prefersCalm());
  const [done, setDone] = useState(calm);

  useEffect(() => {
    const ctx = canvasRef.current?.getContext("2d");
    if (ctx === null || ctx === undefined) return;
    const lit = coupleRoom(true).toCanvas();
    const dark = coupleRoom(false).toCanvas();
    const paint = (pose: CouplePose) => {
      ctx.drawImage(pose.candle ? lit : dark, 0, 0);
      ctx.drawImage(coupleFigures(pose).toCanvas(), 0, 0);
      ctx.drawImage(coupleCurtains(pose.curtain).toCanvas(), 0, 0);
    };
    if (done) {
      paint(calm ? COUPLE_STILL : couplePose(COUPLE_TIMES.end));
      return;
    }
    let raf = 0;
    let start: number | undefined;
    let step = -1;
    const tick = (now: number) => {
      start ??= now;
      const ms = now - start;
      if (ms >= COUPLE_TIMES.end) {
        setDone(true);
        return;
      }
      const at = Math.floor(ms / COUPLE_STEP_MS);
      if (at !== step) {
        step = at;
        paint(couplePose(at * COUPLE_STEP_MS));
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
    };
  }, [calm, done]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  const next = () => {
    if (done) onClose();
    else setDone(true);
  };
  return (
    <div
      className="couple-veil"
      role="dialog"
      aria-modal="true"
      aria-label={t("ui.family.coupleScene")}
      onClick={next}
    >
      <div className={calm ? "couple-stage couple-calm" : "couple-stage"}>
        <canvas ref={canvasRef} width={COUPLE_W} height={COUPLE_H} aria-hidden="true" />
        <div className="couple-text" aria-live="polite">
          {done && children}
        </div>
      </div>
      <button
        type="button"
        autoFocus
        onClick={(e) => {
          e.stopPropagation();
          next();
        }}
      >
        {t(done ? "ui.family.coupleSceneClose" : "ui.family.coupleSceneSkip")}
      </button>
    </div>
  );
}
