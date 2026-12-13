// Live lagen voor /live/: schepen (aisstream.io), webcams (Windy) en vliegtuigen (OpenSky).
// Alles wat van buiten komt gaat door deze parsers: onbruikbare regels vallen weg.
import { safeUrl } from './parse.ts';

export interface Ship { id: number; name: string; lat: number; lon: number; sog: number; cog: number; time: string }
export interface Cam { id: string; title: string; place: string; lat: number; lon: number; img: string; url: string }
export interface Plane { id: string; call: string; country: string; lat: number; lon: number; alt: number | null; kmh: number | null }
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
      lat: +s[6].toFixed(3), lon: +s[5].toFixed(3), alt, kmh: typeof s[9] === 'number' ? Math.round(s[9] * 3.6) : null,
    });
  }
  return out;
}
