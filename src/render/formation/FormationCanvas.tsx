import { useEffect, useRef, useState } from "react";
import { Application, Container, Graphics, Sprite, Texture } from "pixi.js";
import type { CellId, Side, TroopId } from "@engine/battle/types";
import {
  LOGICAL_H,
  LOGICAL_W,
  allCells,
  cellAnchor,
  cellBounds,
  fitDisplayScale,
  hitTestAny,
} from "@render/layout";
import {
  CELL_FOCUS,
  CELL_HOVER,
  CELL_SELECTED,
  DUEL_MARK,
  FLAG_SIDE,
  FOG_DITHER,
  FOG_FILL,
  PAL_BASE,
  TROOP_COLORS,
} from "@render/palette";
import { cachedSpriteCanvas, squadCount, squadStep } from "@render/sprites";
import { destroyOwnedTextures, textureFromCanvas } from "@render/textureFromCanvas";
import { setBackdropTexture, type BackdropId } from "@render/art/backdrop";

export interface CanvasUnit {
  id: string;
  side: Side;
  troop: TroopId;
  cell: CellId;
  hasGeneral: boolean;
}

export interface FormationCanvasProps {
  units: CanvasUnit[];
  backdrop: BackdropId;
  hideEnemy: boolean;
  /** 이 진영의 칸 전체를 안개로 덮는다(2단계 원정 배치: 정보 등급 0~2). */
  fogSide?: Side;
  interactive: boolean;
  selectedId: string | null;
  hover: { side: Side; cell: CellId } | null;
  focus: { side: Side; cell: CellId };
  duelCells: ReadonlySet<CellId>;
  onHover: (target: { side: Side; cell: CellId } | null) => void;
  onSelectUnit: (id: string) => void;
  onPlace: (side: Side, cell: CellId) => void;
  onDragDrop: (unitId: string, side: Side, cell: CellId) => void;
}

/** Logical pixels of pointer travel before a press counts as a drag. */
const DRAG_THRESHOLD = 6;

function troopBright(troop: TroopId): string {
  return TROOP_COLORS[troop]?.[0] ?? "#4f74c8";
}

function drawFlag(g: Graphics, side: Side, troop: TroopId, hasGeneral: boolean): void {
  const dir = side === "a" ? 1 : -1;
  const n = squadCount(troop);
  const step = squadStep(troop);
  const fx0 = Math.round((-dir * ((n - 1) * step)) / 2 - dir * 10);
  const fy = -30;
  g.rect(fx0, fy, 1, 22).fill(PAL_BASE.B);
  g.rect(dir > 0 ? fx0 + 1 : fx0 - 8, fy - 1, 8, 7).fill(PAL_BASE.k);
  g.rect(dir > 0 ? fx0 + 1 : fx0 - 7, fy, 7, 5).fill(FLAG_SIDE[side]);
  g.rect(dir > 0 ? fx0 + 1 : fx0 - 7, fy + 4, 7, 1).fill(troopBright(troop));
  if (hasGeneral) {
    g.rect(dir > 0 ? fx0 + 3 : fx0 - 5, fy + 1, 3, 2).fill(DUEL_MARK);
    g.rect(dir > 0 ? fx0 + 4 : fx0 - 4, fy, 1, 4).fill(DUEL_MARK);
  }
}

function buildToken(
  unit: CanvasUnit,
  silhouette: boolean,
  textures: Map<string, Texture>,
): Container {
  const root = new Container();
  root.eventMode = "static";
  root.cursor = "pointer";

  const key = `${unit.troop}:${unit.side}:${silhouette ? "s" : "c"}`;
  let tex = textures.get(key);
  if (tex === undefined) {
    tex = textureFromCanvas(cachedSpriteCanvas(unit.troop, unit.side, silhouette));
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

  if (!silhouette) {
    const flag = new Graphics();
    drawFlag(flag, unit.side, unit.troop, unit.hasGeneral);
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
  const propsRef = useRef(props);
  const groundRef = useRef<Sprite | null>(null);
  const [display, setDisplay] = useState({ scale: 1, width: LOGICAL_W, height: LOGICAL_H });

  useEffect(() => {
    propsRef.current = props;
  });

  useEffect(() => {
    if (groundRef.current !== null) {
      setBackdropTexture(groundRef.current, texturesRef.current, props.backdrop);
    }
  }, [props.backdrop]);

  useEffect(() => {
    const slot = slotRef.current;
    if (slot === null) {
      return;
    }
    const applySize = (maxW: number, maxH: number) => {
      const scale = fitDisplayScale(maxW, maxH);
      scaleRef.current = scale;
      setDisplay({
        scale,
        width: LOGICAL_W * scale,
        height: LOGICAL_H * scale,
      });
      const app = appRef.current;
      if (app?.canvas !== undefined) {
        app.canvas.style.width = `${LOGICAL_W * scale}px`;
        app.canvas.style.height = `${LOGICAL_H * scale}px`;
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
    const { highlights, tokens, overlays } = layers;

    highlights.clear();
    for (const cell of allCells()) {
      for (const side of ["a", "b"] as const) {
        const b = cellBounds(side, cell);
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
      return cellAnchor(a.side, a.cell).y - cellAnchor(b.side, b.cell).y;
    });

    for (const unit of sorted) {
      const silhouette = p.hideEnemy && unit.side === "b";
      const token = buildToken(unit, silhouette, texturesRef.current);
      const pos = cellAnchor(unit.side, unit.cell);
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
        const b = cellBounds(p.fogSide, cell);
        overlays.rect(b.x, b.y, b.w, b.h).fill(FOG_FILL);
        for (let y = b.y; y < b.y + b.h; y += 4) {
          overlays.rect(b.x + ((y / 4) % 2) * 2, y, b.w - 2, 1).fill(FOG_DITHER);
        }
      }
    }
    for (const cell of p.duelCells) {
      for (const side of ["a", "b"] as const) {
        const { x, y } = cellAnchor(side, cell);
        overlays.circle(x, y - 28, 3).fill(DUEL_MARK);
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
        width: LOGICAL_W,
        height: LOGICAL_H,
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
      app.canvas.style.width = `${LOGICAL_W * scale}px`;
      app.canvas.style.height = `${LOGICAL_H * scale}px`;
      app.canvas.style.imageRendering = "pixelated";
      app.canvas.style.touchAction = "none";
      host.appendChild(app.canvas);

      const ground = new Sprite();
      setBackdropTexture(ground, texturesRef.current, propsRef.current.backdrop);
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
        const hit = hitTestAny(e.global.x, e.global.y);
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
        const hit = hitTestAny(e.global.x, e.global.y);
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
