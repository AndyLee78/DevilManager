import { useEffect, useRef, useState } from "react";
import { t } from "@content/text";
import { LOGICAL_H, LOGICAL_W, fitDisplayScale } from "@render/layout";
import {
  FLAG_FRAMES,
  TITLE_FLAGS,
  TITLE_FOG_Y,
  titleBackdrop,
  titleFlag,
  titleFog,
} from "@render/art/title";
import { LanguagePicker } from "@ui/theme/LanguagePicker";
import { MenuItem } from "@ui/theme/Win";

/** 깃발 한 프레임 길이(ms). */
const FLAG_STEP_MS = 220;
/** 안개가 흐르는 속도(논리 픽셀/초). */
const FOG_SPEED = 6;

/** 첫 화면의 글자는 그림과 함께 커지되, 도트가 고르게 보이도록 글꼴 크기의 정수 배로만 바뀐다. */
const LOGO_PX = 30;
const MENU_PX = 15;
const pixelSize = (native: number, wanted: number) =>
  native * Math.max(1, Math.round(wanted / native));

export interface TitleMenuEntry {
  id: string;
  label: string;
  onSelect: () => void;
}

export function TitleScreen({
  entries,
  notice,
}: {
  entries: TitleMenuEntry[];
  /** 메뉴 아래 경고 한 줄(예: 세이브 불가). */
  notice?: string;
}) {
  const slotRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [scale, setScale] = useState(1);
  const [sel, setSel] = useState(0);

  useEffect(() => {
    const slot = slotRef.current;
    if (slot === null) return;
    const ro = new ResizeObserver((list) => {
      const r = list[0]?.contentRect;
      if (r !== undefined) setScale(fitDisplayScale(r.width, r.height));
    });
    ro.observe(slot);
    return () => {
      ro.disconnect();
    };
  }, []);

  useEffect(() => {
    const cv = canvasRef.current;
    const ctx = cv?.getContext("2d");
    if (cv === null || cv === undefined || ctx === null || ctx === undefined) return;
    ctx.imageSmoothingEnabled = false;
    const back = titleBackdrop().toCanvas();
    const fog = titleFog().toCanvas();
    const flags = Array.from({ length: FLAG_FRAMES }, (_, i) => titleFlag(i).toCanvas());
    let raf = 0;
    const draw = (ts: number) => {
      raf = requestAnimationFrame(draw);
      ctx.drawImage(back, 0, 0);
      TITLE_FLAGS.forEach((f, i) => {
        const frame = Math.floor(ts / FLAG_STEP_MS + i) % FLAG_FRAMES;
        ctx.drawImage(flags[frame]!, f.x + 1, f.y);
      });
      const off = Math.floor((ts / 1000) * FOG_SPEED) % LOGICAL_W;
      ctx.drawImage(fog, -off, TITLE_FOG_Y);
      ctx.drawImage(fog, LOGICAL_W - off, TITLE_FOG_Y);
    };
    raf = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(raf);
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setSel((s) => (s + 1) % entries.length);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setSel((s) => (s + entries.length - 1) % entries.length);
      } else if (e.key === "Enter") {
        // 포커스된 버튼은 브라우저가 클릭으로 처리한다.
        if (e.target instanceof HTMLButtonElement) return;
        e.preventDefault();
        entries[sel]?.onSelect();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
    };
  }, [entries, sel]);

  return (
    <div className="title-screen">
      <div ref={slotRef} className="title-slot">
        <div
          className="title-stage"
          style={{ width: LOGICAL_W * scale, height: LOGICAL_H * scale }}
        >
          <canvas
            ref={canvasRef}
            width={LOGICAL_W}
            height={LOGICAL_H}
            style={{ width: LOGICAL_W * scale, height: LOGICAL_H * scale }}
          />
          <h1 className="title-logo" style={{ fontSize: pixelSize(LOGO_PX, 28 * scale) }}>
            {t("app.title")}
          </h1>
          <nav
            className="title-menu win win-key"
            style={{ fontSize: pixelSize(MENU_PX, 8 * scale) }}
          >
            <div className="menu">
              {entries.map((e, i) => (
                <MenuItem
                  key={e.id}
                  selected={sel === i}
                  onFocus={() => {
                    setSel(i);
                  }}
                  onClick={e.onSelect}
                >
                  {e.label}
                </MenuItem>
              ))}
            </div>
          </nav>
          <LanguagePicker className="title-lang" />
          {notice !== undefined && (
            <p className="title-notice" role="alert">
              {notice}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
