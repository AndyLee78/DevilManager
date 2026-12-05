import type { Side } from "@engine/battle/types";
import { bustLook, bustRaster } from "./bust";
import type { Raster } from "./raster";

/**
 * 초상 파일 목록. AI 초상(기획서 24.4절)이 들어오면 여기에 id → 파일 주소를 채운다.
 * 1단계에는 파일이 없으므로 비어 있다.
 */
const PORTRAIT_FILES: Readonly<Record<string, string>> = {};

export type Portrait = { kind: "file"; url: string } | { kind: "pixel"; raster: Raster };

const pixelCache = new Map<string, Raster>();

/** 초상 파일이 있으면 그것을, 없으면 픽셀 흉상을 돌려준다. */
export function portraitFor(id: string, side: Side): Portrait {
  const url = PORTRAIT_FILES[id];
  if (url !== undefined) return { kind: "file", url };
  const key = `${side}:${id}`;
  let raster = pixelCache.get(key);
  if (raster === undefined) {
    raster = bustRaster(bustLook(id, side));
    pixelCache.set(key, raster);
  }
  return { kind: "pixel", raster };
}
