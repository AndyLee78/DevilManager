import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { t } from "@content/text";
import { keepView } from "@game/keepView";
import type { GameState } from "@game/types";
import { KEEP_H, KEEP_W, bakeKeep } from "@render/art/keep";
import type { Raster } from "@render/art/raster";
import { MenuItem } from "@ui/theme/Win";
import { campaignContent, useCampaignStore } from "./campaignStore";
import { EndSeason } from "./HqScreen";
import { nearestPlace, type KeepDir } from "./keepNav";

/**
 * 거점(6단계 K1): 캠페인의 첫 화면. 본거지 그림 위의 장소를 눌러 기능 화면으로 들어간다.
 * 장소와 들어가는 화면은 keep.json에 있다. 화면이 둘인 장소는 그 자리에 작은 메뉴를 띄운다.
 * 그림(K2)은 지은 시설과 계절이 보이는 픽셀 성채다. 굽지 못하면 어두운 바탕 위에 장소 표지만 놓는다.
 * 키보드: 방향키로 가까운 장소, 숫자로 바로 고르기, Enter로 들어가기, Esc로 메뉴 닫기.
 */

const ARROWS: Record<string, KeepDir> = {
  ArrowLeft: "left",
  ArrowRight: "right",
  ArrowUp: "up",
  ArrowDown: "down",
};

/** 성채 그림. keepView가 같으면 다시 굽지 않는다. 굽다 실패하면 그림 없이 둔다(기술 설계서 9절). */
function KeepCanvas({ game }: { game: GameState }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const view = keepView(game, campaignContent());
  const key = JSON.stringify(view);
  const raster = useMemo((): Raster | null => {
    try {
      return bakeKeep(view);
    } catch {
      return null;
    }
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const ctx = ref.current?.getContext("2d");
    if (ctx == null || raster === null) return;
    const img = ctx.createImageData(raster.width, raster.height);
    img.data.set(raster.data);
    ctx.putImageData(img, 0, 0);
  }, [raster]);
  if (raster === null) return null;
  return (
    <canvas ref={ref} className="keep-canvas" width={KEEP_W} height={KEEP_H} aria-hidden="true" />
  );
}

export function KeepScreen({ game }: { game: GameState }) {
  const places = campaignContent().keep.places;
  const setScreen = useCampaignStore((s) => s.setScreen);
  const [open, setOpen] = useState<string | null>(null);
  const refs = useRef(new Map<string, HTMLButtonElement>());
  const menuRef = useRef<HTMLDivElement>(null);

  const focusPlace = (id: string | undefined) => {
    if (id !== undefined) refs.current.get(id)?.focus();
  };

  // 처음 들어오면 첫 장소에 초점을 둔다(키보드만으로 바로 움직이게).
  useEffect(() => {
    focusPlace(places[0]?.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 메뉴가 열리면 첫 항목에 초점.
  useEffect(() => {
    if (open !== null) menuRef.current?.querySelector("button")?.focus();
  }, [open]);

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape" && open !== null) {
      e.preventDefault();
      const id = open;
      setOpen(null);
      focusPlace(id);
      return;
    }
    if (open !== null) {
      // 메뉴 안에서는 위아래로 항목을 옮긴다.
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      e.preventDefault();
      const items = [...(menuRef.current?.querySelectorAll("button") ?? [])];
      const at = items.findIndex((b) => b === document.activeElement);
      const step = e.key === "ArrowDown" ? 1 : -1;
      items[(at + step + items.length) % items.length]?.focus();
      return;
    }
    const dir = ARROWS[e.key];
    if (dir !== undefined) {
      e.preventDefault();
      const active = document.activeElement;
      const from = places.find((p) => refs.current.get(p.id) === active)?.id ?? places[0]!.id;
      focusPlace(nearestPlace(places, from, dir) ?? from);
      return;
    }
    const n = Number(e.key);
    if (Number.isInteger(n) && n >= 1 && n <= places.length) {
      e.preventDefault();
      focusPlace(places[n - 1]!.id);
    }
  };

  return (
    <div className="keep" onKeyDown={onKey}>
      <div className="keep-stage" role="group" aria-label={t("ui.keep.title")}>
        <KeepCanvas game={game} />
        {places.map((p, i) => {
          const only = p.screens.length === 1 ? p.screens[0] : undefined;
          const names = p.screens.map((s) => t(`ui.camp.nav.${s}`)).join(" · ");
          return (
            <div
              key={p.id}
              className="keep-place"
              style={{ left: `${p.x}%`, top: `${p.y}%` }}
              data-place={p.id}
            >
              <button
                type="button"
                className={open === p.id ? "keep-sign active" : "keep-sign"}
                ref={(el) => {
                  if (el === null) refs.current.delete(p.id);
                  else refs.current.set(p.id, el);
                }}
                aria-haspopup={only === undefined ? "menu" : undefined}
                aria-expanded={only === undefined ? open === p.id : undefined}
                title={names}
                aria-label={`${t(`keep.${p.id}`)} (${names})`}
                onClick={() => {
                  if (only !== undefined) setScreen(only);
                  else setOpen(open === p.id ? null : p.id);
                }}
              >
                <span className="keep-num">{i + 1}</span>
                <span className="keep-name">{t(`keep.${p.id}`)}</span>
                <span className="keep-sub tiny">{names}</span>
              </button>
              {open === p.id && (
                <div className="keep-menu menu" role="menu" ref={menuRef}>
                  {p.screens.map((s) => (
                    <MenuItem
                      key={s}
                      onClick={() => {
                        setScreen(s);
                      }}
                    >
                      {t(`ui.camp.nav.${s}`)}
                    </MenuItem>
                  ))}
                  <MenuItem
                    onClick={() => {
                      setOpen(null);
                      focusPlace(p.id);
                    }}
                  >
                    <span className="dim">{t("ui.keep.close")}</span>
                  </MenuItem>
                </div>
              )}
            </div>
          );
        })}
      </div>
      <div className="keep-foot">
        <div className="tiny dim">{t("ui.keep.hint", { n: places.length })}</div>
        <EndSeason game={game} />
      </div>
    </div>
  );
}
