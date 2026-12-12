// Haalt alle feeds op en schrijft public/data/feeds.json. Draait in GitHub Actions vóór elke build.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { collect } from '../lib/sources.ts';
import type { FeedResponse } from '../lib/types.ts';

let body: FeedResponse;
if (process.env.FEEDS_FIXTURE === '1') {
  // Lokaal testen zonder internet: voorbeelddata met verse tijden
  body = JSON.parse(await readFile('fixtures/sample.json', 'utf8'));
  body.items.forEach((i, n) => { i.time = new Date(Date.now() - (n % 9) * 41 * 60_000).toISOString(); });
} else {
  const { items, sources } = await collect();
  // Alle bronnen mislukt: niet publiceren, dan blijft de vorige versie online staan
  if (!sources.some((s) => s.ok)) throw new Error('Geen enkele bron bereikbaar: ' + JSON.stringify(sources));
  body = { items, sources, generatedAt: '' };
}
body.generatedAt = new Date().toISOString();
await mkdir('public/data', { recursive: true });
await writeFile('public/data/feeds.json', JSON.stringify(body));
console.log(`${body.items.length} berichten, ${body.sources.filter((s) => s.ok).length}/${body.sources.length} bronnen`);
for (const s of body.sources) if (!s.ok) console.warn(`  ${s.name}: ${s.error}`);
