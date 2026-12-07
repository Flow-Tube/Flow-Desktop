// Writes src-tauri/src/titles/anime_map.tsv, the bundled TVDB season -> AniList entry map that
// Movies & TV uses to number anime episodes per cour (host-api-gaps G17). Run it before a release
// to pick up new seasons. Data: Kometa-Team/Anime-IDs (MIT).
// Usage: node scripts/generate-anime-map.mjs
import { writeFileSync } from "node:fs";

const SOURCE = "https://raw.githubusercontent.com/Kometa-Team/Anime-IDs/master/anime_ids.json";
const OUTPUT = "src-tauri/src/titles/anime_map.tsv";

const response = await fetch(SOURCE);
if (!response.ok) throw new Error(`Anime-IDs answered ${response.status}`);
const entries = Object.values(await response.json());

const whole = (value) => (Number.isSafeInteger(value) && value >= 0 ? value : null);
const rows = entries
  .map((e) => [whole(e.tvdb_id), whole(e.tvdb_season), whole(e.tvdb_epoffset) ?? 0, whole(e.anilist_id)])
  .filter(([tvdb, season, , anilist]) => tvdb && season !== null && anilist)
  .sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2] || a[3] - b[3]);
const unique = rows.filter((row, i) => i === 0 || row.join() !== rows[i - 1].join());

const header = [
  "# TVDB show, TVDB season, episodes before this entry in that season, AniList id.",
  "# From Kometa-Team/Anime-IDs (MIT, Copyright (c) 2026 meisnate12).",
  "# Regenerate with: node scripts/generate-anime-map.mjs",
];
writeFileSync(OUTPUT, `${[...header, ...unique.map((row) => row.join("\t"))].join("\n")}\n`);
console.log(`${unique.length} rows written to ${OUTPUT}`);
