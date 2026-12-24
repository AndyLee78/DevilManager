import type { Side } from "@engine/battle/types";
import { bustLook, bustRaster } from "./bust";
import type { Raster } from "./raster";

/** 초상 그림 한 장. 결투의 큰 장수가 뿔과 머리 모양을 맞추려고 종족과 성별을 함께 받는다. */
export interface PortraitFile {
  url: string;
  horns: boolean;
  longHair: boolean;
}

/**
 * 초상 파일 목록: 전투 유닛의 장군 id → 그림. 캠페인 전투를 열 때 화면 쪽이 채운다
 * (기획서 24.3절의 배정 결과). 비어 있으면 모두 픽셀 흉상이다.
 */
let PORTRAIT_FILES: Readonly<Record<string, PortraitFile>> = {};

export function setPortraitFiles(files: Readonly<Record<string, PortraitFile>>): void {
  PORTRAIT_FILES = { ...files };
}

export type Portrait = ({ kind: "file" } & PortraitFile) | { kind: "pixel"; raster: Raster };

const pixelCache = new Map<string, Raster>();

/** 초상 파일이 있으면 그것을, 없으면 픽셀 흉상을 돌려준다. */
export function portraitFor(id: string, side: Side): Portrait {
  const file = PORTRAIT_FILES[id];
  if (file !== undefined) return { kind: "file", ...file };
  const key = `${side}:${id}`;
  let raster = pixelCache.get(key);
  if (raster === undefined) {
    raster = bustRaster(bustLook(id, side));
    pixelCache.set(key, raster);
  }
  return { kind: "pixel", raster };
}
