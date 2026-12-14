// Haalt zeekabels (OpenStreetMap via Overpass) en windparken op zee (EMODnet) op en schrijft public/data/vast.json.
// Draait hooguit één keer per week: GitHub Actions bewaart het bestand tussen de runs (zie deploy.yml).
import { appendFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { parseKabels, parseWindparken, type VastData } from '../lib/live.ts';

// Meerdere openbare Overpass-servers: de eerste die antwoordt wint
const OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];
// In vier kleinere opvragen: één grote wereldwijde opvraag gaf foutcode 502
const FILTERS = ['["communication"="line"]["location"="underwater"]', '["telecom"="line"]["location"="underwater"]', '["submarine"="yes"]["communication"]', '["power"="cable"]["location"="underwater"]'];
const EMODNET = (laag: string) => `https://ows.emodnet-humanactivities.eu/wfs?service=WFS&version=1.1.0&request=GetFeature&typeName=${laag}&outputFormat=application/json`;
const MIN_SPAN = 0.1; // korte stukjes (rivierkruisingen) weglaten: alleen kabels van minstens ~10 km

async function overpass(filter: string): Promise<any[]> {
  let fout = '';
  for (const url of OVERPASS) {
    try {
      const r = await fetch(url, { method: 'POST', body: new URLSearchParams({ data: `[out:json][timeout:120];way${filter};out tags geom;` }),
        headers: { 'User-Agent': 'world-guard (github.com/unlucky89lj/world-guard)' }, signal: AbortSignal.timeout(150_000) });
      if (r.ok) return (await r.json()).elements ?? [];
      fout = `foutcode ${r.status}`;
    } catch { fout = 'niet bereikbaar'; }
  }
  throw new Error(`Zeekabels: OpenStreetMap ${fout}`);
}

async function kabels() {
  const ways = new Map<number, any>(); // een kabel kan aan meer filters voldoen
  for (const f of FILTERS) for (const w of await overpass(f)) ways.set(w.id, w);
  return parseKabels({ elements: [...ways.values()] }).filter((k) => {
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
// De stand van vorige week (uit de cache): lukt ophalen niet, dan blijft die staan in plaats van een lege laag
const oud: Partial<VastData> = await readFile('public/data/vast.json', 'utf8').then(JSON.parse).catch(() => ({}));
let mislukt = false;
const terugval = (deel: 'kabels' | 'windparken', melding: string) => {
  mislukt = true;
  if (Array.isArray(oud[deel]) && oud[deel]!.length) (body[deel] as unknown[]) = oud[deel]!;
  else body.errors.push(melding);
};
await Promise.all([
  kabels().then((k) => { body.kabels = k; }, (e) => terugval('kabels', e.message?.startsWith('Zeekabels') ? e.message : 'Zeekabels: OpenStreetMap niet bereikbaar')),
  windparken().then((w) => { body.windparken = w; }, (e) => terugval('windparken', e.message)),
]);
await mkdir('public/data', { recursive: true });
await writeFile('public/data/vast.json', JSON.stringify(body));
console.log(`${body.kabels.length} zeekabels, ${body.windparken.length} windparken${mislukt ? ' (deels de stand van vorige keer)' : ''}`);
for (const e of body.errors) console.warn('  ' + e);
// Alleen bewaren voor de rest van de week als alles gelukt is; anders volgende run opnieuw proberen
if (process.env.GITHUB_OUTPUT) await appendFile(process.env.GITHUB_OUTPUT, `ok=${mislukt ? 'false' : 'true'}\n`);
