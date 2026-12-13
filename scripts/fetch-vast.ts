// Haalt zeekabels (OpenStreetMap via Overpass) en windparken op zee (EMODnet) op en schrijft public/data/vast.json.
// Draait hooguit één keer per week: GitHub Actions bewaart het bestand tussen de runs (zie deploy.yml).
import { appendFile, mkdir, writeFile } from 'node:fs/promises';
import { parseKabels, parseWindparken, type VastData } from '../lib/live.ts';

const OVERPASS = 'https://overpass-api.de/api/interpreter';
const QUERY = `[out:json][timeout:240];
(
  way["communication"="line"]["location"="underwater"];
  way["telecom"="line"]["location"="underwater"];
  way["submarine"="yes"]["communication"];
  way["power"="cable"]["location"="underwater"];
);
out tags geom;`;
const EMODNET = (laag: string) => `https://ows.emodnet-humanactivities.eu/wfs?service=WFS&version=1.1.0&request=GetFeature&typeName=${laag}&outputFormat=application/json`;
const MIN_SPAN = 0.1; // korte stukjes (rivierkruisingen) weglaten: alleen kabels van minstens ~10 km

async function kabels() {
  const r = await fetch(OVERPASS, { method: 'POST', body: new URLSearchParams({ data: QUERY }), headers: { 'User-Agent': 'world-guard (github.com/unlucky89lj/world-guard)' }, signal: AbortSignal.timeout(300_000) });
  if (!r.ok) throw new Error(`Zeekabels: OpenStreetMap gaf foutcode ${r.status}`);
  return parseKabels(await r.json()).filter((k) => {
    const la = k.lijn.map((p) => p[0]), lo = k.lijn.map((p) => p[1]);
    return Math.max(Math.max(...la) - Math.min(...la), Math.max(...lo) - Math.min(...lo)) >= MIN_SPAN;
  });
}

async function windparken() {
  for (const laag of ['emodnet:windfarmspoly', 'emodnet:windfarms']) { // eerst vlakken, anders punten
    const r = await fetch(EMODNET(laag), { signal: AbortSignal.timeout(60_000) }).catch(() => null);
    if (!r?.ok) continue;
    const list = parseWindparken(await r.json().catch(() => null));
    if (list.length) return list;
  }
  throw new Error('Windparken: EMODnet niet bereikbaar');
}

const body: VastData = { kabels: [], windparken: [], errors: [], generatedAt: new Date().toISOString() };
await Promise.all([
  kabels().then((k) => { body.kabels = k; }, (e) => body.errors.push(e.message?.startsWith('Zeekabels') ? e.message : 'Zeekabels: OpenStreetMap niet bereikbaar')),
  windparken().then((w) => { body.windparken = w; }, (e) => body.errors.push(e.message)),
]);
await mkdir('public/data', { recursive: true });
await writeFile('public/data/vast.json', JSON.stringify(body));
console.log(`${body.kabels.length} zeekabels, ${body.windparken.length} windparken`);
for (const e of body.errors) console.warn('  ' + e);
// Alleen bewaren voor de rest van de week als alles gelukt is; anders volgende run opnieuw proberen
if (process.env.GITHUB_OUTPUT) await appendFile(process.env.GITHUB_OUTPUT, `ok=${body.errors.length ? 'false' : 'true'}\n`);
