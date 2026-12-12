import { dedupe, incidentsFromNews, parseEonet, parseGdacs, parseRss, parseUsgs, type FeedDef } from './parse.ts';
import type { Item, SourceStatus } from './types.ts';

const GN = (q: string) =>
  `https://news.google.com/rss/search?q=${encodeURIComponent(q)}&hl=en-US&gl=US&ceid=US:en`;

export const NEWS_FEEDS: FeedDef[] = [
  { name: 'NOS', url: 'https://feeds.nos.nl/nosnieuwsbuitenland', section: 'wereld', lang: 'nl' },
  { name: 'NOS', url: 'https://feeds.nos.nl/nosnieuwsalgemeen', section: 'wereld', lang: 'nl' },
  { name: 'BBC', url: 'https://feeds.bbci.co.uk/news/world/rss.xml', section: 'wereld', lang: 'en' },
  { name: 'Al Jazeera', url: 'https://www.aljazeera.com/xml/rss/all.xml', section: 'wereld', lang: 'en' },
  // Reuters heeft sinds 2020 geen eigen RSS meer; Google News-zoekfeed op reuters.com
  { name: 'Reuters', url: GN('when:24h site:reuters.com/world'), section: 'wereld', lang: 'en', stripSuffix: /\s+-\s+Reuters$/ },
  { name: 'TechCrunch', url: 'https://techcrunch.com/feed/', section: 'tech', lang: 'en' },
  { name: 'TechCrunch AI', url: 'https://techcrunch.com/category/artificial-intelligence/feed/', section: 'tech', lang: 'en' },
  { name: 'Ars Technica', url: 'https://feeds.arstechnica.com/arstechnica/index', section: 'tech', lang: 'en' },
  { name: 'The Verge', url: 'https://www.theverge.com/rss/index.xml', section: 'tech', lang: 'en' },
  { name: 'NOS Tech', url: 'https://feeds.nos.nl/nosnieuwstech', section: 'tech', lang: 'nl' },
];

const USGS = 'https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/4.5_day.geojson';
const GDACS = 'https://www.gdacs.org/xml/rss.xml';
const EONET = 'https://eonet.gsfc.nasa.gov/api/v3/events?status=open&days=7&limit=60';

const UA = { 'User-Agent': 'SituationRoom/1.0 (persoonlijk nieuwsdashboard)' };

async function get(url: string, timeoutMs = 8000): Promise<Response> {
  const res = await fetch(url, { headers: UA, signal: AbortSignal.timeout(timeoutMs), cache: 'no-store' });
  if (!res.ok) throw new Error(`server gaf foutcode ${res.status}`);
  return res;
}

const HOUR = 3_600_000;
const within = (ms: number) => (i: Item) => Date.now() - Date.parse(i.time) <= ms;

/** GDACS levert alle lopende events (ook maandenlange groene droogtes): oranje/rood altijd, groen alleen recent en beperkt. */
export function trimGdacs(items: Item[]): Item[] {
  const green = items.filter((i) => i.sev === 'o' && within(72 * HOUR)(i))
    .sort((a, b) => Date.parse(b.time) - Date.parse(a.time)).slice(0, 20);
  return [...items.filter((i) => i.sev !== 'o'), ...green];
}

/** Foutmelding van fetch of parser omzetten naar begrijpelijk Nederlands. */
export function foutNl(err: unknown): string {
  const e = err as { name?: string; message?: string } | null;
  if (e?.name === 'TimeoutError' || e?.name === 'AbortError') return 'geen antwoord binnen 8 seconden';
  if (e?.message?.startsWith('server gaf foutcode')) return e.message;
  if (e instanceof SyntaxError) return 'antwoord kon niet worden gelezen';
  return 'verbinding mislukt';
}

export async function collect(): Promise<{ items: Item[]; sources: SourceStatus[] }> {
  type Job = { name: string; run: () => Promise<Item[]> };
  const jobs: Job[] = [
    { name: 'USGS', run: async () => parseUsgs(await (await get(USGS)).json()) },
    { name: 'GDACS', run: async () => trimGdacs(parseGdacs(await (await get(GDACS)).text())) },
    { name: 'NASA EONET', run: async () => parseEonet(await (await get(EONET)).json()).filter(within(72 * HOUR)).slice(0, 15) },
    ...NEWS_FEEDS.map((def) => ({
      name: `${def.name}${def.url.includes('algemeen') ? ' algemeen' : ''}`,
      run: async () => parseRss(await (await get(def.url)).text(), def).filter(within(24 * HOUR)).slice(0, 25),
    })),
  ];

  const settled = await Promise.allSettled(jobs.map((j) => j.run()));
  const sources: SourceStatus[] = [];
  let all: Item[] = [];
  settled.forEach((r, i) => {
    if (r.status === 'fulfilled') { all = all.concat(r.value); sources.push({ name: jobs[i].name, ok: true, count: r.value.length }); }
    else sources.push({ name: jobs[i].name, ok: false, count: 0, error: foutNl(r.reason) });
  });

  all = all.filter((i) => i.section !== 'rampen' || within(48 * HOUR)(i) || i.source === 'GDACS' || i.source === 'NASA EONET');
  const items = dedupe([...all, ...incidentsFromNews(all)]);
  return { items, sources };
}
