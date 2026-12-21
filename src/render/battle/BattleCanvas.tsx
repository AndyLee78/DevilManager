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
import { CELL_SELECTED, DUEL_MARK, FX, PAL_BASE } from "@render/palette";
import { squadCount, squadStep } from "@render/sprites";
import { FRAME_COUNTS, FRAME_SIZE, frameCanvas, type Anim } from "@render/art/frames";
import { drawFlag, flagRects, type Coat } from "@render/art/flag";
import { drawDigits, digitsWidth } from "@render/art/digits";
import { portraitFor } from "@render/art/portrait";
import { BUST_H, BUST_W } from "@render/art/bust";
import { DUEL_BAR } from "@engine/battle/duel";
import { setBackdropTexture, type BackdropId } from "@render/art/backdrop";
import { destroyOwnedTextures, textureFromCanvas } from "@render/textureFromCanvas";
import { projectileAt, showsMoraleBar, trailSteps } from "./effects";
import { duelStageX, type BattleTimeline, type TimelineCue, type UnitSnapshot } from "./timeline";

export interface BattleCanvasProps {
  units: UnitSnapshot[];
  backdrop: BackdropId;
  /** 화면 오른쪽(적)의 소속색. 없으면 기본 파랑이다. */
  enemyCoat?: Coat;
  /** 장군 부대 이탈·레인 붕괴 때 화면을 짧게 흔든다(설정에서 끌 수 있다). */
  screenShake: boolean;
  timeline: BattleTimeline | null;
  timeMs: number;
  playing: boolean;
  onFrame: (deltaMs: number) => void;
  /** When true, taps pick a cell for intervene (substitution target). */
  pickMode?: boolean;
  selectedCell?: { side: Side; cell: CellId } | null;
  onPickCell?: (side: Side, cell: CellId) => void;
}

function frameTexture(
  textures: Map<string, Texture>,
  troop: TroopId,
  side: Side,
  anim: Anim,
  index: number,
  coat: Coat | undefined,
): Texture {
  const key = `frame:${troop}:${side}:${anim}:${index}:${coat?.join() ?? ""}`;
  let tex = textures.get(key);
  if (tex === undefined) {
    tex = textureFromCanvas(frameCanvas(troop, side, anim, index, coat));
    textures.set(key, tex);
  }
  return tex;
}

function buildToken(
  troop: TroopId,
  side: Side,
  textures: Map<string, Texture>,
  general: boolean,
  coat: Coat | undefined,
): { root: Container; soldiers: Sprite[] } {
  const root = new Container();
  const n = squadCount(troop);
  const step = squadStep(troop);
  const base = -((n - 1) * step) / 2;
  const soldiers: Sprite[] = [];
  for (const i of [1, 0, 2]) {
    if (i >= n) continue;
    const sprite = new Sprite(frameTexture(textures, troop, side, "idle", 0, coat));
    sprite.x = Math.round(base + i * step - FRAME_SIZE / 2);
    sprite.y = -(i === 1 ? 3 : 0) + (i === 2 ? 1 : 0) - FRAME_SIZE;
    root.addChild(sprite);
    soldiers[i] = sprite;
  }
  const flag = new Graphics();
  drawFlag(flag, flagRects(side, troop, { general, ...(coat === undefined ? {} : { coat }) }));
  root.addChild(flag);
  return { root, soldiers: soldiers.filter((s) => s !== undefined) };
}

interface Tok {
  root: Container;
  soldiers: Sprite[];
  troop: TroopId;
  coat: Coat | undefined;
  /** 이번 프레임에 정해진 동작. 없으면 대기. */
  anim: { kind: Anim; index: number } | null;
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
  /** 흉상 위에 그리는 막대와 테두리. */
  hudFx: Graphics;
}

interface PaintContext {
  layers: PaintLayers | null;
  toks: Map<string, Tok>;
  textures: Map<string, Texture>;
  busts: Map<string, Sprite>;
}

function createPaintContext(): PaintContext {
  return {
    layers: null,
    toks: new Map(),
    textures: new Map(),
    busts: new Map(),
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
      const hudFx = new Graphics();
      app.stage.addChild(ground, highlights, tokens, fx, hud, hudFx);
      ctx.layers = { ground, highlights, tokens, fx, hud, hudFx };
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
        paint(ctx, propsRef.current, ts);
      };
      raf = requestAnimationFrame(loop);
    })();

    return () => {
      destroyed = true;
      cancelAnimationFrame(raf);
      ctx.layers = null;
      ctx.busts.clear();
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
  }, [props.units.map((u) => `${u.id}:${u.cell}:${u.alive ? 1 : 0}`).join("|"), props.enemyCoat]);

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
    const troop = u.troop as TroopId;
    const coat = u.side === "b" ? props.enemyCoat : undefined;
    const { root, soldiers } = buildToken(
      troop,
      u.side,
      ctx.textures,
      u.generalId !== undefined,
      coat,
    );
    const bars = new Graphics();
    root.addChild(bars);
    const pos = cellAnchor(u.side, u.cell);
    root.x = pos.x;
    root.y = pos.y;
    layers.tokens.addChild(root);
    ctx.toks.set(u.id, {
      root,
      soldiers,
      troop,
      coat,
      anim: null,
      bars,
      unit: { ...u },
      ox: 0,
      oy: 0,
      // 앞 라운드에 쓰러진 부대는 보이지 않는다.
      alpha: u.alive ? 1 : 0,
      flash: 0,
    });
  }
}

/** 진행률(0..1)을 동작 프레임 번호로 바꾼다. */
function frameAt(anim: Anim, u: number): number {
  return Math.min(FRAME_COUNTS[anim] - 1, Math.floor(Math.max(0, u) * FRAME_COUNTS[anim]));
}

/** 걷기 프레임 간격(ms). */
const WALK_STEP_MS = 120;
/** 대기 숨쉬기 한 프레임 길이(ms). 병사마다 엇갈린다. */
const IDLE_STEP_MS = 520;

function paint(ctx: PaintContext, p: BattleCanvasProps, now: number) {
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
    tok.anim = null;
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
          const u = Math.min(1, (p.timeMs - c.at) / c.dur);
          // 쓰러짐 두 프레임을 보여 준 뒤 흐려진다.
          tok.anim = { kind: "fall", index: frameAt("fall", u * 1.6) };
          tok.alpha = u < 0.6 ? 1 : Math.max(0, 1 - (u - 0.6) / 0.4);
        }
      }
    }

    for (const c of activeCues(p.timeline, p.timeMs)) {
      const local = p.timeMs - c.at;
      if (c.kind === "lunge") {
        const tok = ctx.toks.get(c.unitId);
        if (!tok) continue;
        const lin = Math.min(1, local / c.dur);
        const u = ease(lin);
        const wave = Math.sin(u * Math.PI);
        const dir = tok.unit.side === "a" ? 1 : -1;
        // 공격 프레임이 동작을 맡고, 위치는 한 걸음만 내딛는다.
        tok.ox += dir * wave * 4;
        tok.oy += c.diagonalLane * wave * 3;
        tok.anim = { kind: "attack", index: frameAt("attack", lin) };
      } else if (c.kind === "flash") {
        const tok = ctx.toks.get(c.unitId);
        if (tok) tok.flash = 6;
      } else if (c.kind === "projectile") {
        const src = ctx.toks.get(c.src);
        const dst = ctx.toks.get(c.dst);
        if (!src || !dst) continue;
        const u = Math.min(1, local / c.dur);
        const from = { x: src.root.x, y: src.root.y - 14 };
        const to = { x: dst.root.x, y: dst.root.y - 10 };
        const facing = src.unit.side === "a" ? 1 : -1;
        for (const step of trailSteps(u)) {
          const at = projectileAt(from, to, c.style, facing, step.u);
          const size = step.head || c.crit ? 2 : 1;
          fx.rect(Math.round(at.x), Math.round(at.y), size, size).fill({
            color: c.crit ? DUEL_MARK : FX.shot,
            alpha: step.alpha,
          });
        }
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
          ).fill(s % 2 ? FX.heal : FX.healDark);
        }
      } else if (c.kind === "damageNum" || c.kind === "healNum") {
        const tok = ctx.toks.get(c.unitId);
        if (!tok) continue;
        const u = Math.min(1, local / 500);
        const label = c.kind === "healNum" ? `+${c.amount}` : String(c.amount);
        const color = c.kind === "healNum" ? FX.heal : c.crit ? DUEL_MARK : FX.shot;
        drawDigits(
          fx,
          Math.round(tok.root.x - digitsWidth(label) / 2),
          Math.round(tok.root.y - 36 - u * 10),
          label,
          color,
          PAL_BASE.k,
        );
        if (c.kind === "damageNum" && c.covered > 0) {
          fx.rect(Math.round(tok.root.x + 8), Math.round(tok.root.y - 34 - u * 10), 3, 4).fill(
            FX.cover,
          );
        }
      } else if (c.kind === "duel") {
        const a = ctx.toks.get(c.a);
        const b = ctx.toks.get(c.b);
        const u = Math.min(1, local / c.dur);
        const mid = duelStageX();
        const laneY = a ? a.root.y : TOP + 100;
        // 가운데로 걸어 나간 뒤 합을 주고받는다.
        const approach = Math.min(1, u * 3);
        const duelAnim = (): { kind: Anim; index: number } => {
          if (approach < 1) return { kind: "walk", index: Math.floor(local / WALK_STEP_MS) % 2 };
          const per = c.dur / Math.max(1, c.exchanges.length);
          return { kind: "attack", index: frameAt("attack", (local % per) / per) };
        };
        if (a) {
          const home = cellAnchor(a.unit.side, a.unit.cell);
          a.root.x = home.x + (mid - 18 - home.x) * approach;
          a.anim = duelAnim();
        }
        if (b) {
          const home = cellAnchor(b.unit.side, b.unit.cell);
          b.root.x = home.x + (mid + 18 - home.x) * approach;
          b.anim = duelAnim();
        }
        // exchange ticks
        const ex = Math.min(
          c.exchanges.length - 1,
          Math.floor(local / (c.dur / Math.max(1, c.exchanges.length))),
        );
        fx.rect(mid - 20, laneY - 40, 40, 4).fill(FX.duelBack);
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
          if (u < 1) incoming.anim = { kind: "walk", index: Math.floor(local / WALK_STEP_MS) % 2 };
        }
        if (c.outUnit) {
          const out = ctx.toks.get(c.outUnit);
          if (out) {
            const u = ease(Math.min(1, local / c.dur));
            out.ox += (out.unit.side === "a" ? -1 : 1) * u * 30;
            out.alpha = 1 - u;
            out.anim = { kind: "walk", index: Math.floor(local / WALK_STEP_MS) % 2 };
          }
        }
      }
    }
  }

  const duelCue = p.timeline
    ? activeCues(p.timeline, p.timeMs).find((c) => c.kind === "duel")
    : undefined;
  paintDuelHud(ctx, layers, duelCue, p.timeMs);
  applyShake(layers, p);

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
    const anim = tok.anim ?? (tok.flash > 0 ? { kind: "hit" as const, index: 0 } : null);
    tok.soldiers.forEach((s, i) => {
      const frame = anim ?? {
        kind: "idle" as const,
        index: Math.floor((now + i * 173 + tok.unit.cell.charCodeAt(1) * 97) / IDLE_STEP_MS) % 2,
      };
      s.texture = frameTexture(
        ctx.textures,
        tok.troop,
        tok.unit.side,
        frame.kind,
        frame.index,
        tok.coat,
      );
    });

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
    const moraleBar = showsMoraleBar(mRatio);
    tok.bars.rect(bx - 1, by - 1, bw + 2, moraleBar ? 7 : 4).fill(PAL_BASE.k);
    tok.bars.rect(bx, by, bw, 2).fill(FX.barBack);
    tok.bars
      .rect(bx, by, Math.round(bw * ratio), 2)
      .fill(ratio > 0.5 ? FX.hpHigh : ratio > 0.25 ? FX.hpMid : FX.hpLow);
    if (moraleBar) {
      tok.bars.rect(bx, by + 3, bw, 2).fill(FX.barBack);
      tok.bars.rect(bx, by + 3, Math.round(bw * mRatio), 2).fill(FX.morale);
    }
  }

  void MID_X;
  void FIELD_BOTTOM;
}

/** 흉상 확대 배율(32×36 → 64×72). */
const BUST_SCALE = 2;
/** 결투 시작 때 테두리가 번쩍이는 시간(ms). */
const DUEL_FLASH_MS = 260;

/** 초상 그림을 흉상 틀 비율로 위쪽을 남겨 잘라, 3배 해상도의 부드러운 텍스처로 만든다. */
async function loadPortraitTexture(url: string): Promise<Texture> {
  const img = new Image();
  img.src = url;
  await img.decode();
  const k = 3;
  const w = BUST_W * BUST_SCALE * k;
  const h = BUST_H * BUST_SCALE * k;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext("2d");
  if (g === null) throw new Error("2d context unavailable");
  const sh = Math.min(img.naturalHeight, (img.naturalWidth * h) / w);
  g.drawImage(img, 0, 0, img.naturalWidth, sh, 0, 0, w, h);
  const tex = Texture.from(canvas, true);
  tex.source.scaleMode = "linear";
  return tex;
}

function bustSprite(ctx: PaintContext, layers: PaintLayers, id: string, side: Side): Sprite {
  const key = `${side}:${id}`;
  let sprite = ctx.busts.get(key);
  if (sprite === undefined) {
    const portrait = portraitFor(id, side);
    if (portrait.kind === "pixel") {
      const tk = `bust:${key}`;
      const tex = ctx.textures.get(tk) ?? textureFromCanvas(portrait.raster.toCanvas());
      ctx.textures.set(tk, tex);
      sprite = new Sprite(tex);
    } else {
      // 초상 그림(3:4)은 흉상 틀(64×72)을 덮도록 위쪽 기준으로 잘라 보인다. 불러오는 동안은 빈 칸.
      // 이 화면이 가진 텍스처로 만든다(다른 화면이 앱을 지워도 남도록, textureFromCanvas와 같은 이유).
      const s = new Sprite(Texture.EMPTY);
      sprite = s;
      const tk = `file:${key}`;
      void loadPortraitTexture(portrait.url).then(
        (tex) => {
          if (s.destroyed || ctx.layers === null) {
            tex.destroy(true);
            return;
          }
          ctx.textures.set(tk, tex);
          s.texture = tex;
          s.width = BUST_W * BUST_SCALE;
          s.height = BUST_H * BUST_SCALE;
        },
        () => undefined,
      );
    }
    sprite.width = BUST_W * BUST_SCALE;
    sprite.height = BUST_H * BUST_SCALE;
    layers.hud.addChild(sprite);
    ctx.busts.set(key, sprite);
  }
  return sprite;
}

/** 결투 중 양쪽 흉상과 결투 체력 막대. 결투가 시작될 때 화면 테두리가 홍색으로 번쩍인다. */
function paintDuelHud(
  ctx: PaintContext,
  layers: PaintLayers,
  cue: TimelineCue | undefined,
  timeMs: number,
): void {
  const g = layers.hudFx;
  g.clear();
  for (const s of ctx.busts.values()) s.visible = false;
  if (cue === undefined || cue.kind !== "duel") return;

  const local = timeMs - cue.at;
  if (local < DUEL_FLASH_MS) {
    const w = 3;
    g.rect(0, 0, LOGICAL_W, w).fill(FX.border);
    g.rect(0, LOGICAL_H - w, LOGICAL_W, w).fill(FX.border);
    g.rect(0, 0, w, LOGICAL_H).fill(FX.border);
    g.rect(LOGICAL_W - w, 0, w, LOGICAL_H).fill(FX.border);
  }

  const ex = Math.min(
    cue.exchanges.length - 1,
    Math.floor(local / (cue.dur / Math.max(1, cue.exchanges.length))),
  );
  const cur = cue.exchanges[Math.max(0, ex)];
  const bw = BUST_W * BUST_SCALE;
  const bh = BUST_H * BUST_SCALE;
  const y = TOP + 6;
  const sides = [
    { side: "a" as const, unitId: cue.a, x: 10, hp: cur?.aHp ?? DUEL_BAR },
    { side: "b" as const, unitId: cue.b, x: LOGICAL_W - 10 - bw, hp: cur?.bHp ?? DUEL_BAR },
  ];
  for (const s of sides) {
    const tok = ctx.toks.get(s.unitId);
    const id = tok?.unit.generalId ?? s.unitId;
    const sprite = bustSprite(ctx, layers, id, s.side);
    sprite.visible = true;
    sprite.x = s.x;
    sprite.y = y;
    // 금테와 어두운 안쪽 테
    g.rect(s.x - 3, y - 3, bw + 6, bh + 6).stroke({ color: PAL_BASE.g, width: 2, alignment: 1 });
    g.rect(s.x - 1, y - 1, bw + 2, bh + 2).stroke({ color: PAL_BASE.k, width: 1, alignment: 1 });
    const ratio = Math.max(0, Math.min(1, s.hp / DUEL_BAR));
    g.rect(s.x, y + bh + 4, bw, 4).fill(FX.duelBack);
    g.rect(s.x, y + bh + 4, Math.round(bw * ratio), 4).fill(
      ratio > 0.5 ? FX.hpHigh : ratio > 0.25 ? FX.hpMid : FX.hpLow,
    );
  }
}

/** 흔들림 길이(ms)와 세기(논리 픽셀). */
const SHAKE_MS = 320;
const SHAKE_PX = 3;

function applyShake(layers: PaintLayers, p: BattleCanvasProps): void {
  const stage = layers.ground.parent;
  if (stage === null) return;
  let dx = 0;
  let dy = 0;
  if (p.screenShake && p.timeline !== null) {
    for (const span of p.timeline.highlightSpans) {
      if (span.reason !== "generalOut" && span.reason !== "frontCollapse") continue;
      const local = p.timeMs - span.start;
      if (local < 0 || local >= SHAKE_MS) continue;
      const fade = 1 - local / SHAKE_MS;
      dx = Math.round(Math.sin(local * 0.11) * SHAKE_PX * fade);
      dy = Math.round(Math.cos(local * 0.17) * (SHAKE_PX - 1) * fade);
      break;
    }
  }
  stage.x = dx;
  stage.y = dy;
}
