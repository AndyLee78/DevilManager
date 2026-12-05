import { useEffect, useRef, useState } from "react";
import { Application, Container, Graphics, Sprite, Texture } from "pixi.js";
import type { CellId, Side, TroopId } from "@engine/battle/types";
import {
  FIELD_BOTTOM,
  LOGICAL_H,
  LOGICAL_W,
  MID_X,
  TOP,
  cellAnchor,
  cellBounds,
  fitDisplayScale,
  hitTestAny,
  parseCell,
} from "@render/layout";
import { CELL_SELECTED, DUEL_MARK, FLAG_SIDE, PAL_BASE, TROOP_COLORS } from "@render/palette";
import { cachedSpriteCanvas, squadCount, squadStep } from "@render/sprites";
import { setBackdropTexture, type BackdropId } from "@render/art/backdrop";
import { destroyOwnedTextures, textureFromCanvas } from "@render/textureFromCanvas";
import { duelStageX, type BattleTimeline, type TimelineCue, type UnitSnapshot } from "./timeline";

export interface BattleCanvasProps {
  units: UnitSnapshot[];
  backdrop: BackdropId;
  timeline: BattleTimeline | null;
  timeMs: number;
  playing: boolean;
  onFrame: (deltaMs: number) => void;
  /** When true, taps pick a cell for intervene (substitution target). */
  pickMode?: boolean;
  selectedCell?: { side: Side; cell: CellId } | null;
  onPickCell?: (side: Side, cell: CellId) => void;
}

function troopBright(troop: string): string {
  return TROOP_COLORS[troop]?.[0] ?? "#4f74c8";
}

function buildToken(troop: TroopId, side: Side, textures: Map<string, Texture>): Container {
  const root = new Container();
  const key = `${troop}:${side}`;
  let tex = textures.get(key);
  if (tex === undefined) {
    tex = textureFromCanvas(cachedSpriteCanvas(troop, side, false));
    textures.set(key, tex);
  }
  const n = squadCount(troop);
  const step = squadStep(troop);
  const W = tex.width;
  const H = tex.height;
  const base = -((n - 1) * step) / 2;
  for (const i of [1, 0, 2]) {
    if (i >= n) continue;
    const sprite = new Sprite(tex);
    sprite.x = Math.round(base + i * step - W / 2);
    sprite.y = -(i === 1 ? 3 : 0) + (i === 2 ? 1 : 0) - H;
    root.addChild(sprite);
  }
  const flag = new Graphics();
  const dir = side === "a" ? 1 : -1;
  const fx0 = Math.round((-dir * ((n - 1) * step)) / 2 - dir * 10);
  const fy = -30;
  flag.rect(fx0, fy, 1, 22).fill(PAL_BASE.B);
  flag.rect(dir > 0 ? fx0 + 1 : fx0 - 7, fy, 7, 5).fill(FLAG_SIDE[side]);
  flag.rect(dir > 0 ? fx0 + 1 : fx0 - 7, fy + 4, 7, 1).fill(troopBright(troop));
  root.addChild(flag);
  return root;
}

interface Tok {
  root: Container;
  bars: Graphics;
  unit: UnitSnapshot;
  ox: number;
  oy: number;
  alpha: number;
  flash: number;
}

interface PaintLayers {
  ground: Sprite;
  highlights: Graphics;
  tokens: Container;
  fx: Graphics;
  hud: Container;
}

interface PaintContext {
  layers: PaintLayers | null;
  toks: Map<string, Tok>;
  textures: Map<string, Texture>;
}

function createPaintContext(): PaintContext {
  return {
    layers: null,
    toks: new Map(),
    textures: new Map(),
  };
}

function ease(t: number): number {
  return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
}

function activeCues(timeline: BattleTimeline, timeMs: number): TimelineCue[] {
  return timeline.cues.filter((c) => {
    const dur = "dur" in c ? c.dur : 200;
    return timeMs >= c.at && timeMs < c.at + dur + 50;
  });
}

export function BattleCanvas(props: BattleCanvasProps) {
  const slotRef = useRef<HTMLDivElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const appRef = useRef<Application | null>(null);
  const ctxRef = useRef<PaintContext>(createPaintContext());
  const propsRef = useRef(props);
  const scaleRef = useRef(1);
  const [display, setDisplay] = useState({ width: LOGICAL_W, height: LOGICAL_H });
  const lastTs = useRef<number | null>(null);

  useEffect(() => {
    propsRef.current = props;
  });

  useEffect(() => {
    const slot = slotRef.current;
    if (slot === null) return;
    const apply = (maxW: number, maxH: number) => {
      const scale = fitDisplayScale(maxW, maxH);
      scaleRef.current = scale;
      setDisplay({ width: LOGICAL_W * scale, height: LOGICAL_H * scale });
      const app = appRef.current;
      if (app?.canvas) {
        app.canvas.style.width = `${LOGICAL_W * scale}px`;
        app.canvas.style.height = `${LOGICAL_H * scale}px`;
      }
    };
    const ro = new ResizeObserver((entries) => {
      const e = entries[0];
      if (e) apply(e.contentRect.width, e.contentRect.height);
    });
    ro.observe(slot);
    apply(slot.clientWidth, slot.clientHeight);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const host = hostRef.current;
    if (host === null) return;
    const ctx = ctxRef.current;
    let destroyed = false;
    const app = new Application();
    let raf = 0;

    void (async () => {
      await app.init({
        width: LOGICAL_W,
        height: LOGICAL_H,
        backgroundAlpha: 0,
        antialias: false,
        resolution: 1,
        autoDensity: false,
      });
      if (destroyed) {
        app.destroy(true);
        return;
      }
      const scale = scaleRef.current;
      app.canvas.style.width = `${LOGICAL_W * scale}px`;
      app.canvas.style.height = `${LOGICAL_H * scale}px`;
      app.canvas.style.imageRendering = "pixelated";
      host.appendChild(app.canvas);

      const ground = new Sprite();
      setBackdropTexture(ground, ctx.textures, propsRef.current.backdrop);
      const highlights = new Graphics();
      const tokens = new Container();
      const fx = new Graphics();
      const hud = new Container();
      app.stage.addChild(ground, highlights, tokens, fx, hud);
      ctx.layers = { ground, highlights, tokens, fx, hud };
      appRef.current = app;
      app.stage.eventMode = "static";
      app.stage.hitArea = app.screen;
      app.stage.on("pointertap", (e) => {
        const p = propsRef.current;
        if (!p.pickMode || p.onPickCell === undefined) {
          return;
        }
        const hit = hitTestAny(e.global.x, e.global.y);
        if (hit !== null) {
          p.onPickCell(hit.side, hit.cell);
        }
      });
      rebuildTokens(ctx, propsRef.current);

      const loop = (ts: number) => {
        raf = requestAnimationFrame(loop);
        const p = propsRef.current;
        if (lastTs.current === null) lastTs.current = ts;
        const delta = Math.min(64, ts - lastTs.current);
        lastTs.current = ts;
        if (p.playing) {
          p.onFrame(delta);
        }
        paint(ctx, propsRef.current);
      };
      raf = requestAnimationFrame(loop);
    })();

    return () => {
      destroyed = true;
      cancelAnimationFrame(raf);
      ctx.layers = null;
      for (const t of ctx.toks.values()) {
        t.root.destroy({ children: true });
      }
      ctx.toks.clear();
      if (appRef.current) {
        appRef.current.destroy(true);
        appRef.current = null;
      }
      destroyOwnedTextures(ctx.textures.values());
      ctx.textures.clear();
      host.replaceChildren();
    };
  }, []);

  useEffect(() => {
    const layers = ctxRef.current.layers;
    if (layers !== null) {
      setBackdropTexture(layers.ground, ctxRef.current.textures, props.backdrop);
    }
  }, [props.backdrop]);

  // Rebuild tokens when unit set identity changes
  useEffect(() => {
    rebuildTokens(ctxRef.current, props);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- rebuild when unit ids/cells change
  }, [props.units.map((u) => `${u.id}:${u.cell}:${u.alive ? 1 : 0}`).join("|")]);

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

function rebuildTokens(ctx: PaintContext, props: BattleCanvasProps): void {
  const layers = ctx.layers;
  if (layers === null) return;
  for (const t of ctx.toks.values()) {
    t.root.destroy({ children: true });
  }
  ctx.toks.clear();
  layers.tokens.removeChildren();
  for (const u of props.units) {
    if (!u.alive && props.timeline === null) continue;
    const root = buildToken(u.troop as TroopId, u.side, ctx.textures);
    const bars = new Graphics();
    root.addChild(bars);
    const pos = cellAnchor(u.side, u.cell);
    root.x = pos.x;
    root.y = pos.y;
    layers.tokens.addChild(root);
    ctx.toks.set(u.id, { root, bars, unit: { ...u }, ox: 0, oy: 0, alpha: 1, flash: 0 });
  }
}

function paint(ctx: PaintContext, p: BattleCanvasProps) {
  const layers = ctx.layers;
  if (layers === null) return;
  const { fx, highlights } = layers;
  fx.clear();
  highlights.clear();
  if (p.selectedCell !== null && p.selectedCell !== undefined) {
    const b = cellBounds(p.selectedCell.side, p.selectedCell.cell);
    highlights.rect(b.x, b.y, b.w, b.h).fill(CELL_SELECTED);
  }

  // Reset offsets
  for (const tok of ctx.toks.values()) {
    tok.ox = 0;
    tok.oy = 0;
    tok.flash = Math.max(0, tok.flash - 1);
  }

  const hpMap = new Map<string, { hp: number; maxHp: number; morale: number }>();
  for (const u of p.units) {
    hpMap.set(u.id, { hp: u.hp, maxHp: u.maxHp, morale: u.morale });
  }

  if (p.timeline) {
    // 교체로 들어올 부대는 입장 연출이 시작되기 전까지 숨긴다.
    for (const c of p.timeline.cues) {
      if (c.kind === "sub" && c.at > p.timeMs) {
        const incoming = ctx.toks.get(c.inUnit);
        if (incoming) incoming.alpha = 0;
      }
    }
    // Apply latest hp/morale cues up to timeMs
    for (const c of p.timeline.cues) {
      if (c.at > p.timeMs) break;
      if (c.kind === "hp") {
        const cur = hpMap.get(c.unitId);
        if (cur) {
          cur.hp = c.hp;
          cur.maxHp = c.maxHp;
        }
      } else if (c.kind === "moraleBar") {
        const cur = hpMap.get(c.unitId);
        if (cur) cur.morale = c.morale;
      } else if (c.kind === "out") {
        const tok = ctx.toks.get(c.unitId);
        if (tok) {
          const u = (p.timeMs - c.at) / c.dur;
          tok.alpha = Math.max(0, 1 - u);
          tok.oy = u * 6;
        }
      }
    }

    for (const c of activeCues(p.timeline, p.timeMs)) {
      const local = p.timeMs - c.at;
      if (c.kind === "lunge") {
        const tok = ctx.toks.get(c.unitId);
        if (!tok) continue;
        const u = ease(Math.min(1, local / c.dur));
        const wave = Math.sin(u * Math.PI);
        const dir = tok.unit.side === "a" ? 1 : -1;
        tok.ox += dir * wave * 10;
        tok.oy += c.diagonalLane * wave * 4;
      } else if (c.kind === "flash") {
        const tok = ctx.toks.get(c.unitId);
        if (tok) tok.flash = 6;
      } else if (c.kind === "projectile") {
        const src = ctx.toks.get(c.src);
        const dst = ctx.toks.get(c.dst);
        if (!src || !dst) continue;
        const u = Math.min(1, local / c.dur);
        const x0 = src.root.x;
        const y0 = src.root.y - 14;
        const x1 = dst.root.x;
        const y1 = dst.root.y - 10;
        let x = x0 + (x1 - x0) * u;
        let y = y0 + (y1 - y0) * u;
        if (c.style === "arc") {
          y -= Math.sin(u * Math.PI) * 26;
        } else if (c.style === "bypass") {
          x += Math.sin(u * Math.PI) * 18 * (src.unit.side === "a" ? 1 : -1);
          y -= Math.sin(u * Math.PI) * 10;
        }
        fx.rect(Math.round(x), Math.round(y), c.crit ? 2 : 1, c.crit ? 2 : 1).fill(
          c.crit ? DUEL_MARK : "#ece3cf",
        );
      } else if (c.kind === "healFx") {
        const dst = ctx.toks.get(c.dst);
        if (!dst) continue;
        for (let s = 0; s < 6; s++) {
          const a = s * 1.05 + (local / c.dur) * 4;
          const r = 10 + (s % 3) * 3;
          fx.rect(
            Math.round(dst.root.x + Math.cos(a) * r),
            Math.round(dst.root.y - 12 - (local / c.dur) * 16),
            1,
            2,
          ).fill(s % 2 ? "#9af0c8" : "#4fa88a");
        }
      } else if (c.kind === "damageNum" || c.kind === "healNum") {
        const tok = ctx.toks.get(c.unitId);
        if (!tok) continue;
        const u = Math.min(1, local / 500);
        const label = c.kind === "healNum" ? `+${c.amount}` : String(c.amount);
        const color = c.kind === "healNum" ? "#9af0c8" : c.crit ? DUEL_MARK : "#ece3cf";
        // Approximate with rects — text via Pixi Text if available
        void label;
        void color;
        fx.rect(Math.round(tok.root.x - 4), Math.round(tok.root.y - 34 - u * 10), 8, 2).fill(
          c.kind === "healNum" ? "#9af0c8" : c.crit ? DUEL_MARK : "#ece3cf",
        );
        if (c.kind === "damageNum" && c.covered > 0) {
          fx.rect(Math.round(tok.root.x + 6), Math.round(tok.root.y - 28), 3, 4).fill("#a8a8b8");
        }
      } else if (c.kind === "duel") {
        const a = ctx.toks.get(c.a);
        const b = ctx.toks.get(c.b);
        const u = Math.min(1, local / c.dur);
        const mid = duelStageX();
        const laneY = a ? a.root.y : TOP + 100;
        if (a) {
          a.ox = mid - 20 - a.root.x + cellAnchor(a.unit.side, a.unit.cell).x * 0;
          // move toward mid
          const home = cellAnchor(a.unit.side, a.unit.cell);
          a.root.x = home.x + (mid - 18 - home.x) * Math.min(1, u * 3);
        }
        if (b) {
          const home = cellAnchor(b.unit.side, b.unit.cell);
          b.root.x = home.x + (mid + 18 - home.x) * Math.min(1, u * 3);
        }
        // exchange ticks
        const ex = Math.min(
          c.exchanges.length - 1,
          Math.floor(local / (c.dur / Math.max(1, c.exchanges.length))),
        );
        fx.rect(mid - 20, laneY - 40, 40, 4).fill("#2a1d24");
        fx.rect(mid - 20, laneY - 40, Math.round(40 * ((ex + 1) / c.exchanges.length)), 4).fill(
          DUEL_MARK,
        );
        void parseCell;
      } else if (c.kind === "sub") {
        const incoming = ctx.toks.get(c.inUnit);
        if (incoming) {
          const home = cellAnchor(incoming.unit.side, c.cell);
          const u = ease(Math.min(1, local / c.dur));
          const back = home.x + (incoming.unit.side === "a" ? -40 : 40);
          incoming.root.x = back + (home.x - back) * u;
          incoming.root.y = home.y;
          incoming.alpha = u;
        }
        if (c.outUnit) {
          const out = ctx.toks.get(c.outUnit);
          if (out) {
            const u = ease(Math.min(1, local / c.dur));
            out.ox += (out.unit.side === "a" ? -1 : 1) * u * 30;
            out.alpha = 1 - u;
          }
        }
      }
    }
  }

  const duelCue = p.timeline
    ? activeCues(p.timeline, p.timeMs).find((c) => c.kind === "duel")
    : undefined;

  const sorted = [...ctx.toks.values()].sort((a, b) => a.root.y - b.root.y);
  for (const tok of sorted) {
    const home = cellAnchor(tok.unit.side, tok.unit.cell);
    const inDuel =
      duelCue !== undefined &&
      duelCue.kind === "duel" &&
      (duelCue.a === tok.unit.id || duelCue.b === tok.unit.id);
    if (!inDuel) {
      tok.root.x = home.x + tok.ox;
      tok.root.y = home.y + tok.oy;
    }
    tok.root.alpha = tok.alpha;
    tok.root.tint = 0xffffff;

    const stats = hpMap.get(tok.unit.id) ?? {
      hp: tok.unit.hp,
      maxHp: tok.unit.maxHp,
      morale: tok.unit.morale,
    };
    const ratio = stats.maxHp > 0 ? Math.max(0, stats.hp / stats.maxHp) : 0;
    const mRatio = Math.max(0, Math.min(1, stats.morale / 100));
    tok.bars.clear();
    const bw = 34;
    const bx = -bw / 2;
    const by = 2;
    tok.bars.rect(bx - 1, by - 1, bw + 2, 7).fill(PAL_BASE.k);
    tok.bars.rect(bx, by, bw, 2).fill("#2a1d24");
    tok.bars
      .rect(bx, by, Math.round(bw * ratio), 2)
      .fill(ratio > 0.5 ? "#7ab050" : ratio > 0.25 ? DUEL_MARK : "#c2383a");
    tok.bars.rect(bx, by + 3, bw, 2).fill("#2a1d24");
    tok.bars.rect(bx, by + 3, Math.round(bw * mRatio), 2).fill("#5a8ad0");
  }

  fx.rect(0, 0, LOGICAL_W, 14).fill("#0e0b14");
  fx.rect(0, 14, LOGICAL_W, 1).fill("#d8c79a");
  fx.rect(0, FIELD_BOTTOM, LOGICAL_W, 1).fill("#d8c79a");
  void MID_X;
}
