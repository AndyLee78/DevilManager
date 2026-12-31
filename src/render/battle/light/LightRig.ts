import { Container, Sprite, type Texture } from "pixi.js";
import type { BackdropId } from "@render/art/backdrop";
import { WIDE, type BoardLayout } from "@render/layout";
import { textureFromCanvas } from "@render/textureFromCanvas";
import { fogCanvas, glowCanvas, litBackdrop, litFront } from "./bake";
import type { Glow } from "./glows";

const FOG_H = 130;
const FOG_Y = 10;
/** 안개가 화면 너비를 한 번 지나는 시간(ms). */
const FOG_MS = 60000;
const FOG_ALPHA = 0.16;

/** 전장의 빛 층들. ground는 부대 아래, air와 front는 부대 위, 막대와 숫자 아래에 놓는다. */
export class LightRig {
  readonly backdrop = new Sprite();
  readonly ground = new Container();
  readonly air = new Container();
  readonly front = new Container();
  private readonly cover = new Sprite();
  private readonly fog = [new Sprite(), new Sprite()] as const;

  private layout: BoardLayout = WIDE;

  /** 텍스처는 화면이 갖고 화면이 버린다. */
  constructor(private readonly textures: Map<string, Texture>) {
    // 두 배 크기로 구운 그림을 논리 크기로 놓는다.
    this.backdrop.scale.set(0.5);
    this.cover.scale.set(0.5);
    for (const sheet of this.fog) {
      sheet.blendMode = "add";
      sheet.alpha = FOG_ALPHA;
      sheet.y = FOG_Y;
    }
    this.front.addChild(...this.fog, this.cover);
  }

  setPlace(place: BackdropId, layout: BoardLayout = WIDE): void {
    this.layout = layout;
    const at = `${layout.id}:${place}`;
    this.backdrop.texture = this.texture(`light:back:${at}`, () => litBackdrop(place, layout));
    this.cover.texture = this.texture(`light:front:${at}`, () => litFront(place, layout));
    const fog = this.texture(`light:fog:${at}`, () => fogCanvas(place, layout.w, FOG_H), true);
    for (const sheet of this.fog) sheet.texture = fog;
  }

  paint(glows: readonly Glow[], now: number, calm: boolean): void {
    this.lay(
      this.ground,
      glows.filter((g) => g.layer === "ground"),
    );
    this.lay(
      this.air,
      glows.filter((g) => g.layer === "air"),
    );
    const drift = calm ? 0 : ((now % FOG_MS) / FOG_MS) * this.layout.w;
    this.fog[0].x = -drift;
    this.fog[1].x = this.layout.w - drift;
  }

  /** 빛마다 스프라이트 하나. 남는 것은 숨겨 두고 다시 쓴다. */
  private lay(layer: Container, glows: readonly Glow[]): void {
    while (layer.children.length < glows.length) {
      const sprite = new Sprite(this.texture("light:glow", glowCanvas, true));
      sprite.anchor.set(0.5);
      sprite.blendMode = "add";
      layer.addChild(sprite);
    }
    layer.children.forEach((child, i) => {
      const g = glows[i];
      const sprite = child as Sprite;
      sprite.visible = g !== undefined;
      if (g === undefined) return;
      sprite.position.set(g.x, g.y);
      sprite.width = g.r * 2;
      sprite.height = g.r * 2 * g.squash;
      sprite.tint = g.color;
      sprite.alpha = Math.min(1, g.alpha);
    });
  }

  private texture(key: string, bake: () => HTMLCanvasElement, soft = false): Texture {
    let texture = this.textures.get(key);
    if (texture === undefined) {
      texture = textureFromCanvas(bake());
      if (soft) texture.source.scaleMode = "linear";
      this.textures.set(key, texture);
    }
    return texture;
  }
}

export const STAGE_RESOLUTION = 2;

/** 두 배로 그린 전장을 두 배보다 작게 줄여 보일 때는 부드럽게 줄인다. 도트가 군데군데 빠지지 않는다. */
export function canvasScaling(scale: number, pixelRatio: number): "auto" | "pixelated" {
  return scale * pixelRatio < STAGE_RESOLUTION ? "auto" : "pixelated";
}
