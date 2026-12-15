// Bosbranden komen van GDACS met alleen een land en een coördinaat. Dit script zoekt er het gebied bij (provincie of streek)
// via OpenStreetMap Nominatim en zet dat in public/data/feeds.json. Draait in GitHub Actions na fetch-feeds.
// Nominatim vraagt om weinig verzoeken: daarom een cache (.plaatsen.json), hooguit één verzoek per seconde en hooguit 12 nieuwe plekken per keer.
import { readFile, writeFile, appendFile } from 'node:fs/promises';
import { gebiedUit } from '../lib/parse.ts';
import type { FeedResponse } from '../lib/types.ts';

const CACHE = '.plaatsen.json', MAX = 12;
const body = JSON.parse(await readFile('public/data/feeds.json', 'utf8')) as FeedResponse;
let cache: Record<string, string> = {};
try { cache = JSON.parse(await readFile(CACHE, 'utf8')); } catch { /* eerste keer */ }

let nieuw = 0, mislukt = 0;
for (const i of body.items) {
  if (i.kind !== 'bosbrand' || i.lat == null || i.lon == null) continue;
  const sleutel = `${i.lat.toFixed(1)},${i.lon.toFixed(1)}`; // ruim 10 km: dezelfde brand houdt dezelfde sleutel
  if (!(sleutel in cache) && nieuw < MAX) {
    try {
      if (nieuw + mislukt > 0) await new Promise((r) => setTimeout(r, 1100));
      const res = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=8&accept-language=nl&lat=${i.lat}&lon=${i.lon}`,
        { headers: { 'User-Agent': 'world-guard (github.com/unlucky89lj/world-guard)' }, signal: AbortSignal.timeout(10_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      cache[sleutel] = gebiedUit((await res.json()).address ?? {});
      nieuw++;
    } catch (e) { mislukt++; console.warn(`Gebied opzoeken mislukt voor ${sleutel}: ${String(e).slice(0, 80)}`); }
  }
  const gebied = cache[sleutel]?.replace(/\s*[\u0600-\u06FF]+/g, ''); // sommige namen komen dubbel, ook in Arabisch schrift: alleen de Latijnse vorm tonen
  if (!gebied) continue; // onbekend of mislukt: de melding blijft zoals GDACS hem gaf
  const land = i.place ?? '';
  i.place = land && !gebied.includes(land) ? `${gebied}, ${land}` : gebied;
  if (i.titleNl && land && i.titleNl.endsWith(land)) i.titleNl = i.titleNl.slice(0, -land.length) + i.place;
  (i.details ??= []).push(['Gebied', gebied]);
}
await writeFile('public/data/feeds.json', JSON.stringify(body));
if (nieuw) await writeFile(CACHE, JSON.stringify(cache));
console.log(`Bosbranden: ${body.items.filter((i) => i.kind === 'bosbrand').length} meldingen, ${nieuw} gebieden opgezocht, ${mislukt} mislukt. ${body.items.filter((i) => i.kind === 'bosbrand').map((i) => i.place).join(' | ')}`);
if (nieuw && process.env.GITHUB_OUTPUT) await appendFile(process.env.GITHUB_OUTPUT, 'ok=true\n');
