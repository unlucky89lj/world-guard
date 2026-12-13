// Live lagen voor /live/: schepen (aisstream.io), webcams (Windy) en vliegtuigen (OpenSky).
// Alles wat van buiten komt gaat door deze parsers: onbruikbare regels vallen weg.
import { safeUrl } from './parse.ts';

export interface Ship { id: number; name: string; lat: number; lon: number; sog: number; cog: number; time: string }
export interface Cam { id: string; title: string; place: string; lat: number; lon: number; img: string; url: string }
export interface Plane { id: string; call: string; country: string; lat: number; lon: number; alt: number | null; kmh: number | null; hdg: number | null }
export interface LiveData { planes: Plane[]; ships: Ship[]; cams: Cam[]; errors: string[]; generatedAt: string }

const pos = (lat: unknown, lon: unknown) =>
  typeof lat === 'number' && typeof lon === 'number' && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && !(lat === 0 && lon === 0);
const txt = (v: unknown, max = 80) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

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

/** Antwoord van api.windy.com/webcams/api/v3/webcams met include=location,images,urls. */
export function parseWindy(json: any): Cam[] {
  const out: Cam[] = [];
  for (const w of json?.webcams ?? []) {
    const l = w?.location;
    if (!pos(l?.latitude, l?.longitude)) continue;
    const url = safeUrl(w?.urls?.detail);
    if (!url) continue;
    out.push({
      id: String(w.webcamId), title: txt(w.title), place: [txt(l.city, 40), txt(l.country, 40)].filter(Boolean).join(', '),
      lat: l.latitude, lon: l.longitude, img: safeUrl(w?.images?.current?.preview), url,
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

export interface Treffer { soort: 'vliegtuigen' | 'schepen' | 'rampen' | 'webcams'; titel: string; sub: string; lat: number; lon: number; index: number }

/** Zoekt in de eigen gegevens; vluchtnummers vooraan, dan schepen, rampen en webcams. Hooguit `max` treffers. */
export function zoekLokaal(
  q: string,
  d: { planes: Plane[]; ships: Ship[]; cams: Cam[]; rampen: { title: string; place?: string | null; lat?: number | null; lon?: number | null }[] },
  max = 8,
): Treffer[] {
  const s = q.trim().toLowerCase(), flat = s.replace(/\s/g, '');
  if (s.length < 2) return [];
  const out: Treffer[] = [];
  const add = (t: Treffer) => out.length < max && out.push(t);
  d.planes.forEach((p, i) => p.call.toLowerCase().startsWith(flat) && add({ soort: 'vliegtuigen', titel: p.call, sub: p.country, lat: p.lat, lon: p.lon, index: i }));
  d.ships.forEach((x, i) => x.name.toLowerCase().includes(s) && add({ soort: 'schepen', titel: x.name, sub: `MMSI ${x.id}`, lat: x.lat, lon: x.lon, index: i }));
  d.rampen.forEach((x, i) => (x.title.toLowerCase().includes(s) || (x.place ?? '').toLowerCase().includes(s)) && x.lat != null && x.lon != null
    && add({ soort: 'rampen', titel: x.title, sub: x.place ?? '', lat: x.lat, lon: x.lon, index: i }));
  d.cams.forEach((x, i) => (x.title.toLowerCase().includes(s) || x.place.toLowerCase().includes(s)) && add({ soort: 'webcams', titel: x.title, sub: x.place, lat: x.lat, lon: x.lon, index: i }));
  return out;
}
