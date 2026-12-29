import { t } from "@content/text";
import { prefersCalm } from "@render/calm";
import { useSettings } from "@ui/theme/settings";
import { useEffect, useRef, useState, type ReactNode } from "react";

/** 코드로 그린 짧은 장면. */
export interface SceneArt {
  width: number;
  height: number;
  /** 끝나는 때와 한 그림이 머무는 시간(ms). */
  end: number;
  step: number;
  /** 장면을 열 때 한 번 부른다. 돌려준 함수가 그때의 그림을 그린다. "still"은 움직임을 줄일 때의 한 장이다. */
  open: () => (ctx: CanvasRenderingContext2D, ms: number | "still") => void;
}

/**
 * 장면을 재생하고, 끝나면 그림 위에 글(children)을 보인다. 부부의 시간(T103)과 혈통 각성(T147)이 함께 쓴다.
 * 누르면 끝으로 건너뛰고, 한 번 더 누르면 닫힌다. 움직임을 줄이면 한 장과 글을 바로 보인다.
 * art는 다시 그려도 같은 값이어야 한다(모듈 상수나 useMemo).
 */
export function PixelScene({
  art,
  label,
  low = false,
  onClose,
  children,
}: {
  art: SceneArt;
  label: string;
  /** 글을 그림 위가 아니라 그림 아래에 둔다. */
  low?: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const reduceFlash = useSettings((s) => s.reduceFlash);
  const [calm] = useState(() => reduceFlash || prefersCalm());
  const [done, setDone] = useState(calm);

  useEffect(() => {
    const ctx = canvasRef.current?.getContext("2d");
    if (ctx === null || ctx === undefined) return;
    const paint = art.open();
    if (done) {
      paint(ctx, calm ? "still" : art.end);
      return;
    }
    let raf = 0;
    let start: number | undefined;
    let step = -1;
    const tick = (now: number) => {
      start ??= now;
      const ms = now - start;
      if (ms >= art.end) {
        setDone(true);
        return;
      }
      const at = Math.floor(ms / art.step);
      if (at !== step) {
        step = at;
        paint(ctx, at * art.step);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
    };
  }, [art, calm, done]);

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
    <div className="scene-veil" role="dialog" aria-modal="true" aria-label={label} onClick={next}>
      <div className={`scene-stage${calm ? " scene-calm" : ""}${low ? " scene-low" : ""}`}>
        <canvas ref={canvasRef} width={art.width} height={art.height} aria-hidden="true" />
        <div className="scene-text" aria-live="polite">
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
        {t(done ? "ui.scene.close" : "ui.scene.skip")}
      </button>
    </div>
  );
}
