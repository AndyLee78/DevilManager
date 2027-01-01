import { useEffect, useLayoutEffect, useReducer, useRef, useState, type ReactNode } from "react";
import { DUEL_BAR } from "@engine/battle/duel";
import type { Side, TroopId } from "@engine/battle/types";
import type { BackdropId } from "@render/art/backdrop";
import { coatOf, type Coat, type Coats } from "@render/art/flag";
import type { HeroLook } from "@render/art/hero";
import { portraitFor } from "@render/art/portrait";
import {
  duelAt,
  type BattleTimeline,
  type DuelCue,
  type UnitSnapshot,
} from "@render/battle/timeline";
import { prefersCalm } from "@render/calm";
import { DuelPainter, type DuelScene, type DuelText } from "./DuelPainter";
import { H, W, makeCanvas } from "./gfx";
import { fighterLook, readFaceColors, type FaceTraits, type FighterLook } from "./look";
import { duelTiming, outcomeAt } from "./plan";

interface Face {
  image: CanvasImageSource | null;
  traits: FaceTraits;
}

export interface DuelStageProps {
  timeline: BattleTimeline | null;
  timeMs: number;
  units: readonly UnitSnapshot[];
  backdrop: BackdropId;
  enemyCoat?: Coat;
  /** 연합군(T115): 나라 → 소속색. */
  coats?: Coats;
  /** 용사(T118): 부대 id → 생김새. */
  heroes?: Readonly<Record<string, HeroLook>>;
  screenShake: boolean;
  reduceFlash: boolean;
  /** 개입 창에서 칸을 고를 때는 전장을 가리지 않는다. */
  hidden: boolean;
  textFor: (cue: DuelCue) => DuelText;
  /** 장면 위에 얹는 단추. 결투가 보이는 동안만 나온다. */
  children?: ReactNode;
}

/** 초상을 불러와 머리와 살갗 색을 읽는다. */
async function loadFace(url: string): Promise<{ image: HTMLImageElement; colors: FaceTraits }> {
  const image = new Image();
  image.src = url;
  await image.decode();
  const [canvas, g] = makeCanvas(120, 160);
  g.imageSmoothingEnabled = true;
  g.drawImage(image, 0, 0, canvas.width, canvas.height);
  const { data } = g.getImageData(0, 0, canvas.width, canvas.height);
  return { image, colors: readFaceColors(data, canvas.width, canvas.height) };
}

/** 얼굴을 찾는 id. 장군이 이끌면 장군, 용사(T118)면 그 사람이다. */
function faceId(units: readonly UnitSnapshot[], id: string): string | undefined {
  const u = units.find((x) => x.id === id);
  return u?.hero === true ? id : u?.generalId;
}

/** 장면 위아래에 글을 적을 자리가 있나. 세로 전장(T166)이면 있다. */
export const roomForWords = (width: number, height: number): boolean =>
  height - (width * H) / W >= 120;

/**
 * 작은 장면의 글(T169). 그림 안에 적으면 함께 줄어들어 읽을 수 없으므로 장면의 위아래에 적는다.
 * 결과는 마지막 합이 끝난 뒤에 나온다.
 */
export function DuelWords({ cue, text, ms }: { cue: DuelCue; text: DuelText; ms: number }) {
  const timing = duelTiming(cue.exchanges.length, cue.general, cue.deceived !== undefined);
  return (
    <div className="duel-words">
      <div className="duel-words-who">
        <span className="gold">{text.place}</span>
        <div>
          <span>{text.a}</span>
          <span>{text.b}</span>
        </div>
      </div>
      <div className={`duel-words-end ${cue.result}`} role="status">
        {ms >= outcomeAt(timing) && text.outcome}
      </div>
    </div>
  );
}

/**
 * 겹침 결투의 큰 장면(T94, 기획서 24.1.3절). 전장 캔버스 위에 따로 얹은 캔버스에 그린다.
 * 시각과 시간표만 읽으므로 일시정지하면 그대로 멈추고, 같은 결투는 늘 같은 장면이다.
 */
export function DuelStage(props: DuelStageProps) {
  const { timeline, timeMs, units, backdrop, enemyCoat, coats, heroes, screenShake, reduceFlash } =
    props;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const painterRef = useRef<DuelPainter | null>(null);
  const facesRef = useRef(new Map<string, Face>());
  const [loaded, redraw] = useReducer((n: number) => n + 1, 0);
  const [outside, setOutside] = useState(false);
  const cue = duelAt(timeline, timeMs)?.cue;
  const visible = cue !== undefined && !props.hidden;
  const text = cue === undefined ? undefined : props.textFor(cue);

  // 이 시간표에 나올 장군의 얼굴을 미리 불러온다.
  useEffect(() => {
    let live = true;
    const faces = facesRef.current;
    for (const c of timeline?.cues ?? []) {
      if (c.kind !== "duel") continue;
      for (const side of ["a", "b"] as const) {
        const id = faceId(units, c[side]);
        if (id === undefined || faces.has(`${side}:${id}`)) continue;
        const key = `${side}:${id}`;
        const portrait = portraitFor(id, side);
        if (portrait.kind === "pixel") {
          faces.set(key, { image: portrait.raster.toCanvas(), traits: {} });
          continue;
        }
        const { horns, longHair } = portrait;
        faces.set(key, { image: null, traits: { horns, longHair } });
        void loadFace(portrait.url).then(
          ({ image, colors }) => {
            faces.set(key, { image, traits: { horns, longHair, ...colors } });
            if (live) redraw();
          },
          () => undefined,
        );
      }
    }
    return () => {
      live = false;
    };
  }, [timeline, units]);

  // 무대는 결투가 있는 전투에서만, 첫 결투가 시작되기 전에 그려 둔다.
  const hasDuel = timeline?.cues.some((c) => c.kind === "duel") ?? false;
  useEffect(() => {
    if (!hasDuel) return;
    painterRef.current ??= new DuelPainter(DUEL_BAR);
    painterRef.current.prepare(backdrop, enemyCoat);
  }, [hasDuel, backdrop, enemyCoat]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!hasDuel || canvas === null) return;
    const watch = new ResizeObserver(() => {
      // 숨어 있는 동안에는 크기가 0이다. 앞의 판단을 그대로 둔다.
      if (canvas.clientWidth > 0) {
        setOutside(roomForWords(canvas.clientWidth, canvas.clientHeight));
      }
    });
    watch.observe(canvas);
    return () => {
      watch.disconnect();
    };
  }, [hasDuel]);

  useLayoutEffect(() => {
    const g = canvasRef.current?.getContext("2d");
    const painter = painterRef.current;
    if (!visible || cue === undefined || text === undefined || !g || painter === null) return;
    const face = (side: Side): Face | undefined => {
      const id = faceId(units, cue[side]);
      return id === undefined ? undefined : facesRef.current.get(`${side}:${id}`);
    };
    const look = (side: Side): FighterLook => {
      const unit = units.find((u) => u.id === cue[side]);
      const traits = face(side)?.traits;
      const coat = side === "b" ? coatOf(unit?.origin, coats, enemyCoat) : undefined;
      const hero = heroes?.[cue[side]];
      return fighterLook({
        id: unit?.generalId ?? cue[side],
        side,
        troop: (unit?.troop ?? "shield") as TroopId,
        general: unit?.generalId !== undefined,
        ...(coat === undefined ? {} : { coat }),
        ...(hero === undefined ? {} : { hero }),
        ...(traits === undefined ? {} : { face: traits }),
      });
    };
    const scene: DuelScene = {
      facts: cue,
      looks: { a: look("a"), b: look("b") },
      faces: { a: face("a")?.image ?? null, b: face("b")?.image ?? null },
      text,
    };
    const where = { place: backdrop, ...(enemyCoat === undefined ? {} : { coat: enemyCoat }) };
    const calm = reduceFlash || prefersCalm();
    const options = { shake: screenShake && !calm, calm, words: !outside };
    painter.paint(g, scene, timeMs - cue.at, where, options);
    // text는 부를 때마다 새로 만들지만 내용은 cue가 정한다.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 위와 같은 까닭
  }, [
    visible,
    cue,
    timeMs,
    units,
    backdrop,
    enemyCoat,
    coats,
    heroes,
    screenShake,
    reduceFlash,
    loaded,
    outside,
  ]);

  if (!hasDuel) return null;
  return (
    <div className="duel-stage" hidden={!visible}>
      <canvas
        ref={canvasRef}
        width={W}
        height={H}
        role="img"
        aria-label={text === undefined ? undefined : `${text.title}: ${text.a}, ${text.b}`}
      />
      {outside && cue !== undefined && text !== undefined && (
        <DuelWords cue={cue} text={text} ms={timeMs - cue.at} />
      )}
      <div className="duel-skip">{props.children}</div>
    </div>
  );
}
