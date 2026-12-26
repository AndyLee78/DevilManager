import type { Coat } from "@render/art/flag";
import { campaignContent } from "./campaignStore";
import { placeName } from "./format";

/** 연합군(T115)의 나라 하나: 표시 이름과 소속색. 색만으로 가르지 않도록 늘 이름과 함께 쓴다. */
export interface Nation {
  id: string;
  name: string;
  coat: Coat;
}

export function nationsOf(ids: readonly string[]): Nation[] {
  const defs = new Map(campaignContent().kingdoms.map((k) => [k.id, k]));
  return ids.map((id) => ({ id, name: placeName(id), coat: defs.get(id)!.colors }));
}

export function coatsOf(nations: readonly Nation[]): Record<string, Coat> {
  return Object.fromEntries(nations.map((n) => [n.id, n.coat]));
}
