import { Texture } from "pixi.js";

/**
 * Build a Texture owned by one Pixi Application.
 * Clones the canvas and skips Pixi's resource Cache so another screen's
 * `app.destroy` cannot invalidate this texture via a shared HTMLCanvasElement.
 */
export function textureFromCanvas(canvas: HTMLCanvasElement): Texture {
  const clone = document.createElement("canvas");
  clone.width = canvas.width;
  clone.height = canvas.height;
  const ctx = clone.getContext("2d");
  if (ctx === null) {
    throw new Error("2d context unavailable");
  }
  ctx.drawImage(canvas, 0, 0);
  const texture = Texture.from(clone, true);
  texture.source.scaleMode = "nearest";
  return texture;
}

/** Destroy textures and their sources (per-screen cleanup). */
export function destroyOwnedTextures(textures: Iterable<Texture>): void {
  for (const texture of textures) {
    if (!texture.destroyed) {
      texture.destroy(true);
    }
  }
}
