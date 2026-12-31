import { useEffect, useRef, useState } from "react";
import { Application, Container, Graphics, Sprite, Texture } from "pixi.js";
import type { CellId, Side, TroopId } from "@engine/battle/types";
import {
  WIDE,
  allCells,
  cellAnchor,
  cellBounds,
  fitDisplayScale,
  hitTestAny,
  pickLayout,
  type BoardLayout,
} from "@render/layout";
import {
  PAL_BASE,
  CELL_BOSS,
  DUEL_MARK,
  CELL_FOCUS,
  CELL_HOVER,
  CELL_SELECTED,
  FOG_DITHER,
  FOG_FILL,
} from "@render/palette";
import { glyphDots, type DuelGlyph } from "./duelGlyph";
import { digitsWidth, drawDigits } from "@render/art/digits";
import { heroBase, heroCanvas, heroKey, type HeroLook } from "@render/art/hero";
import { drawCrown } from "@render/art/crown";
import { drawFlag, flagRects, type Coat } from "@render/art/flag";
import { cachedSpriteCanvas, squadCount, squadStep } from "@render/sprites";
import { destroyOwnedTextures, textureFromCanvas } from "@render/textureFromCanvas";
import { setBackdropTexture, type BackdropId } from "@render/art/backdrop";

export interface CanvasUnit {
  id: string;
  side: Side;
  troop: TroopId;
  cell: CellId;
  /** 장군 부대인가. 보는 사람이 아는 것만 넘긴다(모르면 false). */
  hasGeneral: boolean;
  /** 그 부대만의 소속색(연합군, T115). 없으면 진영의 색이다. */
  coat?: Coat;
  /** 용사(T118). 실루엣이 아니라 한 사람의 그림으로 선다. */
  hero?: HeroLook;
}

export interface FormationCanvasProps {
  units: CanvasUnit[];
  backdrop: BackdropId;
  /** 적(b)의 소속색. 없으면 기본 파랑이다. */
  enemyCoat?: Coat;
  hideEnemy: boolean;
  /** 이 진영의 칸 전체를 안개로 덮는다(2단계 원정 배치: 정보 등급 0~2). */
  fogSide?: Side;
  /** 적 우두머리가 선 칸. 보는 사람이 알 때만 넘긴다(T102). */
  bossCell?: CellId;
  interactive: boolean;
  selectedId: string | null;
  hover: { side: Side; cell: CellId } | null;
  focus: { side: Side; cell: CellId };
  /** 겹침 칸과 그 표시. */
  duelCells: ReadonlyMap<CellId, DuelGlyph>;
  /** 용사가 결투에서 주는 피해의 배율(T118). 용사와 겹친 칸에 적는다. */
  heroDuel?: number;
  onHover: (target: { side: Side; cell: CellId } | null) => void;
  onSelectUnit: (id: string) => void;
  onPlace: (side: Side, cell: CellId) => void;
  onDragDrop: (unitId: string, side: Side, cell: CellId) => void;
}

/** Logical pixels of pointer travel before a press counts as a drag. */
const DRAG_THRESHOLD = 6;

function buildToken(
  unit: CanvasUnit,
  silhouette: boolean,
  textures: Map<string, Texture>,
  coat: Coat | undefined,
): Container {
  const root = new Container();
  root.eventMode = "static";
  root.cursor = "pointer";

  if (unit.hero !== undefined) {
    const ring = new Graphics();
    for (const r of heroBase(unit.hero)) {
      ring.rect(r.x, r.y, r.w, 1).fill({ color: r.color, alpha: r.alpha });
    }
    const heroId = `hero:${heroKey(unit.hero)}:${unit.side}`;
    let art = textures.get(heroId);
    if (art === undefined) {
      art = textureFromCanvas(heroCanvas(unit.hero, unit.side, "idle", 0));
      textures.set(heroId, art);
    }
    const sprite = new Sprite(art);
    sprite.position.set(-art.width / 2, -art.height);
    root.addChild(ring, sprite);
    return root;
  }

  const key = `${unit.troop}:${unit.side}:${silhouette ? "s" : (coat?.join() ?? "c")}`;
  let tex = textures.get(key);
  if (tex === undefined) {
    tex = textureFromCanvas(cachedSpriteCanvas(unit.troop, unit.side, silhouette, coat));
    textures.set(key, tex);
  }

  const n = squadCount(unit.troop);
  const step = squadStep(unit.troop);
  const W = tex.width;
  const H = tex.height;
  const base = -((n - 1) * step) / 2;
  for (const i of [1, 0, 2]) {
    if (i >= n) {
      continue;
    }
    const sprite = new Sprite(tex);
    sprite.x = Math.round(base + i * step - W / 2);
    sprite.y = -(i === 1 ? 3 : 0) + (i === 2 ? 1 : 0) - H;
    root.addChild(sprite);
  }

  // 실루엣은 깃발이 없다. 다만 장군 부대임을 아는 적(정보 등급 3 이상)과 나라를 아는 연합군은 깃발을 보인다.
  if (!silhouette || unit.hasGeneral || unit.coat !== undefined) {
    const flag = new Graphics();
    const rects = flagRects(unit.side, unit.troop, {
      general: unit.hasGeneral,
      ...(coat === undefined ? {} : { coat }),
    });
    drawFlag(flag, rects);
    root.addChild(flag);
  }

  return root;
}

interface Layers {
  highlights: Graphics;
  tokens: Container;
  overlays: Graphics;
}

interface DragState {
  id: string;
  startX: number;
  startY: number;
  moved: boolean;
}

export function FormationCanvas(props: FormationCanvasProps) {
  const slotRef = useRef<HTMLDivElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const appRef = useRef<Application | null>(null);
  const layersRef = useRef<Layers | null>(null);
  const texturesRef = useRef(new Map<string, Texture>());
  const dragRef = useRef<DragState | null>(null);
  const scaleRef = useRef(1);
  const layoutRef = useRef<BoardLayout>(WIDE);
  const propsRef = useRef(props);
  const groundRef = useRef<Sprite | null>(null);
  const [display, setDisplay] = useState({ layout: WIDE, width: WIDE.w, height: WIDE.h });

  useEffect(() => {
    propsRef.current = props;
  });

  useEffect(() => {
    if (groundRef.current !== null) {
      setBackdropTexture(groundRef.current, texturesRef.current, props.backdrop, display.layout.id);
    }
  }, [props.backdrop, display.layout]);

  useEffect(() => {
    const slot = slotRef.current;
    if (slot === null) {
      return;
    }
    const applySize = (maxW: number, maxH: number) => {
      const layout = pickLayout(maxW);
      const scale = fitDisplayScale(maxW, maxH, layout);
      const changed = layoutRef.current !== layout;
      scaleRef.current = scale;
      layoutRef.current = layout;
      setDisplay({ layout, width: layout.w * scale, height: layout.h * scale });
      const app = appRef.current;
      if (app?.canvas !== undefined) {
        // 끌던 중에 전장이 바뀌면 칸의 자리도 바뀐다. 끌기를 놓는다.
        if (changed) {
          dragRef.current = null;
          app.renderer.resize(layout.w, layout.h);
        }
        app.canvas.style.width = `${layout.w * scale}px`;
        app.canvas.style.height = `${layout.h * scale}px`;
      }
    };
    const ro = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (entry === undefined) {
        return;
      }
      const { width, height } = entry.contentRect;
      applySize(width, height);
    });
    ro.observe(slot);
    applySize(slot.clientWidth, slot.clientHeight);
    return () => {
      ro.disconnect();
    };
  }, []);

  const paint = () => {
    const layers = layersRef.current;
    if (layers === null) {
      return;
    }
    const p = propsRef.current;
    const layout = layoutRef.current;
    const { highlights, tokens, overlays } = layers;

    highlights.clear();
    for (const cell of allCells()) {
      for (const side of ["a", "b"] as const) {
        const b = cellBounds(side, cell, layout);
        const isFocus = p.focus.side === side && p.focus.cell === cell;
        const isHover = p.hover?.side === side && p.hover.cell === cell;
        const occupant = p.units.find((u) => u.side === side && u.cell === cell);
        const isSelected = occupant !== undefined && occupant.id === p.selectedId;
        if (isSelected) {
          highlights.rect(b.x, b.y, b.w, b.h).fill(CELL_SELECTED);
        } else if (isFocus) {
          highlights.rect(b.x, b.y, b.w, b.h).fill(CELL_FOCUS);
        } else if (isHover) {
          highlights.rect(b.x, b.y, b.w, b.h).fill(CELL_HOVER);
        }
      }
    }

    const removed = tokens.removeChildren();
    for (const child of removed) {
      child.destroy({ children: true });
    }

    const sorted = [...p.units].sort((a, b) => {
      return cellAnchor(a.side, a.cell, layout).y - cellAnchor(b.side, b.cell, layout).y;
    });

    for (const unit of sorted) {
      const silhouette = p.hideEnemy && unit.side === "b";
      const token = buildToken(
        unit,
        silhouette,
        texturesRef.current,
        unit.coat ?? (unit.side === "b" ? p.enemyCoat : undefined),
      );
      const pos = cellAnchor(unit.side, unit.cell, layout);
      token.x = pos.x;
      token.y = pos.y;
      if (p.interactive) {
        token.on("pointerdown", (e) => {
          e.stopPropagation();
          dragRef.current = {
            id: unit.id,
            startX: e.global.x,
            startY: e.global.y,
            moved: false,
          };
          propsRef.current.onSelectUnit(unit.id);
        });
      }
      tokens.addChild(token);
    }

    overlays.clear();
    if (p.fogSide !== undefined) {
      for (const cell of allCells()) {
        const b = cellBounds(p.fogSide, cell, layout);
        overlays.rect(b.x, b.y, b.w, b.h).fill(FOG_FILL);
        for (let y = b.y; y < b.y + b.h; y += 4) {
          overlays.rect(b.x + ((y / 4) % 2) * 2, y, b.w - 2, 1).fill(FOG_DITHER);
        }
      }
    }
    if (p.bossCell !== undefined) {
      const b = cellBounds("b", p.bossCell, layout);
      overlays.rect(b.x, b.y, b.w, b.h).fill(CELL_BOSS);
      for (const [x, y, w, h] of [
        [b.x, b.y, b.w, 1],
        [b.x, b.y + b.h - 1, b.w, 1],
        [b.x, b.y, 1, b.h],
        [b.x + b.w - 1, b.y, 1, b.h],
      ] as const) {
        overlays.rect(x, y, w, h).fill(DUEL_MARK);
      }
      // 전투 화면처럼 부대의 뒤쪽 옆에 둔다. 가운데 위는 결투 표시 자리다.
      drawCrown(overlays, b.x + b.w - 11, b.y + b.h / 2 + 7, 2);
    }
    for (const [cell, glyph] of p.duelCells) {
      const dots = glyphDots(glyph);
      for (const side of ["a", "b"] as const) {
        const { x, y } = cellAnchor(side, cell, layout);
        // 부대 그림에 묻히지 않게 검은 테를 먼저 깐다.
        for (const d of dots) overlays.rect(x + d.x - 1, y - 28 + d.y - 1, 3, 3).fill(PAL_BASE.k);
        for (const d of dots) overlays.rect(x + d.x, y - 28 + d.y, 1, 1).fill(d.color);
      }
      const hero = p.units.some((u) => u.side === "b" && u.cell === cell && u.hero !== undefined);
      if (hero && p.heroDuel !== undefined) {
        const label = `x${p.heroDuel}`;
        const { x, y } = cellAnchor("b", cell, layout);
        drawDigits(
          overlays,
          x + layout.halfW - 2 - digitsWidth(label),
          y - 16,
          label,
          DUEL_MARK,
          PAL_BASE.k,
        );
      }
    }
  };

  useEffect(() => {
    const host = hostRef.current;
    if (host === null) {
      return;
    }

    let destroyed = false;
    const app = new Application();

    void (async () => {
      await app.init({
        width: layoutRef.current.w,
        height: layoutRef.current.h,
        backgroundAlpha: 0,
        antialias: false,
        resolution: 1,
        autoDensity: false,
      });
      // StrictMode: cleanup may run before init finishes. Only destroy after init.
      if (destroyed) {
        app.destroy(true);
        return;
      }

      const scale = scaleRef.current;
      const layout = layoutRef.current;
      // 준비하는 사이에 자리의 모양이 바뀌었을 수 있다.
      app.renderer.resize(layout.w, layout.h);
      app.canvas.style.width = `${layout.w * scale}px`;
      app.canvas.style.height = `${layout.h * scale}px`;
      app.canvas.style.imageRendering = "pixelated";
      app.canvas.style.touchAction = "none";
      host.appendChild(app.canvas);

      const ground = new Sprite();
      setBackdropTexture(ground, texturesRef.current, propsRef.current.backdrop, layout.id);
      groundRef.current = ground;
      const highlights = new Graphics();
      const tokens = new Container();
      const overlays = new Graphics();
      app.stage.addChild(ground, highlights, tokens, overlays);
      app.stage.eventMode = "static";
      app.stage.hitArea = app.screen;

      layersRef.current = { highlights, tokens, overlays };
      appRef.current = app;

      app.stage.on("pointermove", (e) => {
        const p = propsRef.current;
        if (!p.interactive) {
          return;
        }
        const hit = hitTestAny(e.global.x, e.global.y, layoutRef.current);
        p.onHover(hit);
        const drag = dragRef.current;
        if (drag !== null && !drag.moved) {
          const dx = e.global.x - drag.startX;
          const dy = e.global.y - drag.startY;
          if (dx * dx + dy * dy >= DRAG_THRESHOLD * DRAG_THRESHOLD) {
            drag.moved = true;
          }
        }
      });

      app.stage.on("pointerup", (e) => {
        const p = propsRef.current;
        if (!p.interactive) {
          return;
        }
        const hit = hitTestAny(e.global.x, e.global.y, layoutRef.current);
        const drag = dragRef.current;
        dragRef.current = null;
        if (drag !== null && drag.moved && hit !== null) {
          p.onDragDrop(drag.id, hit.side, hit.cell);
          return;
        }
        // Tap without drag: keep selection; next tap chooses the destination.
        if (drag !== null && !drag.moved) {
          return;
        }
        if (hit !== null) {
          p.onPlace(hit.side, hit.cell);
        }
      });

      app.stage.on("pointerupoutside", () => {
        dragRef.current = null;
      });

      paint();
    })();

    const textures = texturesRef.current;
    return () => {
      destroyed = true;
      layersRef.current = null;
      groundRef.current = null;
      // Do not destroy before init completes — unfinished Application lacks resize hooks.
      if (appRef.current !== null) {
        appRef.current.destroy(true);
        appRef.current = null;
      }
      destroyOwnedTextures(textures.values());
      textures.clear();
      host.replaceChildren();
    };
  }, []);

  useEffect(() => {
    paint();
  });

  return (
    <div ref={slotRef} className="formation-canvas-slot">
      <div
        ref={hostRef}
        className="formation-canvas"
        style={{ width: display.width, height: display.height }}
      />
    </div>
  );
}
