/**
 * 초상 원본(art/portraits)에서 게임용 작은 그림과 목록을 만든다.
 *
 *   pnpm portraits
 *
 * - 검수를 통과한 파일(rating.pass === true)만 넣는다(기획서 24.3절 1번).
 * - 게임 표시 크기는 240×320(초상 지침 3절). WebP로 public/portraits/{id}.webp에 쓴다.
 * - 목록은 src/content/data/portraits.json. 배정 규칙이 읽는 태그만 담는다.
 * - 화면에 쓰는 풀만 만든다. 공주는 성년 공주의 신상과 가문에, 왕자는 성년 왕자의 신상과
 *   왕자 장군에 쓴다(T144). 이용 조건을 확인하지 않은 Gemini 왕자는 뺀다. 용사는 campaign.json heroRaid의 파티가 쓰는 것만 넣는다(T118).
 */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";

const SRC = "art/portraits";
const OUT = "public/portraits";
const MANIFEST = "src/content/data/portraits.json";
const POOLS = ["general", "demon", "princess", "prince", "hero"] as const;
const WIDTH = 240;
const HEIGHT = 320;
const QUALITY = 82;

const CAMPAIGN = "src/content/data/campaign.json";

interface Tags {
  id: string;
  pool: string;
  sex: "m" | "f";
  ageBand: string;
  culture: string[];
  race: string;
  role?: string;
  rating?: { pass?: boolean };
  source?: { tool?: string };
}

async function main(): Promise<void> {
  mkdirSync(OUT, { recursive: true });
  const entries: Omit<Tags, "rating" | "source">[] = [];
  let skipped = 0;
  let unused = 0;
  let held = 0;
  const campaign = JSON.parse(readFileSync(CAMPAIGN, "utf8")) as {
    heroRaid: { parties: { members: { portrait: string }[] }[] };
  };
  const heroes = new Set(
    campaign.heroRaid.parties.flatMap((p) => p.members.map((m) => m.portrait)),
  );
  for (const pool of POOLS) {
    const dir = join(SRC, pool);
    const files = readdirSync(dir)
      .filter((f) => f.endsWith(".json"))
      .sort();
    for (const file of files) {
      const tags = JSON.parse(readFileSync(join(dir, file), "utf8")) as Tags;
      if (pool === "hero" && !heroes.has(tags.id)) {
        unused += 1;
        continue;
      }
      // 게임에 넣기 전인 그림은 이용 조건을 확인한 도구의 것만 쓴다(AI 표기 자료).
      if (pool === "prince" && tags.source?.tool === "gemini-web") {
        held += 1;
        continue;
      }
      if (tags.rating?.pass !== true) {
        skipped += 1;
        continue;
      }
      await sharp(join(dir, `${tags.id}.webp`))
        .resize(WIDTH, HEIGHT, { fit: "cover", position: "top" })
        .webp({ quality: QUALITY })
        .toFile(join(OUT, `${tags.id}.webp`));
      entries.push({
        id: tags.id,
        pool: tags.pool,
        sex: tags.sex,
        ageBand: tags.ageBand,
        culture: tags.culture,
        race: tags.race,
        ...(tags.role === undefined ? {} : { role: tags.role }),
      });
    }
  }
  writeFileSync(MANIFEST, `${JSON.stringify(entries, null, 2)}\n`);
  console.log(
    `portraits: ${entries.length} written, ${skipped} skipped (not passed), ${unused} unused heroes, ${held} held (terms not checked)`,
  );
}

await main();
