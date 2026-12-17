// Haalt rond bekende storingsgebieden de nauwkeurigheid van vliegtuigen op (adsb.lol) en schrijft public/data/gps.json.
// Eén keer per uur (zie deploy.yml); de API is open en gratis, we blijven rustig met 1 aanvraag per 2 seconden.
import { appendFile, mkdir, writeFile } from 'node:fs/promises';
import { readFile } from 'node:fs/promises';
import { GEBIEDEN, VENSTER_UREN, gpsCellen, telOp, type GpsData, type GpsUur } from '../lib/gps.ts';

const ac: unknown[] = [], errors: string[] = [];
let gelukt = 0;
const einde = Date.now() + 150_000; // alles samen hoogstens 2,5 minuten: dit draait in de bouwstap van de site
for (const [naam, lat, lon] of GEBIEDEN) {
  for (let poging = 1, wacht = 0; poging <= 3; poging++) { // twee herhalingen met langere pauze: een verbindingsfout of 429 (te veel verzoeken) is meestal van voorbijgaande aard
    if (Date.now() > einde) { errors.push(`GPS-storing: ${naam} niet opgehaald (tijdslimiet)`); break; }
    wacht = 0; // alleen de pauze van de laatste mislukte poging telt
    try {
      const r = await fetch(`https://api.adsb.lol/v2/point/${lat}/${lon}/250`, { headers: { 'User-Agent': 'world-guard (github.com/unlucky89lj/world-guard)' }, signal: AbortSignal.timeout(20_000) });
      if (!r.ok) { wacht = Math.min(Number(r.headers.get('retry-after')) * 1000, 20_000) || 0; throw new Error(`foutcode ${r.status}`); } // bij 429 vraagt de server zelf om een pauze
      const j = (await r.json()) as { ac?: unknown[] };
      ac.push(...(j.ac ?? []));
      gelukt++;
      console.log(`${naam}: ${j.ac?.length ?? 0} vliegtuigen${poging > 1 ? ` (gelukt bij poging ${poging})` : ''}`);
      break;
    } catch (e) {
      if (poging === 3) errors.push(`GPS-storing: ${naam} niet opgehaald (${(e as Error).message})`);
      else { const pauze = wacht || poging * 5000; console.warn(`${naam}: poging ${poging} mislukt (${(e as Error).message}), nieuwe poging over ${pauze / 1000} s`); await new Promise((s) => setTimeout(s, pauze)); }
    }
  }
  await new Promise((s) => setTimeout(s, 2000));
}
// Het bestand van de vorige keer (uit de cache teruggezet) bevat de uren die we erbij optellen.
let eerder: GpsUur[] = [];
try { eerder = (JSON.parse(await readFile('public/data/gps.json', 'utf8')) as GpsData).uren ?? []; } catch { /* nog geen vorig bestand */ }
const nu = new Date();
const uren = [...eerder.filter((u) => nu.getTime() - Date.parse(u.t) < VENSTER_UREN * 3_600_000 && nu.getTime() - Date.parse(u.t) > 1_800_000), { t: nu.toISOString(), cellen: gpsCellen(ac) }]; // een opvraging jonger dan een half uur wordt vervangen
const body: GpsData = { cellen: telOp(uren, nu.getTime()), errors, generatedAt: nu.toISOString(), uren };
console.log(`${uren.length} uren bewaard, ${body.cellen.length} vakken, ${body.cellen.filter((c) => c.slecht / c.n > 0.02).length} met meer dan 2% slecht`);
for (const c of body.cellen.filter((c) => c.slecht / c.n > 0.02)) console.log(`  vak ${c.lat}N ${c.lon}O: ${c.slecht} van ${c.n} slecht`);
for (const e of errors) console.warn('  ' + e);
if (gelukt) { await mkdir('public/data', { recursive: true }); await writeFile('public/data/gps.json', JSON.stringify(body)); } // alles mislukt: het bestand van het vorige uur blijft staan
if (process.env.GITHUB_OUTPUT) await appendFile(process.env.GITHUB_OUTPUT, `ok=${gelukt ? 'true' : 'false'}\n`);
