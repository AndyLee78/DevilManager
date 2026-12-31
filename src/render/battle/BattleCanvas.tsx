import { useEffect, useRef, useState, type ReactNode } from "react";
import { Application, Container, Graphics, Sprite, Texture } from "pixi.js";
import type { CellId, Side, TroopId } from "@engine/battle/types";
import {
  WIDE,
  cellAnchor,
  cellBounds,
  fitDisplayScale,
  hitTestAny,
  pickLayout,
  type BoardLayout,
} from "@render/layout";
import { CELL_SELECTED, DUEL_MARK, FX, PAL_BASE } from "@render/palette";
import { squadCount, squadStep } from "@render/sprites";
import { FRAME_COUNTS, FRAME_SIZE, frameCanvas, type Anim } from "@render/art/frames";
import { heroBase, heroCanvas, heroKey, type HeroLook } from "@render/art/hero";
import { drawCrown } from "@render/art/crown";
import { coatOf, drawFlag, flagRects, type Coat, type Coats } from "@render/art/flag";
import { drawDigits, digitsWidth } from "@render/art/digits";
import type { BackdropId } from "@render/art/backdrop";
import { destroyOwnedTextures, textureFromCanvas } from "@render/textureFromCanvas";
import { litCanvas, rimLight, shadowCanvas } from "./light/bake";
import { emberGlows, lampGlows, strikeGlows } from "./light/glows";
import { LightRig, STAGE_RESOLUTION, canvasScaling } from "./light/LightRig";
import { prefersCalm } from "@render/calm";
import { amountLabel, projectileAt, showsMoraleBar, trailSteps } from "./effects";
import { powerRects } from "./powerFx";
import { type BattleTimeline, type TimelineCue, type UnitSnapshot } from "./timeline";

export interface BattleCanvasProps {
  units: UnitSnapshot[];
  backdrop: BackdropId;
  /** 화면 오른쪽(적)의 소속색. 없으면 기본 파랑이다. */
  enemyCoat?: Coat;
  /** 연합군(T115): 나라 → 소속색. 부대의 origin으로 찾고, 없으면 enemyCoat다. */
  coats?: Coats;
  /** 용사(T118): 부대 id → 생김새. 셋이 아니라 한 사람으로 서고 깃발이 없다. */
  heroes?: Readonly<Record<string, HeroLook>>;
  /** 우두머리 부대의 id. 부대 옆에 왕관이 뜬다(T102). */
  bossId?: string;
  /** 장군 부대 이탈·레인 붕괴 때 화면을 짧게 흔든다(설정에서 끌 수 있다). */
  screenShake: boolean;
  /** 번쩍임과 일렁임을 줄인다(설정, 또는 기기의 「동작 줄이기」). */
  reduceFlash: boolean;
  timeline: BattleTimeline | null;
  timeMs: number;
  playing: boolean;
  onFrame: (deltaMs: number) => void;
  /** When true, taps pick a cell for intervene (substitution target). */
  pickMode?: boolean;
  selectedCell?: { side: Side; cell: CellId } | null;
  /** 권능이 닿을 칸(T122). */
  aimedCells?: readonly { side: Side; cell: CellId }[];
  onPickCell?: (side: Side, cell: CellId) => void;
  /** 전장 위에 꼭 맞게 얹는 것(결투 장면). */
  children?: ReactNode;
}

function frameTexture(
  textures: Map<string, Texture>,
  troop: TroopId,
  side: Side,
  anim: Anim,
  index: number,
  coat: Coat | undefined,
  place: BackdropId,
  hero: HeroLook | undefined,
): Texture {
  const who = hero === undefined ? troop : `hero:${heroKey(hero)}`;
  const key = `frame:${place}:${who}:${side}:${anim}:${index}:${coat?.join() ?? ""}`;
  let tex = textures.get(key);
  if (tex === undefined) {
    // 맞는 프레임은 부딪힌 쪽이 불빛을 받은 그림이다.
    const light = rimLight(place, side, anim === "hit");
    const art =
      hero === undefined
        ? frameCanvas(troop, side, anim, index, coat)
        : heroCanvas(hero, side, anim, index);
    tex = textureFromCanvas(litCanvas(art, light));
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
  place: BackdropId,
  hero: HeroLook | undefined,
): { root: Container; soldiers: Sprite[]; shadow: Sprite } {
  const root = new Container();
  const n = hero === undefined ? squadCount(troop) : 1;
  const step = squadStep(troop);
  const base = -((n - 1) * step) / 2;
  const soldiers: Sprite[] = [];
  if (hero !== undefined) {
    const ring = new Graphics();
    for (const r of heroBase(hero)) {
      ring.rect(r.x, r.y, r.w, 1).fill({ color: r.color, alpha: r.alpha });
    }
    root.addChild(ring);
  }
  for (const i of [1, 0, 2]) {
    if (i >= n) continue;
    const sprite = new Sprite(frameTexture(textures, troop, side, "idle", 0, coat, place, hero));
    sprite.x = Math.round(base + i * step - FRAME_SIZE / 2);
    sprite.y = -(i === 1 ? 3 : 0) + (i === 2 ? 1 : 0) - FRAME_SIZE;
    root.addChild(sprite);
    soldiers[i] = sprite;
  }
  if (hero === undefined) {
    const flag = new Graphics();
    drawFlag(flag, flagRects(side, troop, { general, ...(coat === undefined ? {} : { coat }) }));
    root.addChild(flag);
  }
  const wide = troop === "cavalry" && hero === undefined;
  const key = `shadow:${n}${wide ? "w" : ""}`;
  let tex = textures.get(key);
  if (tex === undefined) {
    const offsets = Array.from({ length: n }, (_, i) => base + i * step);
    // 말은 사람보다 넓다.
    tex = textureFromCanvas(shadowCanvas(offsets, wide ? 11 : 8));
    tex.source.scaleMode = "linear";
    textures.set(key, tex);
  }
  const shadow = new Sprite(tex);
  shadow.anchor.set(0.5);
  shadow.scale.set(0.5);
  return { root, soldiers: soldiers.filter((s) => s !== undefined), shadow };
}

interface Tok {
  root: Container;
  soldiers: Sprite[];
  shadow: Sprite;
  troop: TroopId;
  coat: Coat | undefined;
  hero: HeroLook | undefined;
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
  light: LightRig;
  highlights: Graphics;
  shadows: Container;
  tokens: Container;
  fx: Graphics;
  /** 막대와 숫자. 빛과 안개에 묻히지 않게 맨 위에 둔다. */
  bars: Container;
  digits: Graphics;
}

interface PaintContext {
  layers: PaintLayers | null;
  toks: Map<string, Tok>;
  textures: Map<string, Texture>;
  layout: BoardLayout;
}

function createPaintContext(): PaintContext {
  return {
    layers: null,
    toks: new Map(),
    textures: new Map(),
    layout: WIDE,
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

/** 화면 점 하나가 기기 점 몇 개인가. 큰 화면에서 전체를 키운 배율(T104)도 함께 센다. */
function pixelRatio(slot: HTMLElement | null): number {
  const zoom = slot === null ? 1 : slot.getBoundingClientRect().width / slot.offsetWidth;
  return window.devicePixelRatio * (zoom > 0 ? zoom : 1);
}

export function BattleCanvas(props: BattleCanvasProps) {
  const slotRef = useRef<HTMLDivElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const appRef = useRef<Application | null>(null);
  const ctxRef = useRef<PaintContext>(createPaintContext());
  const propsRef = useRef(props);
  const scaleRef = useRef(1);
  const [display, setDisplay] = useState({ width: WIDE.w, height: WIDE.h });
  const lastTs = useRef<number | null>(null);

  useEffect(() => {
    propsRef.current = props;
  });

  useEffect(() => {
    const slot = slotRef.current;
    if (slot === null) return;
    const apply = (maxW: number, maxH: number) => {
      const ctx = ctxRef.current;
      const layout = pickLayout(maxW);
      const scale = fitDisplayScale(maxW, maxH, layout);
      const changed = ctx.layout !== layout;
      scaleRef.current = scale;
      ctx.layout = layout;
      setDisplay({ width: layout.w * scale, height: layout.h * scale });
      const app = appRef.current;
      if (app?.canvas) {
        // 부대의 자리는 매 프레임 다시 잡는다. 크기와 배경만 바꾸면 된다.
        if (changed) {
          app.renderer.resize(layout.w, layout.h);
          ctx.layers?.light.setPlace(propsRef.current.backdrop, layout);
        }
        app.canvas.style.width = `${layout.w * scale}px`;
        app.canvas.style.height = `${layout.h * scale}px`;
        app.canvas.style.imageRendering = canvasScaling(scale, pixelRatio(slotRef.current));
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
        width: ctx.layout.w,
        height: ctx.layout.h,
        backgroundAlpha: 0,
        antialias: false,
        resolution: STAGE_RESOLUTION,
        autoDensity: false,
      });
      if (destroyed) {
        app.destroy(true);
        return;
      }
      const scale = scaleRef.current;
      // 준비하는 사이에 자리의 모양이 바뀌었을 수 있다.
      app.renderer.resize(ctx.layout.w, ctx.layout.h);
      app.canvas.style.width = `${ctx.layout.w * scale}px`;
      app.canvas.style.height = `${ctx.layout.h * scale}px`;
      app.canvas.style.imageRendering = canvasScaling(scale, pixelRatio(slotRef.current));
      host.appendChild(app.canvas);

      const light = new LightRig(ctx.textures);
      light.setPlace(propsRef.current.backdrop, ctx.layout);
      const layers: PaintLayers = {
        light,
        highlights: new Graphics(),
        shadows: new Container(),
        tokens: new Container(),
        fx: new Graphics(),
        bars: new Container(),
        digits: new Graphics(),
      };
      app.stage.addChild(
        light.backdrop,
        light.ground,
        layers.highlights,
        layers.shadows,
        layers.tokens,
        light.air,
        layers.fx,
        light.front,
        layers.bars,
        layers.digits,
      );
      ctx.layers = layers;
      appRef.current = app;
      app.stage.eventMode = "static";
      app.stage.hitArea = app.screen;
      app.stage.on("pointertap", (e) => {
        const p = propsRef.current;
        if (!p.pickMode || p.onPickCell === undefined) {
          return;
        }
        const hit = hitTestAny(e.global.x, e.global.y, ctx.layout);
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
    const ctx = ctxRef.current;
    ctx.layers?.light.setPlace(props.backdrop, ctx.layout);
  }, [props.backdrop]);

  // Rebuild tokens when unit set identity changes
  const unitKey = props.units.map((u) => `${u.id}:${u.cell}:${u.alive ? 1 : 0}`).join("|");
  useEffect(() => {
    rebuildTokens(ctxRef.current, props);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- rebuild when unit ids/cells change
  }, [unitKey, props.enemyCoat, props.coats, props.heroes, props.backdrop]);

  return (
    <div ref={slotRef} className="formation-canvas-slot">
      <div className="battle-stage">
        <div
          ref={hostRef}
          className="formation-canvas"
          style={{ width: display.width, height: display.height }}
        />
        {props.children}
      </div>
    </div>
  );
}

function rebuildTokens(ctx: PaintContext, props: BattleCanvasProps): void {
  const layers = ctx.layers;
  if (layers === null) return;
  for (const t of ctx.toks.values()) {
    t.root.destroy({ children: true });
    t.shadow.destroy();
    t.bars.destroy();
  }
  ctx.toks.clear();
  for (const u of props.units) {
    if (!u.alive && props.timeline === null) continue;
    const troop = u.troop as TroopId;
    const coat = u.side === "b" ? coatOf(u.origin, props.coats, props.enemyCoat) : undefined;
    const hero = props.heroes?.[u.id];
    const { root, soldiers, shadow } = buildToken(
      troop,
      u.side,
      ctx.textures,
      u.generalId !== undefined,
      coat,
      props.backdrop,
      hero,
    );
    const bars = new Graphics();
    layers.bars.addChild(bars);
    layers.shadows.addChild(shadow);
    const pos = cellAnchor(u.side, u.cell, ctx.layout);
    root.x = pos.x;
    root.y = pos.y;
    layers.tokens.addChild(root);
    ctx.toks.set(u.id, {
      root,
      soldiers,
      shadow,
      troop,
      coat,
      hero,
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
const SHADOW_ALPHA = 0.5;

function paint(ctx: PaintContext, p: BattleCanvasProps, now: number) {
  const layers = ctx.layers;
  if (layers === null) return;
  const { fx, digits, highlights } = layers;
  const { layout } = ctx;
  fx.clear();
  digits.clear();
  highlights.clear();
  if (p.selectedCell !== null && p.selectedCell !== undefined) {
    const b = cellBounds(p.selectedCell.side, p.selectedCell.cell, layout);
    highlights.rect(b.x, b.y, b.w, b.h).fill(CELL_SELECTED);
  }

  for (const at of p.aimedCells ?? []) {
    const b = cellBounds(at.side, at.cell, layout);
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

  const calm = p.reduceFlash || prefersCalm();
  const standing = (id: string) => {
    const tok = ctx.toks.get(id);
    return tok === undefined
      ? undefined
      : { ...cellAnchor(tok.unit.side, tok.unit.cell, layout), side: tok.unit.side };
  };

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
      } else if (c.kind === "power") {
        for (const r of powerRects(c, local, standing, calm, layout)) {
          fx.rect(r.x, r.y, r.w, r.h).fill({ color: r.color, alpha: r.alpha });
        }
      } else if (c.kind === "damageNum" || c.kind === "healNum") {
        const tok = ctx.toks.get(c.unitId);
        if (!tok) continue;
        const u = Math.min(1, local / 500);
        const label = amountLabel(c.kind, c.amount);
        const color = c.kind === "healNum" ? FX.heal : c.crit ? DUEL_MARK : FX.shot;
        drawDigits(
          digits,
          Math.round(tok.root.x - digitsWidth(label) / 2),
          Math.round(tok.root.y - 36 - u * 10),
          label,
          color,
          PAL_BASE.k,
        );
        if (c.kind === "damageNum" && c.covered > 0) {
          digits
            .rect(Math.round(tok.root.x + 8), Math.round(tok.root.y - 34 - u * 10), 3, 4)
            .fill(FX.cover);
        }
      } else if (c.kind === "sub") {
        const incoming = ctx.toks.get(c.inUnit);
        if (incoming) {
          const home = cellAnchor(incoming.unit.side, c.cell, layout);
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

  applyShake(layers, p);

  layers.light.paint(
    [
      ...lampGlows(p.backdrop, now, calm, layout),
      ...(p.timeline === null ? [] : strikeGlows(p.timeline.cues, p.timeMs, standing, calm)),
      ...emberGlows(p.backdrop, now, calm, layout),
    ],
    now,
    calm,
  );

  const sorted = [...ctx.toks.values()].sort((a, b) => a.root.y - b.root.y);
  for (const tok of sorted) {
    const home = cellAnchor(tok.unit.side, tok.unit.cell, layout);
    tok.root.x = home.x + tok.ox;
    tok.root.y = home.y + tok.oy;
    tok.root.alpha = tok.alpha;
    tok.root.tint = 0xffffff;
    tok.shadow.position.set(tok.root.x, home.y - 1);
    tok.shadow.alpha = tok.alpha * SHADOW_ALPHA;
    tok.bars.position.set(tok.root.x, tok.root.y);
    tok.bars.alpha = tok.alpha;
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
        p.backdrop,
        tok.hero,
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
    // 위에는 윗줄의 체력 막대가 있어 부대의 뒤쪽 옆에 둔다.
    const beside = layout.halfW - 4;
    if (tok.unit.id === p.bossId) {
      drawCrown(tok.bars, tok.unit.side === "a" ? -beside : beside, -4, 2);
    }
  }
}

/** 흔들림 길이(ms)와 세기(논리 픽셀). */
const SHAKE_MS = 320;
const SHAKE_PX = 3;

function applyShake(layers: PaintLayers, p: BattleCanvasProps): void {
  const stage = layers.tokens.parent;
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
