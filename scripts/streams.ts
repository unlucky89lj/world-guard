// Welke livestreams kunnen in het kaartje spelen? Eén keer per dag per webcam nakijken (ruim honderd opvragingen), daarna uit de cache.
// Leest en herschrijft public/data/live.json: webcams met een bruikbare stream krijgen liveIn.
import { existsSync, readFileSync, writeFileSync, appendFileSync } from 'node:fs';
import { streamInKader, type LiveData } from '../lib/live.ts';

const LIVE = 'public/data/live.json', CACHE = '.streams.json';
const vandaag = new Date().toISOString().slice(0, 10);
const data = JSON.parse(readFileSync(LIVE, 'utf8')) as LiveData;
let cache: { dag: string; ok: Record<string, boolean> } = { dag: '', ok: {} };
try { if (existsSync(CACHE)) cache = JSON.parse(readFileSync(CACHE, 'utf8')); } catch { /* kapotte cache: opnieuw opbouwen */ }

const live = data.cams.filter((c) => c.live && /^\d+$/.test(c.id));
const teDoen = cache.dag === vandaag ? live.filter((c) => !(c.id in cache.ok)) : live;
for (const c of teDoen) {
  try {
    const res = await fetch(`https://webcams.windy.com/webcams/stream/${c.id}`, { headers: { 'User-Agent': 'world-guard (github.com/unlucky89lj/world-guard)' }, signal: AbortSignal.timeout(10_000) });
    if (res.ok) cache.ok[c.id] = streamInKader(await res.text()); // mislukt het ophalen, dan blijft de stand van gisteren staan
  } catch { /* idem */ }
  await new Promise((r) => setTimeout(r, 200)); // rustig aan bij Windy
}
if (teDoen.length) { cache.dag = vandaag; writeFileSync(CACHE, JSON.stringify(cache)); }
for (const c of data.cams) if (c.live && cache.ok[c.id]) c.liveIn = true;
writeFileSync(LIVE, JSON.stringify(data));
console.log(`Livestreams: ${data.cams.filter((c) => c.liveIn).length} van ${live.length} kunnen in het kaartje spelen (${teDoen.length} nagekeken)`);
if (process.env.GITHUB_OUTPUT && teDoen.length) appendFileSync(process.env.GITHUB_OUTPUT, 'ok=true\n');
