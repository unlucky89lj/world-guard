// Haalt rond bekende storingsgebieden de nauwkeurigheid van vliegtuigen op (adsb.lol) en schrijft public/data/gps.json.
// Eén keer per uur (zie deploy.yml); de API is open en gratis, we blijven rustig met 1 aanvraag per 1,2 seconde.
import { appendFile, mkdir, writeFile } from 'node:fs/promises';
import { gpsCellen, type GpsData } from '../lib/gps.ts';

const GEBIEDEN: [string, number, number][] = [ // straal 250 zeemijl rond het punt
  ['Baltische Zee', 56, 20], ['Finland', 60.5, 25], ['Zwarte Zee', 44, 33], ['Oekraïne', 49, 32], ['Kaukasus', 41, 45],
  ['Oostelijke Middellandse Zee', 34.5, 34.5], ['Irak en Iran', 33, 46], ['Perzische Golf', 26, 52], ['Rode Zee', 18, 40], ['Noord-India en Pakistan', 30, 74], ['Myanmar', 20, 96],
];
const ac: unknown[] = [], errors: string[] = [];
let gelukt = 0;
for (const [naam, lat, lon] of GEBIEDEN) {
  for (let poging = 1; poging <= 3; poging++) { // twee herhalingen met langere pauze: een verbindingsfout of 429 (te veel verzoeken) is meestal van voorbijgaande aard
    try {
      const r = await fetch(`https://api.adsb.lol/v2/point/${lat}/${lon}/250`, { headers: { 'User-Agent': 'world-guard (github.com/unlucky89lj/world-guard)' }, signal: AbortSignal.timeout(20_000) });
      if (!r.ok) throw new Error(`foutcode ${r.status}`);
      const j = (await r.json()) as { ac?: unknown[] };
      ac.push(...(j.ac ?? []));
      gelukt++;
      console.log(`${naam}: ${j.ac?.length ?? 0} vliegtuigen`);
      break;
    } catch (e) {
      if (poging === 3) errors.push(`GPS-storing: ${naam} niet opgehaald (${(e as Error).message})`);
      else await new Promise((s) => setTimeout(s, poging * 5000));
    }
  }
  await new Promise((s) => setTimeout(s, 2000));
}
const body: GpsData = { cellen: gpsCellen(ac), errors, generatedAt: new Date().toISOString() };
console.log(`${body.cellen.length} vakken, ${body.cellen.filter((c) => c.slecht / c.n > 0.02).length} met meer dan 2% slecht`);
for (const c of body.cellen.filter((c) => c.slecht / c.n > 0.02)) console.log(`  vak ${c.lat}N ${c.lon}O: ${c.slecht} van ${c.n} slecht`);
for (const e of errors) console.warn('  ' + e);
if (gelukt) { await mkdir('public/data', { recursive: true }); await writeFile('public/data/gps.json', JSON.stringify(body)); } // alles mislukt: het bestand van het vorige uur blijft staan
if (process.env.GITHUB_OUTPUT) await appendFile(process.env.GITHUB_OUTPUT, `ok=${gelukt ? 'true' : 'false'}\n`);
