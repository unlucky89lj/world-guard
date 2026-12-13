// Haalt schepen en webcams op en schrijft public/data/live.json. Draait in GitHub Actions na fetch-feeds.
// De sleutels staan als GitHub-secrets (AISSTREAM_KEY, WINDY_KEY) en komen nooit in de browser.
// Mislukt er iets, dan gaat de build gewoon door: de kaart toont dan de foutmelding.
import { mkdir, writeFile } from 'node:fs/promises';
import { parseAis, parseWindy, type Cam, type LiveData, type Ship } from '../lib/live.ts';

const AIS_SECONDS = 45;

async function ships(key: string): Promise<Ship[]> {
  const seen = new Map<number, Ship>();
  await new Promise<void>((resolve, reject) => {
    const ws = new WebSocket('wss://stream.aisstream.io/v0/stream');
    const stop = setTimeout(() => { ws.close(); resolve(); }, AIS_SECONDS * 1000);
    ws.onopen = () => ws.send(JSON.stringify({ APIKey: key, BoundingBoxes: [[[-90, -180], [90, 180]]], FilterMessageTypes: ['PositionReport'] }));
    ws.onmessage = async (e) => {
      let msg;
      try { msg = JSON.parse(typeof e.data === 'string' ? e.data : await (e.data as Blob).text()); } catch { return; }
      if (msg.error) { clearTimeout(stop); ws.close(); reject(new Error(`aisstream: ${msg.error}`)); return; }
      const s = parseAis(msg);
      if (s) seen.set(s.id, s);
    };
    ws.onerror = () => { clearTimeout(stop); reject(new Error('aisstream: verbinding mislukt')); };
  });
  return [...seen.values()];
}

async function cams(key: string): Promise<Cam[]> {
  return camPages(key).catch((e) => { throw new Error(e.message?.startsWith('Windy') ? e.message : 'Windy: verbinding mislukt'); });
}

async function camPages(key: string): Promise<Cam[]> {
  const all: Cam[] = [];
  // shortcut: het gratis Windy-abonnement geeft maximaal 1000 webcams (offset tot 1000); meer kan alleen met een betaald abonnement
  for (let offset = 0; offset < 1000; offset += 50) {
    const res = await fetch(`https://api.windy.com/webcams/api/v3/webcams?limit=50&offset=${offset}&include=location,images,urls`,
      { headers: { 'x-windy-api-key': key }, signal: AbortSignal.timeout(10_000) });
    if (!res.ok) { if (all.length) break; throw new Error(`Windy: server gaf foutcode ${res.status}`); }
    const page = parseWindy(await res.json());
    if (!page.length) break;
    all.push(...page);
  }
  return all;
}

const body: LiveData = { ships: [], cams: [], errors: [], generatedAt: new Date().toISOString() };
const { AISSTREAM_KEY, WINDY_KEY } = process.env;
await Promise.all([
  AISSTREAM_KEY ? ships(AISSTREAM_KEY).then((s) => { body.ships = s; }, (e) => body.errors.push(e.message))
    : body.errors.push('Schepen: geen AISSTREAM_KEY ingesteld'),
  WINDY_KEY ? cams(WINDY_KEY).then((c) => { body.cams = c; }, (e) => body.errors.push(e.message))
    : body.errors.push('Webcams: geen WINDY_KEY ingesteld'),
]);
await mkdir('public/data', { recursive: true });
await writeFile('public/data/live.json', JSON.stringify(body));
console.log(`${body.ships.length} schepen, ${body.cams.length} webcams`);
for (const e of body.errors) console.warn('  ' + e);
