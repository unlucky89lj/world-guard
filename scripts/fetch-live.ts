// Haalt vliegtuigen, schepen en webcams op en schrijft public/data/live.json. Draait in GitHub Actions na fetch-feeds.
// De sleutels staan als GitHub-secrets (OPENSKY_CLIENT_ID/SECRET, AISSTREAM_KEY, WINDY_KEY) en komen nooit in de browser.
// Mislukt er iets, dan gaat de build gewoon door: de kaart toont dan de foutmelding.
import { mkdir, writeFile } from 'node:fs/promises';
import { isPrive, parseAis, parseDigitraffic, parseOpenSky, parseOpenWaters, parseFinseCameras, parseLondenseCameras, parseRoute, parseVerkeerscameras, parseWindy, topVluchten, type Cam, type LiveData, type Plane, type Ship } from '../lib/live.ts';

const OPENSKY_TOKEN = 'https://auth.opensky-network.org/auth/realms/opensky-network/protocol/openid-connect/token';

// Hele wereld in één opvraging (4 credits). Met gratis account 4000 credits per dag, anoniem 400 (dan raakt het na ~16 uur op).
async function planes(id?: string, secret?: string): Promise<Plane[]> {
  // Het hele credentials.json mag ook als OPENSKY_CLIENT_SECRET geplakt worden: dan geen knip- en plakfouten
  if (secret?.startsWith('{')) {
    try { const j = JSON.parse(secret); id = j.clientId ?? j.client_id ?? id; secret = j.clientSecret ?? j.client_secret; }
    catch { throw new Error('Vliegtuigen: OPENSKY_CLIENT_SECRET lijkt op credentials.json maar is onvolledig geplakt'); }
  }
  const headers: Record<string, string> = {};
  if (id && secret) {
    const t = await fetch(OPENSKY_TOKEN, { method: 'POST', signal: AbortSignal.timeout(10_000),
      body: new URLSearchParams({ grant_type: 'client_credentials', client_id: id, client_secret: secret }) });
    if (!t.ok) {
      // Keycloak legt in error/error_description uit waarom (geen geheimen in het antwoord)
      const why = await t.json().then((j) => [j.error, j.error_description].filter(Boolean).join(': '), () => '');
      throw new Error(`Vliegtuigen: inloggen bij OpenSky mislukt (foutcode ${t.status}${why ? ', OpenSky zegt: ' + why.slice(0, 120) : ''}), controleer OPENSKY_CLIENT_ID en OPENSKY_CLIENT_SECRET in GitHub`);
    }
    headers.Authorization = `Bearer ${(await t.json()).access_token}`;
  }
  const r = await fetch('https://opensky-network.org/api/states/all', { headers, signal: AbortSignal.timeout(30_000) });
  if (r.status === 429) throw new Error('Vliegtuigen: OpenSky-tegoed voor vandaag op');
  if (!r.ok) throw new Error(`Vliegtuigen: OpenSky gaf foutcode ${r.status}`);
  return parseOpenSky(await r.json());
}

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
      if (msg.error) { clearTimeout(stop); ws.close(); reject(new Error(`Schepen: aisstream meldt ${msg.error}`)); return; }
      const s = parseAis(msg);
      if (s) seen.set(s.id, s);
    };
    ws.onerror = () => { clearTimeout(stop); reject(new Error('Schepen: verbinding met aisstream mislukt')); };
  });
  return [...seen.values()];
}

/** Schepen op de Oostzee uit de open gegevens van Fintraffic: gratis, zonder sleutel. */
async function oostzee(): Promise<Ship[]> {
  const haal = async (pad: string) => {
    // Fintraffic vraagt om je als toepassing bekend te maken
    const r = await fetch(`https://meri.digitraffic.fi/api/ais/v1/${pad}`, { headers: { 'Digitraffic-User': 'unlucky89lj/world-guard', 'Accept-Encoding': 'gzip' }, signal: AbortSignal.timeout(20_000) });
    if (!r.ok) throw new Error(`Schepen: Digitraffic antwoordt met ${r.status}`);
    return r.json();
  };
  const [posities, namen] = await Promise.all([haal('locations'), haal('vessels').catch(() => [])]); // zonder namen tonen we het nummer
  const uit = parseDigitraffic(posities, namen, Date.now());
  console.log(`Oostzee: ${uit.length} schepen, waarvan ${uit.filter((x) => x.jacht).length} jachten`);
  return uit;
}

// Alleen varende schepen (vanaf een halve knoop): met alles wat stilligt erbij waren het er ruim 33.000 en werd de kaart te zwaar
const VAART = 0.5;
// Gebieden van 10 bij 10 graden: zonder account mag één vraag hooguit 100 vierkante graden beslaan, en 20 vragen per minuut
const GEBIEDEN: [naam: string, minLat: number, minLon: number][] = [
  ['Noordzee west en Kanaal', 50, -6], ['Noordzee oost, Nederland en Denemarken', 50, 4], ['Golf van Biskaje', 40, -10], ['Straat van Gibraltar', 30, -10],
  ['Middellandse Zee west', 36, 0], ['Adriatische Zee', 36, 10], ['Egeïsche Zee', 30, 20], ['Noorse kust', 58, 4], ['Noord-Noorwegen', 62, 10],
  ['Noordoostkust VS', 36, -77], ['Golf van Mexico', 24, -98], ['Californië', 32, -123], ['Seattle en Vancouver', 44, -128],
  ['Singapore', 0, 100], ['Shanghai en Korea', 30, 120], ['Japan', 30, 130],
];

/** Schepen uit Open Waters: open overheidsbronnen en ontvangers van vrijwilligers, gratis voor eigen gebruik en zonder account. */
async function openWaters(): Promise<Ship[]> {
  const alle: Ship[] = [], telling: string[] = [];
  for (const [naam, lat, lon] of GEBIEDEN) {
    try {
      // De dienst vraagt om een User-Agent met de naam van de toepassing en een contact
      const r = await fetch(`https://ais.openwaters.io/v1/vessels?bbox=${lat},${lon},${lat + 10},${lon + 10}&max_age=30m&min_sog=${VAART}`,
        { headers: { 'User-Agent': 'world-guard/1.0 (https://github.com/unlucky89lj/world-guard)' }, signal: AbortSignal.timeout(15_000) });
      if (!r.ok) throw new Error(String(r.status));
      const json = await r.json();
      if (!telling.length && json?.attribution) console.log('Open Waters bronvermelding: ' + JSON.stringify(json.attribution).slice(0, 600));
      const s = parseOpenWaters(json);
      alle.push(...s); telling.push(`${naam} ${s.length}`);
    } catch (e) { telling.push(`${naam} mislukt (${(e as Error).message})`); }
    await new Promise((klaar) => setTimeout(klaar, 3200)); // onder de 20 vragen per minuut blijven
  }
  console.log('Open Waters per gebied: ' + telling.join(', '));
  if (!alle.length) throw new Error('Schepen: Open Waters gaf geen schepen');
  return alle;
}

async function cams(key: string): Promise<Cam[]> {
  return camPages(key).catch((e) => { throw new Error(e.message?.startsWith('Webcams') ? e.message : 'Webcams: verbinding met Windy mislukt'); });
}

// Landen die in de eerste duizend van Windy amper voorkomen en die de gebruiker erbij wil: elk land is een eigen opvraging met zijn eigen duizend
const EXTRA_LANDEN = ['ZA', 'NO']; // Zuid-Afrika en Noorwegen (Windy heeft er ruim 1.500; het gratis abonnement geeft er 1.000)

async function camPages(key: string): Promise<Cam[]> {
  const alle = new Map<string, Cam>(); // een webcam uit een extra land kan ook al in de eerste duizend zitten
  for (const filter of ['', ...EXTRA_LANDEN.map((l) => `&countries=${l}`)]) {
    const deel = await camLijst(key, filter).catch((e) => { if (!filter) throw e; console.warn(`Webcams ${filter}: ${e.message}`); return [] as Cam[]; });
    for (const c of deel) alle.set(c.id, c);
    if (filter) console.log(`Webcams ${filter.slice(11)}: ${deel.length}`);
  }
  const all = [...alle.values()];
  console.log(`Webcams: ${all.filter((c) => c.speler).length} met speler, ${all.filter((c) => c.live).length} met livestream (${[...new Set(all.filter((c) => c.live).map((c) => new URL(c.live!).host))].join(', ') || 'geen'})`);
  return all;
}
async function camLijst(key: string, filter: string): Promise<Cam[]> {
  const all: Cam[] = [];
  // shortcut: het gratis Windy-abonnement geeft maximaal 1000 webcams per opvraging (offset tot 1000); meer kan alleen met een betaald abonnement
  for (let offset = 0; offset < 1000; offset += 50) {
    const res = await fetch(`https://api.windy.com/webcams/api/v3/webcams?limit=50&offset=${offset}&include=location,images,urls,player${filter}`,
      { headers: { 'x-windy-api-key': key }, signal: AbortSignal.timeout(10_000) });
    if (!res.ok) { if (all.length) break; throw new Error(res.status === 401 ? 'Webcams: Windy weigert de sleutel (foutcode 401), controleer WINDY_KEY in GitHub' : `Webcams: Windy gaf foutcode ${res.status}`); }
    const json = await res.json();
    const page = parseWindy(json);
    if (!page.length) break;
    all.push(...page);
    if (page.length < 50) break; // laatste bladzijde
  }
  return all;
}

// Verkeerscamera's van Rijkswaterstaat (livestreams van INMOVES), zoals op rwsverkeersinfo.nl; geen sleutel nodig
async function verkeerscameras(): Promise<Cam[]> {
  const res = await fetch('https://api.rwsverkeersinfo.nl/api/cameras/', { headers: { Accept: 'application/json', 'User-Agent': 'world-guard (github.com/unlucky89lj/world-guard)' }, signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`Verkeerscamera's: Rijkswaterstaat gaf foutcode ${res.status}`);
  const uit = parseVerkeerscameras(await res.json());
  console.log(`Verkeerscamera's: ${uit.length}`);
  return uit;
}

// Open wegcamera's uit het buitenland: Finland (Fintraffic, CC BY 4.0) en Londen (TfL Open Data); geen sleutel nodig
async function buitenland(naam: string, url: string, parse: (json: unknown) => Cam[]): Promise<Cam[]> {
  const res = await fetch(url, { headers: { Accept: 'application/json', 'User-Agent': 'world-guard (github.com/unlucky89lj/world-guard)', 'Digitraffic-User': 'unlucky89lj/world-guard' }, signal: AbortSignal.timeout(40_000) });
  if (!res.ok) throw new Error(`Camera's ${naam}: foutcode ${res.status}`);
  const uit = parse(await res.json());
  console.log(`Camera's ${naam}: ${uit.length}`);
  return uit;
}

const body: LiveData = { planes: [], ships: [], cams: [], errors: [], generatedAt: new Date().toISOString() };
// Geplakte sleutels bevatten vaak spaties, enters of aanhalingstekens uit credentials.json
const clean = (v?: string) => v?.trim().replace(/^["']+|["',]+$/g, '').trim() || undefined;
const [AISSTREAM_KEY, WINDY_KEY, OPENSKY_CLIENT_ID, OPENSKY_CLIENT_SECRET] =
  ['AISSTREAM_KEY', 'WINDY_KEY', 'OPENSKY_CLIENT_ID', 'OPENSKY_CLIENT_SECRET'].map((k) => clean(process.env[k]));
await Promise.all([
  planes(OPENSKY_CLIENT_ID, OPENSKY_CLIENT_SECRET).then((p) => { body.planes = p; },
    (e) => body.errors.push(e.message?.startsWith('Vliegtuigen') ? e.message : 'Vliegtuigen: OpenSky niet bereikbaar')),
  // Schepen: Oostzee (Fintraffic) en de drukste kustgebieden (Open Waters) zonder sleutel; aisstream erbij zodra er een sleutel is
  Promise.allSettled([oostzee(), openWaters(), AISSTREAM_KEY ? ships(AISSTREAM_KEY) : Promise.resolve<Ship[]>([])]).then((bronnen) => {
    const alle = new Map<number, Ship>();
    for (const r of bronnen) if (r.status === 'fulfilled') { for (const sh of r.value) if (sh.sog >= VAART) alle.set(sh.id, sh); } else body.errors.push(r.reason?.message?.startsWith('Schepen') ? r.reason.message : 'Schepen: een bron was niet bereikbaar');
    body.ships = [...alle.values()];
  }),
  // Twee bronnen voor één laag: valt er één uit, dan blijft de andere staan
  Promise.allSettled([WINDY_KEY ? cams(WINDY_KEY) : Promise.reject(new Error('Webcams: geen WINDY_KEY ingesteld')), verkeerscameras(),
    buitenland('Finland', 'https://tie.digitraffic.fi/api/weathercam/v1/stations', parseFinseCameras),
    buitenland('Londen', 'https://api.tfl.gov.uk/Place/Type/JamCam', parseLondenseCameras)]).then((r) => {
    for (const x of r) if (x.status === 'fulfilled') body.cams.push(...x.value); else body.errors.push(x.reason?.message?.match(/^(Webcams|Verkeerscamera|Camera)/) ? x.reason.message : "Camera's: een bron was niet bereikbaar");
  }),
]);
// Route (vertrek en aankomst) voor de vluchtkaartjes: het radiosignaal bevat die niet, adsbdb.com zoekt hem op bij de roepnaam
body.routes = {};
for (const p of [...topVluchten(body.planes, 'kmh'), ...topVluchten(body.planes, 'alt')]) {
  try {
    const r = parseRoute(await (await fetch(`https://api.adsbdb.com/v0/callsign/${encodeURIComponent(p.call)}`, { signal: AbortSignal.timeout(8000) })).json());
    if (r) body.routes[p.call] = r;
  } catch { /* geen route is geen fout: het kaartje toont dan alleen de vlucht */ }
}
await mkdir('public/data', { recursive: true });
await writeFile('public/data/live.json', JSON.stringify(body));
console.log(`ID-lengte ${OPENSKY_CLIENT_ID?.length ?? 0}, geheim-lengte ${OPENSKY_CLIENT_SECRET?.length ?? 0}`);
console.log(`Privé: ${body.planes.filter((x) => isPrive(x.call)).length} vliegtuigen, ${body.ships.filter((x) => x.jacht).length} jachten`);
console.log(`${body.planes.length} vliegtuigen, ${body.ships.length} schepen, ${body.cams.length} webcams, ${Object.keys(body.routes).length} routes: ${Object.entries(body.routes).map(([c, r]) => `${c} ${r.van}-${r.naar}`).join(', ')}`);
for (const e of body.errors) console.warn('  ' + e);
