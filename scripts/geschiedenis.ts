// Bewaart elke run één meting (vliegtuigen, rampen) voor de grafieken over tijd; houdt een week vast.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { metingErbij, parseGeschiedenis, type Meting } from '../lib/live.ts';

const PAD = 'public/data/geschiedenis.json';
const lees = (p: string) => JSON.parse(readFileSync(p, 'utf8'));

let hist: Meting[] = [];
if (existsSync(PAD)) hist = parseGeschiedenis(lees(PAD)); // uit de cache van de vorige run
else if (process.env.SITE_URL) {
  // Cache kwijt: pak de laatst gepubliceerde versie, anders begint de grafiek opnieuw
  try { hist = parseGeschiedenis(await (await fetch(`${process.env.SITE_URL}/data/geschiedenis.json`, { signal: AbortSignal.timeout(15_000) })).json()); }
  catch (e) { console.warn('Geen eerdere geschiedenis gevonden:', (e as Error).message); }
}

const planes = lees('public/data/live.json').planes?.length ?? 0;
const rampen = (lees('public/data/feeds.json').items as { section: string; sev: string; lat?: number; lon?: number }[])
  .filter((i) => i.section === 'rampen' && i.lat != null && i.lon != null);
// Geen vliegtuigen betekent dat de bron haperde: dan geen meting, anders krijgt de grafiek een valse dip
if (planes > 0) hist = metingErbij(hist, [Date.now(), planes, rampen.length, rampen.filter((i) => i.sev === 'k').length]);
writeFileSync(PAD, JSON.stringify(hist));
console.log(`Geschiedenis: ${hist.length} metingen`);
