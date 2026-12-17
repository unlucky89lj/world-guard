// Live lagen voor /live/: schepen (aisstream.io), webcams (Windy) en vliegtuigen (OpenSky).
// Alles wat van buiten komt gaat door deze parsers: onbruikbare regels vallen weg.
import { safeUrl } from './parse.ts';

export interface Ship { id: number; name: string; lat: number; lon: number; sog: number; cog: number; time: string; jacht?: true }
/** AIS-scheepstype 36 (zeilvaartuig) en 37 (pleziervaartuig): jachten en andere privéboten. */
const isJacht = (type: unknown) => type === 36 || type === 37;
/** speler: Windy-speler met de beelden van vandaag (voor een iframe); live: livestream, alleen als de webcam die heeft.
 * liveIn: de livestream kan in het kaartje spelen (zie streamInKader).
 * verkeer: verkeerscamera van Rijkswaterstaat; die heeft geen speler, alleen een link naar de eigen pagina. */
export interface Cam { id: string; title: string; place: string; lat: number; lon: number; img: string; url: string; speler?: string; live?: string; liveIn?: true; verkeer?: true }
/** Alleen adressen van Windy zelf mogen in een iframe; een livestream van een derde wordt een gewone link. */
export const vanWindy = (url: string) => /^https:\/\/([a-z0-9-]+\.)*windy\.com\//.test(url);
export interface Plane { id: string; call: string; country: string; lat: number; lon: number; alt: number | null; kmh: number | null; hdg: number | null }
export interface Route { van: string; vanPlaats: string; naar: string; naarPlaats: string }
export interface LiveData { planes: Plane[]; ships: Ship[]; cams: Cam[]; errors: string[]; generatedAt: string; routes?: Record<string, Route> }

const pos = (lat: unknown, lon: unknown) =>
  typeof lat === 'number' && typeof lon === 'number' && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && !(lat === 0 && lon === 0);
const txt = (v: unknown, max = 80) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

/**
 * Schepen uit de open gegevens van Fintraffic (meri.digitraffic.fi): posities plus een aparte lijst met namen.
 * Alleen posities van het laatste uur; de bron bewaart ook schepen die al lang uit beeld zijn.
 */
export function parseDigitraffic(posities: any, namen: any, nu: number): Ship[] {
  const naam = new Map<number, string>(), jachten = new Set<number>();
  if (Array.isArray(namen)) for (const v of namen) if (Number.isInteger(v?.mmsi)) { naam.set(v.mmsi, txt(v.name, 40)); if (isJacht(v.shipType)) jachten.add(v.mmsi); }
  if (!Array.isArray(posities?.features)) return [];
  return posities.features.flatMap((f: any): Ship[] => {
    const [lon, lat] = f?.geometry?.coordinates ?? [], p = f?.properties ?? {}, id = f?.mmsi;
    if (!pos(lat, lon) || !Number.isInteger(id) || typeof p.timestampExternal !== 'number' || nu - p.timestampExternal > 3_600_000) return [];
    return [{
      id, name: naam.get(id) || `MMSI ${id}`, lat, lon,
      sog: typeof p.sog === 'number' && p.sog < 102.3 ? p.sog : 0, // 102.3 = onbekend
      cog: typeof p.cog === 'number' && p.cog < 360 ? p.cog : 0,
      time: new Date(p.timestampExternal).toISOString(),
      ...(jachten.has(id) ? { jacht: true as const } : {}),
    }];
  });
}

/** Schepen uit een gebiedsvraag bij Open Waters (ais.openwaters.io): GeoJSON; onbekende waarden ontbreken daar gewoon. */
export function parseOpenWaters(json: any): Ship[] {
  if (!Array.isArray(json?.features)) return [];
  return json.features.flatMap((f: any): Ship[] => {
    const [lon, lat] = f?.geometry?.coordinates ?? [], p = f?.properties ?? {}, id = Number(f?.id ?? p.mmsi);
    if (!pos(lat, lon) || !Number.isInteger(id) || id <= 0) return [];
    return [{
      id, name: txt(p.name, 40) || `MMSI ${id}`, lat, lon,
      sog: typeof p.sog === 'number' && p.sog >= 0 && p.sog < 102.3 ? p.sog : 0,
      cog: typeof p.cog === 'number' && p.cog >= 0 && p.cog < 360 ? p.cog : 0,
      time: txt(p.seen, 40),
      ...(isJacht(p.type) ? { jacht: true as const } : {}),
    }];
  });
}

/** Eén bericht van wss://stream.aisstream.io (type PositionReport). */
export function parseAis(msg: any): Ship | null {
  const m = msg?.MetaData, p = msg?.Message?.PositionReport;
  if (msg?.MessageType !== 'PositionReport' || !m || !p) return null;
  const lat = p.Latitude ?? m.latitude, lon = p.Longitude ?? m.longitude;
  if (!pos(lat, lon) || !Number.isInteger(m.MMSI)) return null;
  return {
    id: m.MMSI, name: txt(m.ShipName, 40) || `MMSI ${m.MMSI}`, lat, lon,
    sog: typeof p.Sog === 'number' && p.Sog < 102.3 ? p.Sog : 0, // 102.3 = onbekend
    cog: typeof p.Cog === 'number' && p.Cog < 360 ? p.Cog : 0,
    time: txt(m.time_utc, 40),
  };
}

// Windy geeft per tijdvak een adres, of een object { available, embed }; beide vormen komen in de documentatie voor
const spelerUrl = (x: any): string => safeUrl(typeof x === 'string' ? x : x?.available === false ? '' : x?.embed);

/** Antwoord van api.windy.com/webcams/api/v3/webcams met include=location,images,urls,player. */
export function parseWindy(json: any): Cam[] {
  const out: Cam[] = [];
  for (const w of json?.webcams ?? []) {
    const l = w?.location;
    if (!pos(l?.latitude, l?.longitude)) continue;
    const url = safeUrl(w?.urls?.detail);
    if (!url) continue;
    const speler = spelerUrl(w?.player?.day), live = spelerUrl(w?.player?.live);
    out.push({
      id: String(w.webcamId), title: txt(w.title), place: [txt(l.city, 40), txt(l.country, 40)].filter(Boolean).join(', '),
      lat: l.latitude, lon: l.longitude, img: safeUrl(w?.images?.current?.preview), url,
      ...(vanWindy(speler) ? { speler } : {}), ...(live ? { live } : {}),
    });
  }
  return out;
}

/** Antwoord van opensky-network.org/api/states/all (rijen met vaste kolomvolgorde). */
export function parseOpenSky(json: any): Plane[] {
  const out: Plane[] = [];
  for (const s of json?.states ?? []) {
    if (!Array.isArray(s) || s[8] === true || !pos(s[6], s[5])) continue; // s[8] = staat aan de grond
    const alt = typeof (s[7] ?? s[13]) === 'number' ? Math.round(s[7] ?? s[13]) : null; // barometrisch, anders GPS-hoogte
    out.push({
      id: txt(s[0], 8), call: txt(s[1], 10) || txt(s[0], 8).toUpperCase(), country: txt(s[2], 40),
      lat: +s[6].toFixed(3), lon: +s[5].toFixed(3), alt, kmh: typeof s[9] === 'number' ? Math.round(s[9] * 3.6) : null, hdg: typeof s[10] === 'number' ? Math.round(s[10]) : null,
    });
  }
  return out;
}

/** Punt waar de zon loodrecht boven staat. Zonder tijdsvereffening: hooguit ~4° ernaast, genoeg voor de schaduw. */
export function subsolar(d: Date): { lat: number; lon: number } {
  const start = Date.UTC(d.getUTCFullYear(), 0, 0);
  const day = (d.getTime() - start) / 864e5;
  const lat = -23.44 * Math.cos((2 * Math.PI / 365) * (day + 10));
  const hours = d.getUTCHours() + d.getUTCMinutes() / 60;
  return { lat, lon: ((12 - hours) * 15 + 540) % 360 - 180 };
}

/** Veelhoek van het nachtgedeelte van de aarde, als [lat, lon]-punten. */
export function nightPolygon(d: Date): [number, number][] {
  const sun = subsolar(d);
  const dec = (Math.max(Math.abs(sun.lat), 0.1) * Math.sign(sun.lat || 1) * Math.PI) / 180; // niet precies 0: deling
  const pts: [number, number][] = [];
  for (let lon = -180; lon <= 180; lon += 2) {
    const ha = ((lon - sun.lon) * Math.PI) / 180;
    pts.push([(Math.atan(-Math.cos(ha) / Math.tan(dec)) * 180) / Math.PI, lon]);
  }
  const pole = dec > 0 ? -90 : 90; // de nacht ligt aan de pool waar de zon niet komt
  return [...pts, [pole, 180], [pole, -180]];
}

/** Voegt punten samen per vakje van `cell` graden (voor uitgezoomde kaarten). */
export function cluster<T extends { lat: number; lon: number }>(items: T[], cell: number) {
  const cells = new Map<string, { lat: number; lon: number; n: number }>();
  for (const it of items) {
    const k = `${Math.floor(it.lat / cell)}:${Math.floor(it.lon / cell)}`;
    const c = cells.get(k) ?? { lat: 0, lon: 0, n: 0 };
    c.lat += it.lat; c.lon += it.lon; c.n++;
    cells.set(k, c);
  }
  return [...cells.values()].map((c) => ({ lat: c.lat / c.n, lon: c.lon / c.n, n: c.n }));
}

/** Orthografische projectie (wereldbol) rond (lat0, lon0) met straal r. null = achterkant van de bol. */
export function project(lat: number, lon: number, lat0: number, lon0: number, r: number): [number, number] | null {
  const R = Math.PI / 180, f = lat * R, f0 = lat0 * R, dl = (lon - lon0) * R;
  if (Math.sin(f0) * Math.sin(f) + Math.cos(f0) * Math.cos(f) * Math.cos(dl) < 0) return null;
  return [r * Math.cos(f) * Math.sin(dl), -r * (Math.cos(f0) * Math.sin(f) - Math.sin(f0) * Math.cos(f) * Math.cos(dl))];
}

/** Omgekeerd: punt (x, y) op de bol terug naar [lat, lon]; null buiten de bol. */
export function unproject(x: number, y: number, lat0: number, lon0: number, r: number): [number, number] | null {
  const R = Math.PI / 180, yy = -y, rho = Math.hypot(x, yy);
  if (rho > r) return null;
  if (rho === 0) return [lat0, lon0];
  const c = Math.asin(rho / r), f0 = lat0 * R;
  const lat = Math.asin(Math.cos(c) * Math.sin(f0) + (yy * Math.sin(c) * Math.cos(f0)) / rho) / R;
  const lon = lon0 + Math.atan2(x * Math.sin(c), rho * Math.cos(f0) * Math.cos(c) - yy * Math.sin(f0) * Math.sin(c)) / R;
  return [lat, ((lon + 540) % 360) - 180];
}

/** WMO-weercode (Open-Meteo) naar een kort Nederlands woord. */
export function weerWoord(code: number): string {
  if (code === 0) return 'Helder';
  if (code <= 2) return 'Licht bewolkt';
  if (code === 3) return 'Bewolkt';
  if (code <= 48) return 'Mist';
  if (code <= 57) return 'Motregen';
  if (code <= 67) return 'Regen';
  if (code <= 77) return 'Sneeuw';
  if (code <= 82) return 'Buien';
  if (code <= 86) return 'Sneeuwbuien';
  return 'Onweer';
}

/** 52.2, 6.2 → "52,2°N · 6,2°O" */
export const coordTekst = (lat: number, lon: number) =>
  `${Math.abs(lat).toFixed(1).replace('.', ',')}°${lat >= 0 ? 'N' : 'Z'} · ${Math.abs(lon).toFixed(1).replace('.', ',')}°${lon >= 0 ? 'O' : 'W'}`;

/** "52.1, 4.3" of "52,1 4,3" of "52.1N 4.3E" → [lat, lon]; anders null. */
export function parseCoord(q: string): [number, number] | null {
  const m = q.trim().match(/^(-?\d{1,2}(?:[.,]\d+)?)\s*°?\s*([NZS])?\s*[,; ]\s*(-?\d{1,3}(?:[.,]\d+)?)\s*°?\s*([OEW])?$/i);
  if (!m) return null;
  let lat = Number(m[1].replace(',', '.')), lon = Number(m[3].replace(',', '.'));
  if (/[ZS]/i.test(m[2] ?? '')) lat = -Math.abs(lat);
  if (/W/i.test(m[4] ?? '')) lon = -Math.abs(lon);
  return Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? [lat, lon] : null;
}

export interface Treffer { soort: 'vliegtuigen' | 'schepen' | 'rampen' | 'webcams' | 'satellieten' | 'conflicten'; titel: string; sub: string; lat: number; lon: number; index: number }

/** Zoekt in de eigen gegevens; vluchtnummers vooraan, dan schepen, rampen en webcams. Hooguit `max` treffers. */
export function zoekLokaal(
  q: string,
  d: { planes: Plane[]; ships: Ship[]; cams: Cam[]; rampen: { title: string; place?: string | null; lat?: number | null; lon?: number | null }[]; sats?: SatEl[]; conflicten?: { naam: string; regio: string; lat: number; lon: number }[] },
  max = 8,
  now = Date.now(),
): Treffer[] {
  const s = q.trim().toLowerCase(), flat = s.replace(/\s/g, '');
  if (s.length < 2) return [];
  const out: Treffer[] = [];
  const add = (t: Treffer) => out.length < max && out.push(t);
  d.planes.forEach((p, i) => p.call.toLowerCase().startsWith(flat) && add({ soort: 'vliegtuigen', titel: p.call, sub: p.country, lat: p.lat, lon: p.lon, index: i }));
  d.ships.forEach((x, i) => x.name.toLowerCase().includes(s) && add({ soort: 'schepen', titel: x.name, sub: `MMSI ${x.id}`, lat: x.lat, lon: x.lon, index: i }));
  d.rampen.forEach((x, i) => (x.title.toLowerCase().includes(s) || (x.place ?? '').toLowerCase().includes(s)) && x.lat != null && x.lon != null
    && add({ soort: 'rampen', titel: x.title, sub: x.place ?? '', lat: x.lat, lon: x.lon, index: i }));
  d.conflicten?.forEach((x, i) => (x.naam.toLowerCase().includes(s) || x.regio.toLowerCase().includes(s)) && add({ soort: 'conflicten', titel: x.naam, sub: `Conflict · ${x.regio}`, lat: x.lat, lon: x.lon, index: i }));
  d.cams.forEach((x, i) => (x.title.toLowerCase().includes(s) || x.place.toLowerCase().includes(s)) && add({ soort: 'webcams', titel: x.title, sub: x.place, lat: x.lat, lon: x.lon, index: i }));
  // Satellieten: namen die met de zoekterm beginnen eerst ("iss" → ISS (ZARYA) vóór MISSION-1)
  const sat = (begin: boolean) => d.sats?.forEach((x, i) => {
    const n = x[0].toLowerCase();
    if (out.length < max && (begin ? n.startsWith(s) : !n.startsWith(s) && n.includes(s))) { const p = satPos(x, now); add({ soort: 'satellieten', titel: x[0], sub: `Satelliet · ${Math.round(p.alt).toLocaleString('nl-NL')} km hoog`, lat: p.lat, lon: p.lon, index: i }); }
  });
  sat(true); sat(false);
  return out;
}

// Vaste lagen: zeekabels (OpenStreetMap) en windparken op zee (EMODnet), ververst per week
export interface Kabel { naam: string; soort: 'internet' | 'stroom'; beheerder: string; lijn: [number, number][] }
export interface Windpark { naam: string; status: string; turbines: number | null; mw: number | null; land: string; lat: number; lon: number; vlak: [number, number][] | null }
export interface VastData { kabels: Kabel[]; windparken: Windpark[]; errors: string[]; generatedAt: string }

const r3 = (v: number) => Math.round(v * 1000) / 1000;

/** Overpass-antwoord (out geom) met onderzeese kabels; punten dichter dan 0,02° bij elkaar vallen weg. */
export function parseKabels(json: any): Kabel[] {
  const out: Kabel[] = [];
  for (const w of json?.elements ?? []) {
    const lijn: [number, number][] = [];
    for (const g of w?.geometry ?? []) {
      if (!pos(g?.lat, g?.lon)) continue;
      const prev = lijn.at(-1);
      if (prev && Math.abs(prev[0] - g.lat) < 0.02 && Math.abs(prev[1] - g.lon) < 0.02) continue;
      lijn.push([r3(g.lat), r3(g.lon)]);
    }
    const last = w?.geometry?.at(-1);
    if (last && pos(last.lat, last.lon) && lijn.length) lijn[lijn.length - 1] = [r3(last.lat), r3(last.lon)]; // eindpunt altijd mee
    if (lijn.length < 2) continue;
    const t = w.tags ?? {};
    out.push({ naam: txt(t.name || t['name:en'] || t.ref, 60) || 'Naamloze kabel', soort: t.power ? 'stroom' : 'internet', beheerder: txt(t.operator, 60), lijn });
  }
  return out;
}

/** GeoJSON van EMODnet (windfarms of windfarmspoly). */
export function parseWindparken(json: any): Windpark[] {
  const out: Windpark[] = [];
  for (const f of json?.features ?? []) {
    const p = f?.properties ?? {}, g = f?.geometry;
    let vlak: [number, number][] | null = null, lat: number | undefined, lon: number | undefined;
    if (g?.type === 'Point') [lon, lat] = g.coordinates;
    else if (g?.type === 'Polygon' || g?.type === 'MultiPolygon') {
      const ring: number[][] = g.type === 'Polygon' ? g.coordinates[0] : g.coordinates[0]?.[0];
      vlak = (ring ?? []).filter((c) => pos(c[1], c[0])).map((c) => [r3(c[1]), r3(c[0])] as [number, number]);
      if (vlak.length < 3) continue;
      lat = vlak.reduce((s, c) => s + c[0], 0) / vlak.length; lon = vlak.reduce((s, c) => s + c[1], 0) / vlak.length;
    }
    if (!pos(lat, lon)) continue;
    const num = (v: unknown) => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Number(v) : null);
    out.push({ naam: txt(p.name, 60) || 'Windpark', status: txt(p.status, 30), turbines: num(p.n_turbines), mw: num(p.power_mw), land: txt(p.country, 30), lat: r3(lat!), lon: r3(lon!), vlak });
  }
  return out;
}

// Satellieten: baangegevens van CelesTrak, positie wordt in de browser uitgerekend
/** [naam, NORAD-nummer, epoch (ms), helling°, klimmende knoop°, excentriciteit, perigeumargument°, middelbare anomalie°, omlopen per dag] */
export type SatEl = [string, number, number, number, number, number, number, number, number];
export interface SatData { sats: SatEl[]; errors: string[]; generatedAt: string }

/** Antwoord van celestrak.org gp.php?FORMAT=json. */
export function parseSats(json: any): SatEl[] {
  const out: SatEl[] = [];
  for (const s of Array.isArray(json) ? json : []) {
    const epoch = Date.parse(`${s?.EPOCH}Z`);
    const v = [s?.INCLINATION, s?.RA_OF_ASC_NODE, s?.ECCENTRICITY, s?.ARG_OF_PERICENTER, s?.MEAN_ANOMALY, s?.MEAN_MOTION].map(Number);
    if (!Number.isFinite(epoch) || v.some((x) => !Number.isFinite(x)) || v[5] <= 0 || v[2] >= 1 || !Number.isInteger(s.NORAD_CAT_ID)) continue;
    out.push([txt(s.OBJECT_NAME, 40) || `Satelliet ${s.NORAD_CAT_ID}`, s.NORAD_CAT_ID, epoch, ...v.map((x) => Math.round(x * 1e5) / 1e5)] as SatEl);
  }
  return out;
}

const MU = 398600.4418, RE = 6378.137, J2 = 1.08263e-3, RAD = Math.PI / 180;

/** Positie van een satelliet op tijdstip t (ms).
 *  shortcut: Kepler-baan met alleen de J2-verschuiving, geen SGP4 (geen luchtweerstand); met baangegevens van hooguit een paar dagen oud zit dit er tientallen km naast, genoeg voor een wereldkaart. Voor precieze posities: satellite.js. */
export function satPos(s: SatEl, t: number): { lat: number; lon: number; alt: number; kmh: number } {
  const [, , epoch, incl, raan0, e, argp0, m0, revs] = s;
  const n = (revs * 2 * Math.PI) / 86400, a = Math.cbrt(MU / (n * n)), i = incl * RAD, dt = (t - epoch) / 1000;
  const k = 1.5 * J2 * (RE / (a * (1 - e * e))) ** 2 * n;
  const raan = raan0 * RAD - k * Math.cos(i) * dt, argp = argp0 * RAD + (k / 2) * (5 * Math.cos(i) ** 2 - 1) * dt;
  const M = m0 * RAD + n * dt;
  let E = M;
  for (let j = 0; j < 6; j++) E -= (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
  const nu = 2 * Math.atan2(Math.sqrt(1 + e) * Math.sin(E / 2), Math.sqrt(1 - e) * Math.cos(E / 2)), r = a * (1 - e * Math.cos(E)), u = argp + nu;
  const x = r * (Math.cos(raan) * Math.cos(u) - Math.sin(raan) * Math.sin(u) * Math.cos(i));
  const y = r * (Math.sin(raan) * Math.cos(u) + Math.cos(raan) * Math.sin(u) * Math.cos(i));
  const z = r * Math.sin(u) * Math.sin(i);
  const gmst = (280.46061837 + 360.98564736629 * (t / 864e5 + 2440587.5 - 2451545)) * RAD; // draaiing van de aarde
  const lon = ((((Math.atan2(y, x) - gmst) / RAD) % 360) + 540) % 360 - 180;
  return { lat: Math.atan2(z, Math.hypot(x, y)) / RAD, lon, alt: r - RE, kmh: Math.sqrt(MU * (2 / r - 1 / a)) * 3600 };
}

// ---------- overzichtsscherm ----------

/** Verdeelt waarden over gelijke vakken tussen min en max; waarden erbuiten tellen in het eerste of laatste vak. */
export function verdeling(waarden: (number | null)[], min: number, max: number, vakken: number): number[] {
  const uit = new Array<number>(vakken).fill(0);
  for (const w of waarden) {
    if (w === null || !Number.isFinite(w)) continue;
    uit[Math.min(vakken - 1, Math.max(0, Math.floor(((w - min) / (max - min)) * vakken)))]++;
  }
  return uit;
}

/** Telt hoe vaak elke naam voorkomt, meest voorkomende eerst. */
export function telPer(namen: string[]): [string, number][] {
  const m = new Map<string, number>();
  for (const n of namen) m.set(n, (m.get(n) ?? 0) + 1);
  return [...m].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

// Namen zoals OpenSky ze geeft en die afwijken van de gewone Engelse landnaam
const LAND_ALIAS: Record<string, string> = {
  'Russian Federation': 'RU', 'Republic of Korea': 'KR', "Democratic People's Republic of Korea": 'KP', 'Kingdom of the Netherlands': 'NL', 'Viet Nam': 'VN',
  'Republic of Moldova': 'MD', 'Iran, Islamic Republic of': 'IR', 'Syrian Arab Republic': 'SY', 'Czech Republic': 'CZ', 'Turkey': 'TR', 'Brunei Darussalam': 'BN',
  "Lao People's Democratic Republic": 'LA', 'The former Yugoslav Republic of Macedonia': 'MK', 'Democratic Republic of the Congo': 'CD', 'Libyan Arab Jamahiriya': 'LY',
  'United Republic of Tanzania': 'TZ', "Côte d'Ivoire": 'CI', 'Micronesia, Federated States of': 'FM',
};
let landCodes: Map<string, string> | null = null;
/** Engelse landnaam naar de Nederlandse; een onbekende naam blijft staan zoals hij is. */
export function landNl(naam: string): string {
  if (!landCodes) {
    landCodes = new Map(Object.entries(LAND_ALIAS));
    const en = new Intl.DisplayNames('en', { type: 'region' }), A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    for (const a of A) for (const b of A) { const n = en.of(a + b); if (n && n !== a + b && !landCodes.has(n)) landCodes.set(n, a + b); }
  }
  const code = landCodes.get(naam);
  return code ? new Intl.DisplayNames('nl', { type: 'region' }).of(code) ?? naam : naam;
}

/** Eén meting voor de grafieken over tijd: [tijd in ms, vliegtuigen, rampen, waarvan kritiek]. */
export type Meting = [number, number, number, number];
const WEEK = 7 * 86_400_000;

export function parseGeschiedenis(json: any): Meting[] {
  return Array.isArray(json) ? json.filter((m): m is Meting => Array.isArray(m) && m.length === 4 && m.every(Number.isFinite)) : [];
}

/** Voegt een meting toe en gooit weg wat ouder is dan een week (of van na de nieuwe meting). */
export function metingErbij(hist: Meting[], m: Meting): Meting[] {
  return [...hist.filter((h) => h[0] > m[0] - WEEK && h[0] < m[0]), m];
}

/** De laatste zeven dagen tot en met vandaag: per dag het hoogste aantal rampen; null = die dag niets gemeten. */
export function perDag(hist: Meting[], nu: number): { dag: string; n: number | null }[] {
  const sleutel = (t: number) => new Date(t).toLocaleDateString('sv');
  const max = new Map<string, number>();
  for (const [t, , rampen] of hist) max.set(sleutel(t), Math.max(max.get(sleutel(t)) ?? 0, rampen));
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(nu); d.setDate(d.getDate() - (6 - i));
    return { dag: d.toLocaleDateString('nl-NL', { weekday: 'short' }), n: max.get(sleutel(d.getTime())) ?? null };
  });
}

/** Lijnvluchten (roepnaam van drie letters en een nummer) met de hoogste waarde eerst; voor de vluchtkaartjes. */
export function topVluchten(planes: Plane[], veld: 'alt' | 'kmh', n = 3): Plane[] {
  // Boven 1.250 km/u of 14 km is het een meetfout, geen lijnvlucht
  return planes.filter((p) => /^[A-Z]{3}\d/.test(p.call) && p[veld] !== null && (p.kmh ?? 0) <= 1250 && (p.alt ?? 0) <= 14_000).sort((a, b) => b[veld]! - a[veld]!).slice(0, n);
}

/** Antwoord van adsbdb.com (route bij een roepnaam) naar vertrek en aankomst; null als het geen bruikbare route is. */
export function parseRoute(json: any): Route | null {
  const r = json?.response?.flightroute, o = r?.origin, d = r?.destination;
  const tekst = (x: unknown) => (typeof x === 'string' ? x.trim().slice(0, 60) : '');
  const van = tekst(o?.iata_code), naar = tekst(d?.iata_code);
  if (!/^[A-Z]{3}$/.test(van) || !/^[A-Z]{3}$/.test(naar)) return null;
  return { van, vanPlaats: tekst(o.municipality) || tekst(o.name), naar, naarPlaats: tekst(d.municipality) || tekst(d.name) };
}

// ---------- ringen rond een aardbeving ----------

export interface Ring { km: number; label: string; soort: 'trilling' | 'tsunami' }
const MERCALLI: [number, string][] = [[8, 'VIII · vernielend'], [7, 'VII · zeer sterk'], [6, 'VI · sterk'], [5, 'V · vrij sterk'], [4, 'IV · matig'], [3, 'III · zwak']];

/**
 * Geschatte afstand tot waar een beving met een bepaalde sterkte gevoeld wordt (schaal van Mercalli).
 * shortcut: vuistregel op magnitude, afstand en diepte (I = 1,68·M − 3,29 − 0,0206·afstand), geen gemeten kaart;
 * vervang door de ShakeMap-contouren van de USGS als het nauwkeurig moet.
 */
export function bevingRingen(mag: number, diepteKm: number): Ring[] {
  if (!Number.isFinite(mag)) return [];
  const h = Number.isFinite(diepteKm) ? Math.max(0, diepteKm) : 10;
  return MERCALLI.flatMap(([i, label]) => {
    const d = (1.68 * mag - 3.29 - i) / 0.0206; // afstand tot de haard in km
    return d > h ? [{ km: Math.round(Math.sqrt(d * d - h * h)), label, soort: 'trilling' as const }] : [];
  }).filter((r) => r.km >= 5);
}

/** Geschatte aankomst van een tsunamigolf op open oceaan (ongeveer 700 km/u bij 4 km diep water); land en ondiep water remmen de golf sterk af. */
export const tsunamiRingen = (): Ring[] => [1, 2, 3].map((u) => ({ km: u * 700, label: `+${u} uur`, soort: 'tsunami' as const }));

/** Ringen bij een melding: alleen voor aardbevingen. Magnitude en diepte staan in de melding als tekst ("M5.2", "59 km"). */
export function ringenVoor(i: { kind: string; value?: string; details?: [string, string][] }): Ring[] | undefined {
  if (i.kind !== 'aardbeving') return undefined;
  return [
    ...bevingRingen(parseFloat((i.value ?? '').replace(/^M/, '')), parseFloat(i.details?.find((d) => d[0] === 'Diepte')?.[1] ?? '')),
    ...(i.details?.some((d) => d[0] === 'Tsunami') ? tsunamiRingen() : []),
  ];
}

// Bekende maatschappijen die alleen zakenvliegtuigen vliegen: NetJets, NetJets Europe, VistaJet, Flexjet
const ZAKENJETS = /^(EJA|NJE|VJT|LXJ)\d/;
/**
 * Privévlucht of klein verkeer: geen lijnvlucht. De bron zegt niet wat voor vlucht het is, dus dit gaat op de roepnaam:
 * een lijnvlucht heeft drie letters van de maatschappij en een nummer (KLM1023), een privévliegtuig vliegt meestal onder zijn registratie (PHABC, N123AB).
 * shortcut: ook politie-, trauma- en legervluchten zonder maatschappijcode vallen hieronder; nauwkeuriger kan alleen met een vliegtuigregister.
 */
export const isPrive = (call: string): boolean => call.length >= 3 && (ZAKENJETS.test(call) || !/^[A-Z]{3}\d/.test(call));

// Zelfde regel als in de iPhone-widget (scriptable/World Guard.js): hetzelfde verhaal bij minstens twee verschillende bronnen
const STOPWOORDEN = new Set(('about after again against their there these those which while where would could should ' +
  'people says said over under into from with this that have been were will more than year years after ' +
  'nieuwe wordt worden hebben heeft naar over onder door voor tegen omdat zijn haar deze die dat niet').split(' '));
const woorden = (tekst: string) => new Set(tekst.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .split(/[^a-z0-9]+/).filter((w) => w.length >= 5 && !STOPWOORDEN.has(w)));
type Bericht = { id: string; section: string; time: string; title: string; source: string };

/**
 * Belangrijk nieuws van de laatste drie uur: per verhaal het eerste bericht met het aantal bronnen dat erover schrijft.
 * De andere berichten over hetzelfde verhaal krijgen 0, zodat het blok ze niet nog eens toont.
 */
export function belangrijkNieuws<T extends Bericht>(items: T[], nu: number): Map<string, number> {
  const recent = items.filter((i) => i.section !== 'rampen' && nu - Date.parse(i.time) < 3 * 3600_000).map((i) => ({ item: i, w: woorden(i.title) }));
  const uit = new Map<string, number>(), gebruikt = new Set<string>();
  for (const a of recent) {
    if (gebruikt.has(a.item.id)) continue;
    const bronnen = new Set([a.item.source.replace(/ .*/, '')]), zelfde: string[] = [];
    for (const b of recent) {
      const bron = b.item.source.replace(/ .*/, '');
      if (b === a || gebruikt.has(b.item.id) || bronnen.has(bron)) continue;
      let gedeeld = 0;
      for (const w of a.w) if (b.w.has(w)) gedeeld++;
      if (gedeeld >= 3) { bronnen.add(bron); gebruikt.add(b.item.id); zelfde.push(b.item.id); }
    }
    if (bronnen.size >= 2) { gebruikt.add(a.item.id); uit.set(a.item.id, bronnen.size); for (const id of zelfde) uit.set(id, 0); }
  }
  return uit;
}

/**
 * Nieuwsblok: belangrijk nieuws altijd bovenaan, daaronder de nieuwste berichten, waarvan twee tech als die er zijn.
 * Wereldnieuws komt veel vaker binnen en drukt tech er anders uit. Heeft een van de twee te weinig berichten, dan vult de ander aan.
 */
export function kiesNieuws<T extends Bericht>(items: T[], belangrijk: ReadonlyMap<string, number> = new Map(), n = 5, tech = 2): T[] {
  const opTijd = (a: T, b: T) => b.time.localeCompare(a.time);
  const top = items.filter((i) => belangrijk.get(i.id)).sort(opTijd).slice(0, n), rest = items.filter((i) => !belangrijk.has(i.id));
  const over = n - top.length, t = rest.filter((i) => i.section === 'tech').sort(opTijd);
  const w = rest.filter((i) => i.section !== 'tech').sort(opTijd).slice(0, Math.max(0, over - Math.min(tech, t.length)));
  return [...top, ...[...w, ...t.slice(0, Math.max(0, over - w.length))].sort(opTijd)];
}

/** Nieuwsupdate: het overzicht dat de geplande taak van Claude elk uur schrijft (tak 'nieuwsupdate', bestand nieuwsupdate.json). */
export interface UpdateItem { kop: string; tekst: string; bron: string; url: string; leeftijd: string }
export interface Nieuwsupdate { tijd: string; rampen: UpdateItem[]; wereld: UpdateItem[]; tech: UpdateItem[]; conclusie: string }

/** Leest de nieuwsupdate streng in: het bestand komt van buiten de build, dus alles wordt ingekort, geteld en op adres gecontroleerd. */
export function parseNieuwsupdate(json: any): Nieuwsupdate | null {
  const t = Date.parse(json?.tijd);
  if (!Number.isFinite(t)) return null;
  const lijst = (x: unknown): UpdateItem[] => (Array.isArray(x) ? x : []).slice(0, 8).flatMap((i: any): UpdateItem[] => {
    const kop = txt(i?.kop, 140), tekst = txt(i?.tekst, 700);
    return kop && tekst ? [{ kop, tekst, bron: txt(i?.bron, 60), url: safeUrl(i?.url), leeftijd: txt(i?.leeftijd, 40) }] : [];
  });
  const uit = { tijd: new Date(t).toISOString(), rampen: lijst(json.rampen), wereld: lijst(json.wereld), tech: lijst(json.tech), conclusie: txt(json.conclusie, 700) };
  return uit.rampen.length + uit.wereld.length + uit.tech.length || uit.conclusie ? uit : null;
}

/**
 * Antwoord van api.rwsverkeersinfo.nl/api/cameras/: de verkeerscamera's langs de snelwegen die Rijkswaterstaat op zijn eigen site toont.
 * De livestream (INMOVES) speelt alleen op de site van Rijkswaterstaat zelf: elders, ook rechtstreeks, antwoordt hij "niet toegankelijk voor publiek".
 * Daarom geen speler in het kaartje, maar een link naar de camerapagina van Rijkswaterstaat.
 */
export function parseVerkeerscameras(json: any): Cam[] {
  if (!Array.isArray(json)) return [];
  return json.flatMap((c: any): Cam[] => {
    const lat = Number(c?.latitude), lon = Number(c?.longitude), id = Number(c?.id);
    const title = [txt(c?.road, 10), txt(c?.near, 50)].filter(Boolean).join(' ');
    if (c?.latitude == null || c?.longitude == null || !pos(lat, lon) || !Number.isInteger(id) || id <= 0 || !title) return [];
    // De pagina wordt op het nummer gevonden; de naam erachter is alleen voor de leesbaarheid van het adres
    const naam = title.toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    return [{ id: `rws-${id}`, title, place: txt(c?.location_description, 120), lat, lon, img: '', url: `https://www.rwsverkeersinfo.nl/cameras/${id}/${naam}`, verkeer: true }];
  });
}

/**
 * Wegcamera's van Fintraffic (tie.digitraffic.fi/api/weathercam/v1/stations, CC BY 4.0): per station de eerste camerastand die in gebruik is.
 * De foto staat op weathercam.digitraffic.fi/<stand>.jpg en ververst ongeveer elke tien minuten.
 */
export function parseFinseCameras(json: any): Cam[] {
  if (!Array.isArray(json?.features)) return [];
  return json.features.flatMap((f: any): Cam[] => {
    const [lon, lat] = f?.geometry?.coordinates ?? [], p = f?.properties ?? {};
    const stand = (Array.isArray(p.presets) ? p.presets : []).find((x: any) => x?.inCollection && /^C\d{5,9}$/.test(x?.id))?.id;
    if (!pos(lat, lon) || p.collectionStatus !== 'GATHERING' || !stand) return [];
    // Namen zien eruit als "kt51_Inkoo" of "vt4_Oulu_Kempele": wegnummer, dan de plaats
    const [weg, ...plaats] = txt(p.name, 60).split('_');
    return [{ id: `fi-${stand}`, title: [plaats.join(' '), weg].filter(Boolean).join(' · ') || stand, place: 'Finland', lat, lon,
      img: `https://weathercam.digitraffic.fi/${stand}.jpg`, url: '', verkeer: true }];
  });
}

// Londen: foto en filmpje staan in de eigen opslag van TfL; alleen dat adres komt erdoor
const TFL_BEELD = /^https:\/\/s3-eu-west-1\.amazonaws\.com\/jamcams\.tfl\.gov\.uk\/[\w.]+\.jpg$/;

/** Verkeerscamera's van Transport for London (api.tfl.gov.uk/Place/Type/JamCam, TfL Open Data): alleen camera's die beeld geven. */
export function parseLondenseCameras(json: any): Cam[] {
  if (!Array.isArray(json)) return [];
  return json.flatMap((c: any): Cam[] => {
    const eig = Object.fromEntries((Array.isArray(c?.additionalProperties) ? c.additionalProperties : []).map((x: any) => [x?.key, x?.value]));
    const id = txt(c?.id, 40).replace(/^JamCams_/, ''), title = txt(c?.commonName, 60);
    if (!pos(c?.lat, c?.lon) || eig.available !== 'true' || !TFL_BEELD.test(eig.imageUrl) || !/^[\w.]+$/.test(id) || !title) return [];
    // Het filmpje van negen seconden heeft hetzelfde adres met .mp4; de pagina leidt dat zelf af
    return [{ id: `tfl-${id}`, title, place: ['Londen', txt(eig.view, 20)].filter(Boolean).join(' · kijkt naar '), lat: c.lat, lon: c.lon, img: eig.imageUrl, url: '', verkeer: true }];
  });
}

/**
 * Kan de livestream van een Windy-webcam in het kaartje spelen? De streampagina van Windy is een dun jasje om de speler van de eigenaar.
 * Alleen een speler op een https-adres werkt binnen onze https-pagina; http blokkeert de browser, en soms meldt Windy dat de stream weg is.
 */
export function streamAdres(html: string): string {
  const ruw = (/<iframe\b[^>]*\bsrc\s*=\s*["']([^"']+)["']/i.exec(String(html ?? ''))?.[1] ?? '').trim();
  // Windy schrijft het adres met HTML-tekens (&#x3D; voor =, &amp; voor &); zonder vertalen vraag je een ander adres op dan de browser
  const src = ruw.replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d))).replace(/&quot;/g, '"').replace(/&amp;/g, '&');
  return /^https:\/\/[a-z0-9.-]+\.[a-z]{2,}(:\d+)?(\/|$)/i.test(src) ? src : '';
}
export const streamInKader = (html: string): boolean => streamAdres(html) !== '';

/**
 * Geeft de speler van de eigenaar zeker géén beeld? Elke regel komt uit een telling in de browser (december 2026, 91 streams, 18 zonder beeld):
 * een videolijst (.m3u8) of YouTube-stream bleef in een kader altijd leeg, sommige spelers verbieden een kader (X-Frame-Options) of bestaan niet meer (404),
 * wizjer toont zijn hele website in plaats van een speler,
 * en ipcamlive geeft een lege pagina, de melding "cannot be embedded" of streamavailable 0 in zijn statusantwoord (staat).
 * Bij twijfel (storing, geweigerd verzoek) blijft de stream meetellen.
 * shortcut: vaste regels per aanbieder, en een camera die tijdens de dagelijkse keuring even uit de lucht is telt die dag niet mee; uitbreiden als een nieuwe telling andere dode spelers laat zien.
 */
export function spelerDood(adres: string, status: number, html: string, xfo = '', staat = ''): boolean {
  let u: URL;
  try { u = new URL(adres); } catch { return true; }
  return /(^|\.)(youtube\.com|youtube-nocookie\.com|wizjer\.pl)$/i.test(u.hostname) || /\.m3u8$/i.test(u.pathname)
    || status === 404 || status === 410 || (status === 200 && !String(html ?? '').trim())
    || /^(deny|sameorigin)$/i.test(xfo.trim()) || /cannot be embedded/i.test(String(html ?? ''))
    || /"streamavailable"\s*:\s*"?0"?\s*[,}]/.test(staat);
}
