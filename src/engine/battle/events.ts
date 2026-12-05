import type { BattleEvent } from "./types";

export function record(events: BattleEvent[] | undefined, event: BattleEvent): void {
  events?.push(event);
}
