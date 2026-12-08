/**
 * 세이브 11 → 12(공주 초상)가 붙이는 칸을 지운다. 그 앞 단계의 마이그레이션 테스트가 「원래 칸은 그대로」를
 * 볼 때 쓴다(최신까지 올리면 공주 신상에 portraitId가 생긴다). raw(직렬화된 객체)를 직접 바꾸고 돌려준다.
 */

type Raw = Record<string, unknown>;

function isRecord(v: unknown): v is Raw {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function dropFromProfile(holder: unknown): void {
  if (isRecord(holder) && isRecord(holder.profile)) delete holder.profile.portraitId;
}

export function withoutPrincessPortraits(raw: Raw): Raw {
  if (Array.isArray(raw.family)) for (const m of raw.family) dropFromProfile(m);
  if (isRecord(raw.kingdoms)) {
    for (const k of Object.values(raw.kingdoms)) {
      if (isRecord(k) && Array.isArray(k.royals)) for (const r of k.royals) dropFromProfile(r);
    }
  }
  if (isRecord(raw.intel)) {
    for (const report of Object.values(raw.intel)) {
      const snap = isRecord(report) ? report.snapshot : undefined;
      if (isRecord(snap) && Array.isArray(snap.adultPrincesses)) {
        for (const p of snap.adultPrincesses) if (isRecord(p)) delete p.portraitId;
      }
    }
  }
  return raw;
}
