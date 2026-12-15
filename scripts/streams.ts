// Welke livestreams kunnen in het kaartje spelen? Eén keer per dag per webcam nakijken (ruim honderd opvragingen), daarna uit de cache.
// Leest en herschrijft public/data/live.json: webcams met een bruikbare stream krijgen liveIn.
import { existsSync, readFileSync, writeFileSync, appendFileSync } from 'node:fs';
import { streamAdres, spelerDood, type LiveData } from '../lib/live.ts';

const LIVE = 'public/data/live.json', CACHE = '.streams.json';
const vandaag = new Date().toISOString().slice(0, 10);
const data = JSON.parse(readFileSync(LIVE, 'utf8')) as LiveData;
const V = 4; // ophogen als de keuring verandert: dan telt de cache van vandaag niet meer
let cache: { v?: number; dag: string; ok: Record<string, boolean> } = { dag: '', ok: {} };
try { if (existsSync(CACHE)) cache = JSON.parse(readFileSync(CACHE, 'utf8')); } catch { /* kapotte cache: opnieuw opbouwen */ }

const kop = { 'User-Agent': 'world-guard (github.com/unlucky89lj/world-guard)' };
let dood = 0;
// shortcut: met de hand gezien op 15 december 2026 (verwijderde camera bij rtsp.me, geblokkeerde speler bij seejh); de pagina zelf verraadt dat niet. Lijst nalopen bij een volgende telling.
const WEG = new Set(['1339248922', '1414268105']);
const live = data.cams.filter((c) => c.live && /^\d+$/.test(c.id));
const teDoen = cache.dag === vandaag && cache.v === V ? live.filter((c) => !(c.id in cache.ok)) : live;
for (const c of teDoen) {
  await new Promise((r) => setTimeout(r, 200)); // rustig aan bij Windy
  try {
    const pagina = `https://webcams.windy.com/webcams/stream/${c.id}`;
    const res = await fetch(pagina, { headers: kop, signal: AbortSignal.timeout(10_000) });
    if (!res.ok) continue; // mislukt het ophalen, dan blijft de stand van gisteren staan
    const adres = streamAdres(await res.text());
    cache.ok[c.id] = adres !== '' && !WEG.has(c.id);
    if (!cache.ok[c.id]) continue;
    try { // de speler van de eigenaar zelf: meldt die dat de camera weg of afgeschermd is?
      const sp = await fetch(adres, { headers: { ...kop, Referer: pagina }, signal: AbortSignal.timeout(10_000) });
      const u = new URL(adres), alias = /(^|\.)ipcamlive\.com$/i.test(u.hostname) ? u.searchParams.get('alias') : null;
      const staat = alias ? await fetch(`https://ipcamlive.com/player/getcamerastreamstate.php?alias=${encodeURIComponent(alias)}`, { headers: kop, signal: AbortSignal.timeout(10_000) }).then((r) => r.text()).catch(() => '') : '';
      if (spelerDood(adres, sp.status, await sp.text(), sp.headers.get('x-frame-options') ?? '', staat)) { cache.ok[c.id] = false; dood++; }
    } catch { if (spelerDood(adres, 0, '')) { cache.ok[c.id] = false; dood++; } } // onbereikbaar vanaf GitHub zegt niets over de browser
  } catch { /* idem */ }
}
if (teDoen.length) { cache.v = V; cache.dag = vandaag; writeFileSync(CACHE, JSON.stringify(cache)); }
for (const c of data.cams) if (c.live && cache.ok[c.id]) c.liveIn = true;
writeFileSync(LIVE, JSON.stringify(data));
console.log(`Livestreams: ${data.cams.filter((c) => c.liveIn).length} van ${live.length} kunnen in het kaartje spelen (${teDoen.length} nagekeken, ${dood} afgevallen omdat de speler geen beeld geeft)`);
if (process.env.GITHUB_OUTPUT && teDoen.length) appendFileSync(process.env.GITHUB_OUTPUT, 'ok=true\n');
