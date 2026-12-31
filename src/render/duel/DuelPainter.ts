import type { BackdropId } from "@render/art/backdrop";
import type { Coat } from "@render/art/flag";
import { DUEL_PAL, FX, PAL_BASE, POWER_FX, STAGE_PAL, UI } from "@render/palette";
import {
  Bloom,
  H,
  W,
  clamp,
  crescent,
  glow,
  lerp,
  makeCanvas,
  noise,
  polygon,
  rgba,
  smooth,
  sparks,
  type Ctx,
} from "./gfx";
import type { FighterLook } from "./look";
import {
  barsAt,
  duelHits,
  duelTiming,
  duelTrack,
  hitStop,
  outcomeAt,
  sampleTrack,
  type DuelFacts,
  type DuelHit,
  type DuelTiming,
  type Track,
} from "./plan";
import { FOOT_X, FOOT_Y, RIG_H, RIG_W, RigRaster, drawFighter, joints, type Vec } from "./rig";
import { FLOOR_Y, STAGE_OFF, bakeStage, type Stage } from "./stage";

type Side = "a" | "b";
/** 장수 도트 하나의 화면 크기. */
const PX = 4;
const CENTER = W / 2;
const EYE_Y = 430;
const FONT = '"Galmuri11", monospace';

/** 화면에 적을 글. 표시 문자열은 부르는 쪽이 리소스에서 읽어 넘긴다. */
export interface DuelText {
  title: string;
  a: string;
  b: string;
  /** 어느 칸의 결투인가. */
  place: string;
  /** 승패와 본전투에 미치는 효과. */
  outcome: string;
}

export interface DuelScene {
  facts: DuelFacts;
  looks: Record<Side, FighterLook>;
  /** 장군의 얼굴. 없으면 장수 그림을 크게 보인다. */
  faces: Record<Side, CanvasImageSource | null>;
  text: DuelText;
}

export interface DuelOptions {
  shake: boolean;
  /** 번쩍임과 화면 번짐을 줄인다. */
  calm: boolean;
  /** 이름, 칸, 결과를 그림 안에 적는다. 장면이 작으면 끄고 바깥에 적는다(T169). */
  words: boolean;
}

interface Prepared {
  scene: DuelScene;
  timing: DuelTiming;
  hits: DuelHit[];
  tracks: Record<Side, Track>;
}

interface Fighter {
  side: Side;
  /** 화면에서 보는 방향. 1이면 오른쪽. */
  dir: 1 | -1;
  x: number;
  speed: number;
  pose: ReturnType<typeof sampleTrack>["pose"];
}

/** 「기만」의 허상이 흩어진 정도. since는 베인 뒤의 시각(ms)이다. */
const ghostGone = (since: number): number => smooth(since / 520);

export class DuelPainter {
  private readonly light = makeCanvas(W, H);
  private readonly frame = makeCanvas(W, H);
  private readonly bloom = new Bloom();
  private readonly rig = new RigRaster(RIG_W, RIG_H);
  private readonly rigCanvas = {
    a: makeCanvas(RIG_W, RIG_H),
    b: makeCanvas(RIG_W, RIG_H),
  };
  private stage: { key: string; layers: Stage } | null = null;
  private prepared: Prepared | null = null;

  constructor(private readonly full: number) {}

  /** 무대를 미리 그려 둔다. 같은 곳이면 다시 그리지 않는다. */
  prepare(place: BackdropId, coat: Coat | undefined): Stage {
    const key = `${place}:${coat?.join() ?? ""}`;
    if (this.stage?.key !== key) this.stage = { key, layers: bakeStage(place, coat) };
    return this.stage.layers;
  }

  paint(
    g: Ctx,
    scene: DuelScene,
    ms: number,
    where: { place: BackdropId; coat?: Coat },
    options: DuelOptions,
  ): void {
    const stage = this.prepare(where.place, where.coat);
    const plan = this.planOf(scene);
    const { timing } = plan;
    const { deceived } = scene.facts;
    // 「기만」은 맞부딪히지 않는다. 불꽃도 흔들림도 없이 허상만 흩어진다.
    const hits = deceived === undefined ? plan.hits : [];
    const t = hitStop(hits, ms);
    const pal = STAGE_PAL[where.place];
    const last = plan.hits.at(-1)!;
    const hit = [...hits].reverse().find((h) => ms >= h.at);
    const age = hit === undefined ? 9 : (ms - hit.at) / 1000;
    const { rout } = scene.facts;
    const big = hit?.last === true && hit.kind !== "clash";
    const time = ms / 1000;
    const a = this.fighter(plan, "a", t);
    const b = this.fighter(plan, "b", t);
    const spots = new Map(hits.map((h) => [h, this.hitSpot(plan, h)]));
    const spot = hit === undefined ? undefined : spots.get(hit)!;

    // 압승의 일격: 힘을 모으고, 지나친 뒤 한순간 멈췄다가 터진다.
    const finisher = rout && last.kind !== "clash" ? last : undefined;
    const toFinish = finisher === undefined ? 9999 : finisher.at - ms;
    const charge = toFinish > 190 && toFinish < 480 ? clamp((480 - toFinish) / 220) : 0;
    const hold = toFinish > 0 && toFinish <= 190;
    const lock =
      deceived === undefined && last.kind === "clash" && ms > last.at && ms < last.at + 330;

    const cam = camera({ ms, plan, age, hit, charge, spot, hold, lock, options });
    const [frame, q] = this.frame;
    const [light, l] = this.light;
    reset(q);
    reset(l);
    l.clearRect(0, 0, W, H);
    q.fillStyle = PAL_BASE.k;
    q.fillRect(0, 0, W, H);
    q.imageSmoothingEnabled = true;
    q.setTransform(...cam(0.35));
    q.drawImage(stage.far, -STAGE_OFF, 0);
    q.setTransform(...cam(0.7));
    q.drawImage(stage.crowd, -STAGE_OFF, 0);
    drawLamps(q, pal, time);
    q.setTransform(...cam(1));
    l.setTransform(...cam(1));
    q.imageSmoothingEnabled = false;
    q.drawImage(stage.ground, -STAGE_OFF, 0);
    glow(q, 100, FLOOR_Y, 420, pal.lampA, 0.34, 0.3);
    glow(q, W - 100, FLOOR_Y, 420, pal.lampB, 0.28, 0.3);
    glow(q, CENTER, FLOOR_Y, 460, pal.pool, 0.4, 0.25);
    const dark = Math.max(charge * 0.5, hold ? 0.72 : 0);
    if (dark > 0) {
      q.fillStyle = rgba(PAL_BASE.k, dark);
      q.fillRect(-W, -H, W * 3, H * 3);
    }

    const heat = Math.max(
      hit === undefined ? 0 : clamp(1 - age / (big ? 0.7 : 0.35)),
      lock ? 0.5 + 0.3 * Math.sin(time * 60) : 0,
    );
    if (spot !== undefined) {
      glow(q, spot[0], FLOOR_Y, 560, big ? DUEL_PAL.ourRim : DUEL_PAL.spark, 0.75 * heat, 0.3);
    }
    for (const f of [b, a]) {
      const gone = f.side === deceived ? ghostGone(ms - last.at) : 0;
      q.fillStyle = `rgba(3,1,8,${0.62 * (1 - gone)})`;
      q.beginPath();
      q.ellipse(
        f.x,
        FLOOR_Y + 2,
        84 + (f.pose.farFoot - f.pose.nearFoot) * 1.6,
        13,
        0,
        0,
        Math.PI * 2,
      );
      q.fill();
    }
    for (const f of [b, a]) {
      const struck = hit !== undefined && hit.kind !== "clash" && hit.kind !== f.side;
      const flash = struck ? clamp(1 - age / 0.12) * (options.calm ? 0.2 : 0.6) : 0;
      if (f.side === deceived) {
        this.drawPhantom(q, l, f, scene.looks[f.side], { time, since: ms - last.at });
        continue;
      }
      this.drawBody(q, f, scene.looks[f.side], { heat, flash, time, afterimage: !options.calm });
      this.drawTrail(l, plan, f.side, ms);
    }

    if (charge > 0)
      this.drawCharge(l, last.kind === "a" ? a : b, scene, charge, time, options.calm);
    for (const h of hits) this.drawHit(l, h, spots.get(h)!, (ms - h.at) / 1000, options.calm);
    if (lock) {
      const [x, y] = spots.get(last)!;
      const burst = {
        x,
        y,
        age: (time * 3) % 0.33,
        life: 0.33,
        speed: 900,
        dir: -1.57,
        spread: 4.4,
      };
      sparks(
        l,
        { ...burst, count: options.calm ? 5 : 14, seed: Math.floor(time * 9) * 17 },
        DUEL_PAL.spark,
        4,
      );
      glow(l, x, y, 110, DUEL_PAL.spark, 0.6);
    }
    if (finisher !== undefined)
      drawSlash(l, spots.get(finisher)!, ms - finisher.at, finisher.kind === "a" ? 1 : -1);
    this.drawDust(q, plan, ms);
    drawEmbers(l, pal, time, options.calm);

    reset(q);
    this.bloom.apply(q, light, options.calm ? 0.3 : 0.5);
    q.imageSmoothingEnabled = true;
    q.setTransform(...cam(1.5));
    q.drawImage(stage.front, -STAGE_OFF, H - 170);
    reset(q);

    reset(g);
    g.drawImage(frame, 0, 0);
    if (!options.calm && spot !== undefined) {
      zoomBlur(g, frame, cam(1), spot, clamp(1 - age / (big ? 0.4 : 0.16)));
    }
    if (big && age < 0.1) {
      g.fillStyle = rgba(DUEL_PAL.flash, (options.calm ? 0.1 : 0.4) * (1 - age / 0.1));
      g.fillRect(0, 0, W, H);
    }
    vignette(g);
    this.drawHud(g, plan, ms, options.words);
    if (scene.facts.general) this.drawCutIn(g, scene, ms, timing.open, options.words);
    const fade = Math.max(clamp((ms - timing.dur + 110) / 110), clamp(1 - ms / 90));
    if (fade > 0) {
      g.fillStyle = rgba(PAL_BASE.k, fade);
      g.fillRect(0, 0, W, H);
    }
  }

  private planOf(scene: DuelScene): Prepared {
    const { facts } = scene;
    if (this.prepared?.scene.facts !== facts) {
      this.prepared = {
        scene,
        timing: duelTiming(facts.exchanges.length, facts.general, facts.deceived !== undefined),
        hits: duelHits(facts, this.full),
        tracks: { a: duelTrack(facts, "a", this.full), b: duelTrack(facts, "b", this.full) },
      };
    }
    return { ...this.prepared, scene };
  }

  private fighter(plan: Prepared, side: Side, t: number): Fighter {
    const dir = side === "a" ? 1 : -1;
    const now = sampleTrack(plan.tracks[side], t);
    const was = sampleTrack(plan.tracks[side], t - 50);
    return { side, dir, pose: now.pose, x: CENTER + dir * now.x, speed: (now.x - was.x) / PX };
  }

  /** 불꽃이 튀는 자리: 맞은 사람의 가슴 앞, 맞부딪히면 두 날이 만나는 가운데. */
  private hitSpot(plan: Prepared, h: DuelHit): Vec {
    if (h.kind === "clash") return [CENTER, 405];
    const victim = this.fighter(plan, h.kind === "a" ? "b" : "a", h.at);
    return [victim.x + victim.dir * 24, 440];
  }

  private drawBody(
    g: Ctx,
    f: Fighter,
    look: FighterLook,
    l: { heat: number; flash: number; time: number; afterimage: boolean },
  ): void {
    const [canvas, q] = this.rigCanvas[f.side];
    drawFighter(this.rig, f.pose, look, {
      front: l.heat > 0.15 ? DUEL_PAL.hitRim : DUEL_PAL.enemyGlow,
      frontAmount: Math.max(0.2, l.heat * 0.9),
      back: f.side === "a" ? DUEL_PAL.ourRim : DUEL_PAL.enemyRim,
      backAmount: 0.5,
      flash: l.flash,
      wind: clamp(3 + f.speed * 1.4, -4, 26),
      time: l.time,
    });
    this.rig.copyTo(q);
    const stamp = (x: number, alpha: number) => {
      g.save();
      g.globalAlpha *= alpha;
      g.translate(Math.round(x), FLOOR_Y);
      g.scale(f.dir * PX, PX);
      g.drawImage(canvas, -FOOT_X, -FOOT_Y);
      g.restore();
    };
    if (l.afterimage && Math.abs(f.speed) > 9) {
      for (const k of [3, 2, 1]) stamp(f.x - f.dir * k * f.speed * 3.2, 0.2);
    }
    stamp(f.x, 1);
  }

  /** 「기만」의 허상(T126). 베이는 순간부터 둘로 갈라지며 흩어진다. */
  private drawPhantom(
    g: Ctx,
    light: Ctx,
    f: Fighter,
    look: FighterLook,
    { time, since }: { time: number; since: number },
  ): void {
    const gone = ghostGone(since);
    glow(light, f.x, FLOOR_Y - 130, 210, POWER_FX.deception, 0.45 * (1 - gone * 0.6));
    const body = { heat: 0, flash: 0, time, afterimage: false };
    for (const dx of gone > 0 ? [-1, 1] : [0]) {
      g.save();
      g.globalAlpha = 0.85 * (1 - gone) * (dx === 0 ? 1 : 0.7);
      this.drawBody(g, { ...f, x: f.x + dx * 70 * gone }, look, body);
      g.restore();
    }
  }

  /** 무기가 지나간 자리를 이은 빛띠. */
  private drawTrail(g: Ctx, plan: Prepared, side: Side, ms: number): void {
    const look = plan.scene.looks[side];
    const n = 14;
    const at = Array.from({ length: n }, (_, i) => {
      const f = this.fighter(plan, side, hitStop(plan.hits, ms - i * 7.5));
      const j = joints(f.pose, look.weaponLen);
      return { tip: toWorld(f, j.tip), mid: toWorld(f, j.mid) };
    });
    for (let i = 0; i < n - 1; i++) {
      const p = at[i]!;
      const q = at[i + 1]!;
      const v = Math.hypot(p.tip[0] - q.tip[0], p.tip[1] - q.tip[1]);
      if (v < 9) continue;
      const alpha = (1 - i / n) ** 1.4 * 0.75 * clamp((v - 9) / 30);
      const fill = g.createLinearGradient(p.mid[0], p.mid[1], p.tip[0], p.tip[1]);
      fill.addColorStop(0, rgba(look.glow, 0));
      fill.addColorStop(0.7, rgba(look.glow, 0.55 * alpha));
      fill.addColorStop(1, rgba("#ffffff", alpha));
      g.fillStyle = fill;
      polygon(g, [p.tip, q.tip, q.mid, p.mid]);
      g.fill();
    }
  }

  private drawCharge(
    g: Ctx,
    f: Fighter,
    scene: DuelScene,
    k: number,
    time: number,
    calm: boolean,
  ): void {
    const look = scene.looks[f.side];
    const [x, y] = toWorld(f, joints(f.pose, look.weaponLen).mid);
    glow(g, x, y, 60 + 120 * k, look.glow, 0.85 * k);
    for (let i = 0; i < (calm ? 8 : 22); i++) {
      const u = (time * 2.4 + noise(i)) % 1;
      const angle = noise(i * 3) * 6.3;
      const r = (1 - u) * 240;
      glow(g, x + Math.cos(angle) * r, y + Math.sin(angle) * r, 7, look.glow, u * k);
    }
  }

  private drawHit(g: Ctx, h: DuelHit, [x, y]: Vec, age: number, calm: boolean): void {
    if (age < 0 || age > 1) return;
    const big = h.last && h.kind !== "clash";
    const color = big ? DUEL_PAL.finish : DUEL_PAL.spark;
    const dir = h.kind === "a" ? -0.5 : h.kind === "b" ? Math.PI + 0.5 : -Math.PI / 2;
    const count = (big ? 60 : h.kind === "clash" ? 34 : 24) * (calm ? 0.4 : 1);
    const life = big ? 0.9 : 0.6;
    const speed = big ? 1500 : 1150;
    const spread = big ? 6.3 : h.kind === "clash" ? 5 : 1.9;
    sparks(g, { x, y, age, life, count, seed: h.at, speed, dir, spread }, color, 5);
    if (age < 0.16) {
      const k = 1 - age / 0.16;
      glow(g, x, y, 150, DUEL_PAL.spark, k * (calm ? 0.25 : 0.5));
      g.save();
      g.translate(x, y);
      g.globalAlpha = k * 0.85;
      g.fillStyle = DUEL_PAL.flash;
      for (let i = 0; i < 4; i++) {
        g.rotate(Math.PI / 4 + 0.2);
        const r = i % 2 === 0 ? 230 : 104;
        polygon(g, [
          [0, -5],
          [r, 0],
          [0, 5],
          [-r, 0],
        ]);
        g.fill();
      }
      g.restore();
    }
    if (age < 0.45) {
      const k = age / 0.45;
      g.save();
      g.globalAlpha = (1 - k) * 0.6;
      g.strokeStyle = color;
      g.lineWidth = 9 * (1 - k) + 1;
      g.beginPath();
      g.ellipse(x, FLOOR_Y, 60 + 420 * smooth(k), 12 + 74 * smooth(k), 0, 0, Math.PI * 2);
      g.stroke();
      g.restore();
    }
  }

  /** 달려들 때와 밀려날 때 발밑에서 이는 먼지. */
  private drawDust(g: Ctx, plan: Prepared, ms: number): void {
    const puffs: [number, number][] = [
      [plan.timing.open + 60, CENTER - 380],
      [plan.timing.open + 60, CENTER + 380],
    ];
    for (const h of plan.hits) {
      if (h.kind !== "b") puffs.push([h.at + 60, CENTER + 210]);
      if (h.kind !== "a") puffs.push([h.at + 60, CENTER - 210]);
    }
    for (const [at, x] of puffs) {
      const k = (ms - at) / 700;
      if (k <= 0 || k >= 1) continue;
      for (let i = 0; i < 8; i++) {
        const px = x + (noise(i + at) - 0.5) * 240 * smooth(k);
        glow(g, px, FLOOR_Y - noise(i * 3) * 46 * k, 26 + 60 * k, "#a88c9c", 0.28 * (1 - k), 0.7);
      }
    }
  }

  private drawHud(g: Ctx, plan: Prepared, ms: number, words: boolean): void {
    const { scene, timing } = plan;
    const { facts, text } = scene;
    const shown = smooth((ms - timing.open + (facts.general ? 60 : 120)) / 180);
    if (shown <= 0) return;
    const now = barsAt(facts, this.full, ms);
    const since = now.shown === 0 ? 1 : smooth((ms - timing.hits[now.shown - 1]! - 160) / 260);
    const before = facts.exchanges[now.shown - 2] ?? { aHp: this.full, bHp: this.full };
    g.save();
    g.globalAlpha = shown;
    g.translate(0, (1 - shown) * -40);
    for (const side of ["a", "b"] as const) {
      const dir = side === "a" ? 1 : -1;
      const face = scene.faces[side];
      const left = side === "a" ? 28 : W - 120;
      if (face !== null) {
        g.fillStyle = PAL_BASE.k;
        g.fillRect(left - 5, 23, 102, 114);
        g.strokeStyle = UI.gold;
        g.lineWidth = 3;
        g.strokeRect(left - 3.5, 24.5, 99, 111);
        drawFace(g, face, left, 28, 92, 104);
      }
      const x =
        face === null ? (side === "a" ? 28 : W - 28) : side === "a" ? left + 108 : left - 16;
      const hp = (side === "a" ? now.aHp : now.bHp) / this.full;
      const was = (side === "a" ? before.aHp : before.bHp) / this.full;
      const width = face === null ? 470 : 378;
      slantBar(g, x, 66, dir, width * 1.01, 24, PAL_BASE.k);
      slantBar(g, x, 69, dir, width, 18, FX.barBack);
      slantBar(g, x, 69, dir, width * lerp(was, hp, since), 18, UI.text);
      slantBar(
        g,
        x,
        69,
        dir,
        width * hp,
        18,
        hp > 0.5 ? FX.hpHigh : hp > 0.25 ? FX.hpMid : FX.hpLow,
      );
      if (words) label(g, text[side], x, 40, 26, side === "a" ? "left" : "right");
    }
    if (words) label(g, text.place, CENTER, 40, 24, "center", UI.gold);
    facts.exchanges.forEach((_, i) => {
      g.save();
      g.translate(CENTER + (i - (facts.exchanges.length - 1) / 2) * 24, 80);
      g.rotate(Math.PI / 4);
      g.fillStyle = PAL_BASE.k;
      g.fillRect(-7, -7, 14, 14);
      g.fillStyle = i < now.shown ? UI.gold : UI.edgeLo;
      g.fillRect(-4.5, -4.5, 9, 9);
      g.restore();
    });
    g.restore();

    const end = smooth((ms - outcomeAt(timing)) / 160);
    if (words && end > 0) {
      g.save();
      g.globalAlpha = end;
      const band = g.createLinearGradient(120, 0, W - 120, 0);
      band.addColorStop(0, rgba(PAL_BASE.k, 0));
      band.addColorStop(0.25, rgba(PAL_BASE.k, 0.85));
      band.addColorStop(0.75, rgba(PAL_BASE.k, 0.85));
      band.addColorStop(1, rgba(PAL_BASE.k, 0));
      g.fillStyle = band;
      g.fillRect(120, 160, W - 240, 60);
      const color =
        facts.result === "aWin" ? UI.gold : facts.result === "bWin" ? "#ff8a80" : UI.text;
      label(g, text.outcome, CENTER, 192, 32, "center", color);
      g.restore();
    }
  }

  /** 맞붙기 전, 두 얼굴이 양쪽에서 밀려 들어온다. */
  private drawCutIn(g: Ctx, scene: DuelScene, ms: number, open: number, words: boolean): void {
    const leave = smooth((ms - open + 170) / 190);
    if (leave >= 1) return;
    const enter = smooth(ms / 170);
    const slide = (1 - enter + leave) * 760;
    g.save();
    g.fillStyle = rgba(PAL_BASE.k, 0.55 * enter * (1 - leave));
    g.fillRect(0, 0, W, H);
    for (const side of ["a", "b"] as const) {
      const d = side === "a" ? -1 : 1;
      const edge = side === "a" ? 0 : W;
      const look = scene.looks[side];
      g.save();
      g.translate(d * slide, 0);
      const [top, bottom] = side === "a" ? [706, 574] : [720, 588];
      polygon(g, [
        [edge, 130],
        [top, 130],
        [bottom, 590],
        [edge, 590],
      ]);
      g.save();
      g.clip();
      const fill = g.createLinearGradient(edge, 0, CENTER, 0);
      fill.addColorStop(0, look.cloth[0]!);
      fill.addColorStop(1, look.cloth[Math.min(3, look.cloth.length - 1)]!);
      g.fillStyle = fill;
      g.fillRect(0, 130, W, 460);
      g.fillStyle = "rgba(255,255,255,.1)";
      for (let i = 0; i < 26; i++) {
        const x = (((noise(i) * 1600 - ms * 2.6 * d) % 1600) + 1600) % 1600;
        g.fillRect(
          x - 200,
          130 + noise(i * 3) * 460,
          160 + noise(i * 7) * 260,
          2 + noise(i * 5) * 4,
        );
      }
      const face = scene.faces[side];
      const drift = ms * -0.026 * d;
      // 도트 흉상은 크게 늘리면 뭉개져서 장수 그림을 대신 보인다.
      if (face instanceof HTMLImageElement) {
        const x = (side === "a" ? 150 : W - 550) + drift;
        g.imageSmoothingEnabled = true;
        g.drawImage(softEdges(face), x, 128, 400, 533);
      } else {
        this.drawBust(g, side, look, (side === "a" ? 350 : W - 350) + drift);
      }
      g.restore();
      g.strokeStyle = UI.gold;
      g.lineWidth = 5;
      g.stroke();
      if (words)
        label(
          g,
          scene.text[side],
          side === "a" ? 40 : W - 40,
          560,
          34,
          side === "a" ? "left" : "right",
        );
      g.restore();
    }
    const pop = smooth((ms - 140) / 120) * (1 - leave);
    if (pop > 0) {
      g.globalAlpha = pop;
      g.translate(CENTER + 2, 366);
      g.scale(2.4 - 1.4 * pop, 2.4 - 1.4 * pop);
      label(g, scene.text.title, 0, 0, 88, "center", "#f8dc88", 18);
    }
    g.restore();
  }

  /** 초상이 없는 사람은 장수 그림의 윗몸을 크게 보인다. */
  private drawBust(g: Ctx, side: Side, look: FighterLook, x: number): void {
    const [canvas, q] = this.rigCanvas[side];
    drawFighter(this.rig, sampleTrack([{ t: 0, pose: "guard", x: 0 }], 0).pose, look, {
      front: DUEL_PAL.enemyGlow,
      frontAmount: 0.3,
      back: side === "a" ? DUEL_PAL.ourRim : DUEL_PAL.enemyRim,
      backAmount: 0.5,
      flash: 0,
      wind: 6,
      time: 0,
    });
    this.rig.copyTo(q);
    g.save();
    g.imageSmoothingEnabled = false;
    g.translate(x, 130);
    g.scale(side === "a" ? 8 : -8, 8);
    g.drawImage(canvas, -FOOT_X, -(FOOT_Y - 88));
    g.restore();
  }
}

function toWorld(f: Fighter, at: Vec): Vec {
  return [f.x + f.dir * (at[0] - FOOT_X) * PX, FLOOR_Y + (at[1] - FOOT_Y) * PX];
}

function reset(g: Ctx): void {
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalAlpha = 1;
  g.globalCompositeOperation = "source-over";
}

type Transform = readonly [number, number, number, number, number, number];

/** 깊이(0 먼 산, 1 장수, 그 위는 눈앞)마다 다르게 움직이는 카메라. */
function camera(c: {
  ms: number;
  plan: Prepared;
  age: number;
  hit: DuelHit | undefined;
  charge: number;
  spot: Vec | undefined;
  hold: boolean;
  lock: boolean;
  options: DuelOptions;
}): (depth: number) => Transform {
  const last = c.plan.hits.at(-1)!;
  let zoom = 1 + 0.05 * smooth((c.ms - c.plan.timing.open) / 300);
  let focus = CENTER;
  if (c.lock) zoom += 0.12 * smooth((c.ms - last.at) / 330);
  if (c.charge > 0) {
    zoom += 0.14 * smooth(c.charge);
    focus = lerp(CENTER, last.kind === "a" ? 480 : W - 480, smooth(c.charge));
  }
  const after = c.ms - last.at;
  if (last.kind !== "clash" && after > (c.hold ? -190 : 0)) {
    const k = smooth((after + (c.hold ? 190 : 0)) / 160) * (1 - smooth((after - 420) / 400));
    focus = lerp(CENTER, c.spot?.[0] ?? CENTER, k * 0.6);
    zoom += 0.1 * k;
  }
  if (c.hit !== undefined && c.age < 0.3) zoom += 0.04 * (1 - c.age / 0.3);
  const force = c.options.shake && c.hit !== undefined && c.age < 0.34 ? (c.hit.last ? 15 : 8) : 0;
  const fade = 1 - c.age / 0.34;
  const sx = Math.sin(c.ms * 0.097) * force * fade;
  const sy = Math.cos(c.ms * 0.131) * force * fade * 0.7;
  return (depth) => {
    const s = 1 + (zoom - 1) * depth;
    return [
      s,
      0,
      0,
      s,
      CENTER - lerp(CENTER, focus, depth) * s + sx * depth,
      EYE_Y - EYE_Y * s + sy * depth,
    ];
  };
}

function drawLamps(g: Ctx, pal: (typeof STAGE_PAL)[BackdropId], time: number): void {
  for (const [x, color, size] of [
    [70, pal.lampA, 1],
    [300, pal.lampA, 0.6],
    [980, pal.lampB, 0.6],
    [1210, pal.lampB, 1],
  ] as const) {
    const flicker = 0.85 + 0.15 * Math.sin(time * 11 + x);
    glow(g, x, 372, 210 * size, color, 0.5 * flicker);
    glow(g, x, 372, 46 * size, color, 0.9 * flicker);
  }
}

function drawEmbers(
  g: Ctx,
  pal: (typeof STAGE_PAL)[BackdropId],
  time: number,
  calm: boolean,
): void {
  for (let i = 0; i < (calm ? 16 : 40); i++) {
    const k = ((time / 8) * (1 + (i % 4)) + noise(i * 7)) % 1;
    const x = noise(i) * W + Math.sin(k * 9 + i) * 40;
    const color = x < CENTER ? pal.lampA : pal.lampB;
    glow(g, x, 660 - k * 640, 4 + 9 * noise(i * 9) ** 3, color, 0.8 * Math.sin(k * Math.PI));
  }
}

/** 압승의 칼금: 지나친 순간 그어지고 at에 갈라진다. since는 at부터 흐른 ms. */
function drawSlash(g: Ctx, [x, y]: Vec, since: number, dir: 1 | -1): void {
  if (since < -190 || since > 520) return;
  const drawn = since < 0 ? smooth((since + 190) / 60) : 1;
  const alpha = since < 0 ? 0.75 : 1 - since / 520;
  const width = since < 0 ? 5 : 5 + 36 * clamp(1 - since / 220);
  g.save();
  g.translate(x, y);
  g.scale(dir, 1);
  g.rotate(-0.1);
  g.globalAlpha = alpha;
  const fill = g.createLinearGradient(-460, 0, 460, 0);
  fill.addColorStop(0, rgba(DUEL_PAL.finish, 0));
  fill.addColorStop(0.5, "#ffffff");
  fill.addColorStop(1, rgba(DUEL_PAL.finish, 0));
  g.fillStyle = fill;
  polygon(g, [
    [-460, 0],
    [0, -width],
    [-460 + 920 * drawn, 0],
    [0, width],
  ]);
  g.fill();
  g.restore();
  if (since < 0) return;
  crescent(
    g,
    { x, y, r: 200, angle: dir > 0 ? -0.7 : 3.8, span: 2.4, width: 60 * alpha },
    DUEL_PAL.finish,
    alpha,
  );
  crescent(
    g,
    { x, y, r: 180, angle: dir > 0 ? 2.5 : 0.6, span: 2.2, width: 50 * alpha },
    "#ffb0a0",
    alpha * 0.8,
  );
}

/** 맞은 곳을 중심으로 화면을 겹쳐 키워 번지게 한다. */
function zoomBlur(g: Ctx, frame: HTMLCanvasElement, m: Transform, at: Vec, amount: number): void {
  if (amount <= 0) return;
  const x = at[0] * m[0] + m[4];
  const y = at[1] * m[3] + m[5];
  g.globalAlpha = 0.17;
  g.imageSmoothingEnabled = true;
  for (let i = 1; i <= 6; i++) {
    const s = 1 + i * 0.024 * amount;
    g.drawImage(frame, x - x * s, y - y * s, W * s, H * s);
  }
  g.globalAlpha = 1;
}

function vignette(g: Ctx): void {
  const fill = g.createRadialGradient(W / 2, H / 2, H * 0.42, W / 2, H / 2, W * 0.64);
  fill.addColorStop(0, rgba(PAL_BASE.k, 0));
  fill.addColorStop(1, rgba(PAL_BASE.k, 0.8));
  g.fillStyle = fill;
  g.fillRect(0, 0, W, H);
}

function slantBar(
  g: Ctx,
  x: number,
  y: number,
  dir: number,
  len: number,
  h: number,
  color: string,
): void {
  if (len <= 0) return;
  g.fillStyle = color;
  polygon(g, [
    [x, y],
    [x + dir * len, y],
    [x + dir * Math.max(0, len - h * 0.7), y + h],
    [x, y + h],
  ]);
  g.fill();
}

function label(
  g: Ctx,
  text: string,
  x: number,
  y: number,
  size: number,
  align: CanvasTextAlign,
  color: string = UI.text,
  outline = 6,
): void {
  g.font = `${size}px ${FONT}`;
  g.textAlign = align;
  g.textBaseline = "middle";
  g.lineJoin = "round";
  g.strokeStyle = PAL_BASE.k;
  g.lineWidth = outline;
  g.strokeText(text, x, y);
  g.fillStyle = color;
  g.fillText(text, x, y);
}

function sizeOf(face: CanvasImageSource): [number, number] {
  if (face instanceof HTMLImageElement) return [face.naturalWidth, face.naturalHeight];
  if (face instanceof HTMLCanvasElement) return [face.width, face.height];
  return [1, 1];
}

/** 얼굴이 가운데 오게 위쪽을 남겨 잘라 채운다. 도트 흉상은 또렷하게 키운다. */
function drawFace(
  g: Ctx,
  face: CanvasImageSource,
  x: number,
  y: number,
  w: number,
  h: number,
): void {
  const [fw, fh] = sizeOf(face);
  const cut = Math.min(fh, (fw * h) / w);
  g.imageSmoothingEnabled = fw >= w;
  g.drawImage(face, 0, 0, fw, cut, x, y, w, h);
}

const softened = new WeakMap<object, HTMLCanvasElement>();

/** 초상 양옆을 투명하게 풀어 띠 색에 스미게 한다. */
function softEdges(face: CanvasImageSource): HTMLCanvasElement {
  const hit = softened.get(face);
  if (hit !== undefined) return hit;
  const [canvas, g] = makeCanvas(480, 640);
  g.imageSmoothingEnabled = true;
  g.drawImage(face, 0, 0, 480, 640);
  g.globalCompositeOperation = "destination-in";
  const fill = g.createLinearGradient(0, 0, 480, 0);
  fill.addColorStop(0, "rgba(0,0,0,0)");
  fill.addColorStop(0.24, "#000");
  fill.addColorStop(0.76, "#000");
  fill.addColorStop(1, "rgba(0,0,0,0)");
  g.fillStyle = fill;
  g.fillRect(0, 0, 480, 640);
  softened.set(face, canvas);
  return canvas;
}
