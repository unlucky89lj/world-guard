// Pure parsers: ruwe feeds -> Item[]. Geen netwerk, zodat ze los te testen zijn.
import { XMLParser } from 'fast-xml-parser';
import type { Item, Kind, Section, Severity } from './types.ts';

const xml = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@',
  textNodeName: '#text',
  htmlEntities: true,
});

const arr = <T,>(v: T | T[] | undefined | null): T[] => (v == null ? [] : Array.isArray(v) ? v : [v]);
const text = (v: unknown): string => {
  if (v == null) return '';
  if (typeof v === 'string' || typeof v === 'number') return String(v);
  if (typeof v === 'object' && '#text' in (v as object)) return String((v as Record<string, unknown>)['#text']);
  return '';
};

/** Alleen http(s)-links doorlaten: feeds zijn onbetrouwbare invoer. */
export function safeUrl(u: unknown): string {
  try {
    const url = new URL(String(u ?? '').trim());
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : '';
  } catch { return ''; }
}

export function stripHtml(s: string): string {
  return s
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/\s+/g, ' ')
    .trim();
}

const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1).replace(/\s+\S*$/, '') + '…' : s);

function isoOrNull(v: unknown): string | null {
  const d = new Date(text(v));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export interface FeedDef {
  name: string;
  url: string;
  section: Section;
  lang: 'nl' | 'en';
  stripSuffix?: RegExp; // bijv. " - Reuters" bij Google News
}

/** RSS 2.0 en Atom. */
export function parseRss(body: string, def: FeedDef): Item[] {
  const doc = xml.parse(body);
  const rssItems = arr(doc?.rss?.channel?.item);
  const atomItems = arr(doc?.feed?.entry);
  const out: Item[] = [];

  for (const it of rssItems) {
    const url = safeUrl(text(it.link) || text(it.guid));
    const time = isoOrNull(it.pubDate) ?? isoOrNull(it['dc:date']);
    const title = stripHtml(text(it.title)).replace(def.stripSuffix ?? /$^/, '').trim();
    if (!url || !time || !title) continue;
    out.push(base(def, url, title, stripHtml(text(it.description) || text(it['content:encoded'])), time));
  }
  for (const it of atomItems) {
    const links = arr(it.link);
    const alt = links.find((l: Record<string, string>) => !l['@rel'] || l['@rel'] === 'alternate') ?? links[0];
    const url = safeUrl(alt?.['@href'] ?? text(alt));
    const time = isoOrNull(it.published) ?? isoOrNull(it.updated);
    const title = stripHtml(text(it.title));
    if (!url || !time || !title) continue;
    out.push(base(def, url, title, stripHtml(text(it.summary) || text(it.content)), time));
  }
  return out;
}

function base(def: FeedDef, url: string, title: string, summary: string, time: string): Item {
  return {
    id: url, section: def.section, kind: 'nieuws', sev: 'o', lang: def.lang,
    title: clip(title, 200), summary: clip(summary === title ? '' : summary, 600),
    source: def.name, url, time,
  };
}

/* ---------- USGS aardbevingen (GeoJSON) ---------- */
export function parseUsgs(json: unknown): Item[] {
  const feats = arr((json as { features?: unknown[] })?.features) as Array<{
    id: string; properties: Record<string, unknown>; geometry: { coordinates: number[] };
  }>;
  return feats.flatMap((f) => {
    const p = f.properties ?? {};
    const mag = Number(p.mag);
    const [lon, lat, depth] = f.geometry?.coordinates ?? [];
    const url = safeUrl(p.url);
    if (!Number.isFinite(mag) || !url || typeof p.time !== 'number') return [];
    const alert = typeof p.alert === 'string' ? p.alert : '';
    const tsunami = p.tsunami === 1;
    const sev: Severity = mag >= 6.5 || alert === 'orange' || alert === 'red' ? 'k'
      : mag >= 5.5 || alert === 'yellow' || tsunami ? 'w' : 'o';
    const place = String(p.place ?? 'Onbekende locatie');
    const details: [string, string][] = [
      ['Magnitude', `M${mag.toFixed(1)}`],
      ['Diepte', Number.isFinite(depth) ? `${Math.round(depth)} km` : 'onbekend'],
      ['Locatie', place],
      ['Coördinaten', `${lat?.toFixed(2)}, ${lon?.toFixed(2)}`],
    ];
    if (alert) details.push(['PAGER-alarm', ({ green: 'groen', yellow: 'geel', orange: 'oranje', red: 'rood' } as Record<string, string>)[alert] ?? alert]);
    if (tsunami) details.push(['Tsunami', 'Waarschuwing gemeld, volg lokale instanties']);
    return [{
      id: `usgs:${f.id}`, section: 'rampen' as const, kind: 'aardbeving' as const, sev, lang: 'en' as const,
      title: `M${mag.toFixed(1)} earthquake, ${place}`,
      summary: `Aardbeving met magnitude ${mag.toFixed(1)} op ${Number.isFinite(depth) ? Math.round(depth) + ' km' : 'onbekende'} diepte.`,
      source: 'USGS', url, time: new Date(p.time).toISOString(), place, lat, lon,
      value: `M${mag.toFixed(1)}`, details,
    }];
  });
}

/* ---------- GDACS (RSS met gdacs:-velden) ---------- */
const GDACS_KIND: Record<string, Kind> = { TC: 'storm', FL: 'overstroming', VO: 'vulkaan', DR: 'droogte', WF: 'bosbrand' };
const GDACS_NL: Record<string, string> = { TC: 'Tropische cycloon', FL: 'Overstroming', VO: 'Vulkaan', DR: 'Droogte', WF: 'Bosbrand' };

/** Korte Nederlandse kop; lange landenlijsten (droogte) ingekort tot twee namen plus aantal. */
function gdacsKop(soort: string, niveau: string, country: string): string {
  const landen = country.split(/\s*,\s*/).filter(Boolean);
  const waar = landen.length > 2 ? `${landen.slice(0, 2).join(', ')} en ${landen.length - 2} andere` : landen.join(', ');
  return `${soort}${niveau ? `, ${niveau} alarm` : ''}${waar ? `: ${waar}` : ''}`;
}

export function parseGdacs(body: string): Item[] {
  const items = arr(xml.parse(body)?.rss?.channel?.item);
  return items.flatMap((it: Record<string, unknown>) => {
    const type = text(it['gdacs:eventtype']);
    if (type === 'EQ' || !GDACS_KIND[type]) return []; // bevingen komen van USGS
    const level = text(it['gdacs:alertlevel']).toLowerCase();
    const sev: Severity = level === 'red' ? 'k' : level === 'orange' ? 'w' : 'o';
    const url = safeUrl(text(it.link));
    const time = isoOrNull(it['gdacs:todate']) ?? isoOrNull(it.pubDate);
    if (!url || !time) return [];
    const point = text(it['georss:point']).trim().split(/\s+/).map(Number);
    const geo = it['geo:Point'] as Record<string, unknown> | undefined;
    const lat = Number.isFinite(point[0]) ? point[0] : Number(text(geo?.['geo:lat']));
    const lon = Number.isFinite(point[1]) ? point[1] : Number(text(geo?.['geo:long']));
    const country = text(it['gdacs:country']);
    const severity = stripHtml(text(it['gdacs:severity']));
    const pop = stripHtml(text(it['gdacs:population']));
    const levelNl = ({ red: 'rood', orange: 'oranje', green: 'groen' } as Record<string, string>)[level] ?? level;
    const details: [string, string][] = [['Soort', GDACS_NL[type]], ['Alarmniveau', levelNl || 'onbekend']];
    if (country) details.push(['Land', country]);
    if (severity) details.push(['Ernst', severity]);
    if (pop) details.push(['Getroffen bevolking', pop]);
    return [{
      id: `gdacs:${text(it['gdacs:eventid']) || url}`, section: 'rampen' as const, kind: GDACS_KIND[type], sev,
      lang: 'en' as const, title: stripHtml(text(it.title)), titleNl: gdacsKop(GDACS_NL[type], levelNl, country), summary: clip(stripHtml(text(it.description)), 600),
      source: 'GDACS', url, time, place: country || undefined,
      lat: Number.isFinite(lat) ? lat : undefined, lon: Number.isFinite(lon) ? lon : undefined,
      details,
    }];
  });
}

/* ---------- NASA EONET (JSON) ---------- */
const EONET_KIND: Record<string, Kind> = { wildfires: 'bosbrand', severeStorms: 'storm', volcanoes: 'vulkaan', floods: 'overstroming' };
const EONET_NL: Record<string, string> = { wildfires: 'Bosbrand', severeStorms: 'Zware storm', volcanoes: 'Vulkaan', floods: 'Overstroming' };

export function parseEonet(json: unknown): Item[] {
  const events = arr((json as { events?: unknown[] })?.events) as Array<Record<string, any>>;
  return events.flatMap((e) => {
    const cat = arr(e.categories)[0]?.id as string;
    const kind = EONET_KIND[cat];
    const g = arr(e.geometry).at(-1);
    if (!kind || !g?.date) return [];
    const [lon, lat] = g.type === 'Point' ? g.coordinates : arr(g.coordinates?.[0]?.[0]);
    const url = safeUrl(arr(e.sources)[0]?.url) || safeUrl(e.link);
    if (!url) return [];
    return [{
      id: `eonet:${e.id}`, section: 'rampen' as const, kind, sev: 'o' as const, lang: 'en' as const,
      title: stripHtml(String(e.title ?? '')), summary: '', source: 'NASA EONET', url,
      time: new Date(g.date).toISOString(), lat: Number(lat), lon: Number(lon),
      details: [['Soort', EONET_NL[cat]], ['Laatste waarneming', new Date(g.date).toLocaleString('nl-NL', { timeZone: 'Europe/Amsterdam', dateStyle: 'medium', timeStyle: 'short' })]],
    }];
  });
}

/* ---------- Incidenten uit nieuws (trefwoorden) ---------- */
const INCIDENT = /\b(explosion|explodes|blast|plane crash|train crash|derail(ed|ment)?|collapse[sd]?|mine disaster|stampede|ferry (sinks|capsize)|shipwreck|explosie|ontploffing|neergestort|ontspoord|ingestort|vliegtuigcrash|treinongeluk)\b/i;
const NOT_INCIDENT = /\b(stocks?|shares?|market|bitcoin|crypto|price|prices|sales|popularity|koers|beurs|aandelen)\b/i;
const DEATHS = /\b(kills?|killed|killing|dead|deaths?|dies|died|doden|doodt|omgekomen|dodelijk)\b/i;

/** Wereldnieuws dat over een ongeluk of explosie gaat, ook als incident tonen. */
export function incidentsFromNews(items: Item[]): Item[] {
  return items
    .filter((i) => i.section === 'wereld' && INCIDENT.test(i.title) && !NOT_INCIDENT.test(i.title))
    .map((i) => ({
      ...i, id: `incident:${i.id}`, section: 'rampen' as const, kind: 'incident' as const,
      sev: DEATHS.test(i.title + ' ' + i.summary) ? 'w' as const : 'o' as const,
      details: [['Herkomst', 'Herkend in nieuwsberichten (trefwoorden)'], ['Bron', i.source]],
    }));
}

/** Zelfde verhaal van meerdere bronnen: houd de eerste. */
export function dedupe(items: Item[]): Item[] {
  const seen = new Set<string>();
  return items.filter((i) => {
    const k1 = i.url;
    // Titelsleutel alleen bij genoeg letters/cijfers, anders vallen korte of niet-Latijnse koppen onterecht samen
    const t = i.title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '').slice(0, 60);
    const k2 = t.length >= 12 ? 't:' + t : null;
    if (seen.has(k1) || (k2 && seen.has(k2))) return false;
    seen.add(k1); if (k2) seen.add(k2); return true;
  });
}

/** Gebied uit een adres van Nominatim: streek of gemeente plus provincie of staat, zonder het land. Leeg als er niets bruikbaars is. */
export function gebiedUit(adres: Record<string, string | undefined>): string {
  const klein = adres.county ?? adres.municipality ?? adres.state_district ?? adres.city ?? adres.town ?? '';
  const groot = adres.state ?? adres.region ?? adres.province ?? '';
  return [klein, groot].filter((x, n, a) => x && a.indexOf(x) === n).join(', ');
}

const MAAND = ['januari', 'februari', 'maart', 'april', 'mei', 'juni', 'juli', 'augustus', 'september', 'oktober', 'november', 'december'];
/**
 * Leesbare feiten voor het kaartje van een ramp, uit de details die de bron meegeeft (GDACS: Engelse zinnen).
 * Geeft vakjes (gebied, land, alarmniveau, oppervlak, getroffen mensen) en, als de samenvatting twee datums bevat, een Nederlandse zin over het verloop.
 */
export function rampFeiten(details: [string, string][] = [], samenvatting = ''): { vakjes: [string, string][]; verloop?: string } {
  const d = new Map(details), vakjes: [string, string][] = [];
  const getal = (n: string) => Number(n).toLocaleString('nl-NL');
  for (const k of ['Gebied', 'Land', 'Alarmniveau']) if (d.get(k)) vakjes.push([k, d.get(k)!]);
  const ha = /([\d.]+)\s*ha\b/i.exec(d.get('Ernst') ?? '');
  if (ha) vakjes.push(['Oppervlak', `${getal(ha[1])} hectare`]);
  const pop = /^([\d.]+)\s+people/i.exec(d.get('Getroffen bevolking') ?? '');
  if (pop) vakjes.push(['Getroffen mensen', Number(pop[1]) === 0 ? 'geen in het gebied' : getal(pop[1])]);
  const dag = [...samenvatting.matchAll(/(\d{1,2})\/(\d{1,2})\/(\d{4})/g)].map((m) => `${Number(m[1])} ${MAAND[Number(m[2]) - 1] ?? ''}`.trim());
  return { vakjes, verloop: dag.length >= 2 ? `Begonnen op ${dag[0]}, voor het laatst gezien op ${dag[1]}.` : undefined };
}
