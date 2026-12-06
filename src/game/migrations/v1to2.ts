import type { Content } from "@content/schema";
import type { Row } from "@engine/battle/types";
import { INITIAL_LORD } from "../newGame";
import { generalFromAbility } from "../units";

/**
 * 세이브 1 → 2(3단계 T27, 데이터 명세 9.4).
 * - 장군: 「능력 하나」 형식을 8능력 형식으로 바꾼다. 플레이어, 왕국, 등급 4 리포트의 장군 모두.
 * - 새 필드: 군주(레벨 1, 경험 0, 잔불, 위협도 0), 공사 없음, 영지 없음.
 * 이미 바뀐 칸은 건드리지 않으므로 두 번 적용해도 결과가 같다.
 */

type Raw = Record<string, unknown>;

function isRecord(v: unknown): v is Raw {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function convertGeneral(g: unknown, content: Content): unknown {
  if (!isRecord(g) || typeof g.ability !== "number" || "stats" in g) {
    return g;
  }
  return generalFromAbility(
    {
      id: g.id as string,
      name: g.name as string,
      ability: g.ability,
      naturalRow: g.naturalRow as Row,
    },
    content,
  );
}

function convertGenerals(list: unknown, content: Content): unknown {
  return Array.isArray(list) ? list.map((g) => convertGeneral(g, content)) : list;
}

function mapValues(rec: unknown, f: (v: Raw) => Raw): unknown {
  if (!isRecord(rec)) return rec;
  return Object.fromEntries(Object.entries(rec).map(([k, v]) => [k, isRecord(v) ? f(v) : v]));
}

export function migrateV1toV2(raw: Raw, content: Content): Raw {
  const player = isRecord(raw.player)
    ? { ...raw.player, generals: convertGenerals(raw.player.generals, content) }
    : raw.player;
  const kingdoms = mapValues(raw.kingdoms, (k) => ({
    ...k,
    generals: convertGenerals(k.generals, content),
  }));
  const intel = mapValues(raw.intel, (r) => {
    const snap = r.snapshot;
    if (!isRecord(snap) || !isRecord(snap.exact)) return r;
    return {
      ...r,
      snapshot: {
        ...snap,
        exact: { ...snap.exact, generals: convertGenerals(snap.exact.generals, content) },
      },
    };
  });
  return {
    ...raw,
    player,
    kingdoms,
    intel,
    lord: raw.lord ?? { ...INITIAL_LORD },
    construction: raw.construction ?? null,
    territories: raw.territories ?? {},
  };
}
