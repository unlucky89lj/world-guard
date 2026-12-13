import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dedupe, incidentsFromNews, parseEonet, parseGdacs, parseRss, parseUsgs, safeUrl, stripHtml } from '../lib/parse.ts';

const now = new Date().toUTCString();

test('RSS 2.0 met CDATA, HTML en Google News-achtervoegsel', () => {
  const xml = `<?xml version="1.0"?><rss version="2.0"><channel>
    <item><title><![CDATA[Car bomb in Kyiv kills three officers - Reuters]]></title>
      <link>https://news.google.com/rss/articles/abc</link>
      <description><![CDATA[<a href="x">Car bomb</a>&nbsp;in central Kyiv]]></description>
      <pubDate>${now}</pubDate></item>
    <item><title>Kwaadaardige link</title><link>javascript:alert(1)</link><pubDate>${now}</pubDate></item>
  </channel></rss>`;
  const items = parseRss(xml, { name: 'Reuters', url: '', section: 'wereld', lang: 'en', stripSuffix: /\s+-\s+Reuters$/ });
  assert.equal(items.length, 1, 'javascript:-link wordt geweigerd');
  assert.equal(items[0].title, 'Car bomb in Kyiv kills three officers');
  assert.equal(items[0].summary, 'Car bomb in central Kyiv');
  assert.equal(items[0].section, 'wereld');
});

test('Atom (The Verge)', () => {
  const xml = `<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom">
    <entry><title type="html">New AI model &amp; chips</title>
      <link rel="alternate" type="text/html" href="https://www.theverge.com/ai/1"/>
      <published>2026-12-12T09:00:00Z</published><summary type="html">&lt;p&gt;Short&lt;/p&gt;</summary></entry>
  </feed>`;
  const [it] = parseRss(xml, { name: 'The Verge', url: '', section: 'tech', lang: 'en' });
  assert.equal(it.title, 'New AI model & chips');
  assert.equal(it.url, 'https://www.theverge.com/ai/1');
  assert.equal(it.summary, 'Short');
});

test('USGS: ernst uit magnitude, alarm en tsunami', () => {
  const f = (id: string, mag: number, extra = {}) => ({ id, properties: { mag, place: 'Fiji', time: Date.now(), url: 'https://earthquake.usgs.gov/x', ...extra }, geometry: { coordinates: [178.8, -17.7, 10] } });
  const items = parseUsgs({ features: [f('a', 4.6), f('b', 5.6), f('c', 6.7), f('d', 4.9, { tsunami: 1 }), f('e', 5, { alert: 'orange' })] });
  assert.deepEqual(items.map((i) => i.sev), ['o', 'w', 'k', 'w', 'k']);
  assert.equal(items[2].value, 'M6.7');
  assert.equal(items[0].lat, -17.7);
});

test('GDACS: bevingen overgeslagen, alarmniveau naar ernst', () => {
  const xml = `<rss xmlns:gdacs="x" xmlns:georss="y"><channel>
    <item><title>Orange flood alert in Brazil</title><link>https://www.gdacs.org/report.aspx?eventid=1</link>
      <pubDate>${now}</pubDate><gdacs:eventtype>FL</gdacs:eventtype><gdacs:alertlevel>Orange</gdacs:alertlevel>
      <gdacs:country>Brazil</gdacs:country><gdacs:eventid>1</gdacs:eventid><georss:point>-23.5 -46.6</georss:point></item>
    <item><title>Green earthquake</title><link>https://www.gdacs.org/2</link><pubDate>${now}</pubDate>
      <gdacs:eventtype>EQ</gdacs:eventtype><gdacs:alertlevel>Green</gdacs:alertlevel></item>
  </channel></rss>`;
  const items = parseGdacs(xml);
  assert.equal(items.length, 1);
  assert.equal(items[0].kind, 'overstroming');
  assert.equal(items[0].sev, 'w');
  assert.equal(items[0].lat, -23.5);
  assert.equal(items[0].titleNl, 'Overstroming, oranje alarm: Brazil');
  assert.ok(items[0].details?.some(([k, v]) => k === 'Alarmniveau' && v === 'oranje'));
});

test('EONET: categorie naar soort, laatste positie', () => {
  const items = parseEonet({ events: [{ id: 'E1', title: 'Wildfire X', categories: [{ id: 'wildfires' }], sources: [{ url: 'https://inciweb.nwcg.gov/1' }], geometry: [{ date: '2026-12-10T00:00:00Z', type: 'Point', coordinates: [1, 2] }, { date: '2026-12-11T00:00:00Z', type: 'Point', coordinates: [146, -36] }] }, { id: 'E2', title: 'Iceberg', categories: [{ id: 'seaLakeIce' }], geometry: [] }] });
  assert.equal(items.length, 1);
  assert.equal(items[0].kind, 'bosbrand');
  assert.equal(items[0].lon, 146);
});

test('Incidenten uit nieuws, zonder beursnieuws', () => {
  const base = { section: 'wereld' as const, kind: 'nieuws' as const, sev: 'o' as const, lang: 'en' as const, summary: '', source: 'BBC', url: 'https://bbc.co.uk/1', time: new Date().toISOString() };
  const inc = incidentsFromNews([
    { ...base, id: '1', title: 'Factory explosion kills 12 in Hunan' },
    { ...base, id: '2', title: 'Bitcoin price explosion surprises market' },
    { ...base, id: '3', title: 'Train derailed near Lyon, no injuries' },
  ]);
  assert.deepEqual(inc.map((i) => [i.title.slice(0, 7), i.sev]), [['Factory', 'w'], ['Train d', 'o']]);
});

test('dedupe en hulpfuncties', () => {
  const a = { id: '1', section: 'wereld' as const, kind: 'nieuws' as const, sev: 'o' as const, lang: 'en' as const, summary: '', source: 'A', url: 'https://a/1', time: '', title: 'Same story here' };
  assert.equal(dedupe([a, { ...a, url: 'https://b/2', source: 'B' }]).length, 1);
  assert.equal(safeUrl('data:text/html,x'), '');
  assert.equal(stripHtml('<b>Hi</b> &amp; <script>x()</script>bye'), 'Hi & bye');
});

test('GDACS inkorten: oranje/rood altijd, groen alleen recent en maximaal 20', async () => {
  const { trimGdacs } = await import('../lib/sources.ts');
  const mk = (sev: 'k' | 'w' | 'o', hoursAgo: number, n: number) => ({ id: `${sev}${n}`, section: 'rampen' as const, kind: 'droogte' as const, sev, lang: 'en' as const, title: 't', summary: '', source: 'GDACS', url: 'https://x', time: new Date(Date.now() - hoursAgo * 3_600_000).toISOString() });
  const items = [mk('w', 900, 0), mk('k', 2000, 1), ...Array.from({ length: 30 }, (_, n) => mk('o', n, n + 2)), mk('o', 200, 99)];
  const out = trimGdacs(items);
  assert.equal(out.filter((i) => i.sev !== 'o').length, 2);
  assert.equal(out.filter((i) => i.sev === 'o').length, 20);
  assert.ok(!out.some((i) => i.id === 'o99'));
});

test('hex-entiteiten en dedupe met korte of niet-Latijnse koppen', () => {
  assert.equal(stripHtml('It&#x27;s &#X2014; ok'), 'It’s'.replace('’', "'") + ' — ok');
  const base = { section: 'wereld' as const, kind: 'nieuws' as const, sev: 'o' as const, lang: 'en' as const, summary: '', source: 'A', time: '' };
  const items = [
    { ...base, id: '1', url: 'https://a/1', title: 'Брифинг' },
    { ...base, id: '2', url: 'https://a/2', title: 'Брифинг' },          // te kort: niet op titel ontdubbelen
    { ...base, id: '3', url: 'https://a/3', title: 'Землетрясение в Японии сегодня' },
    { ...base, id: '4', url: 'https://b/4', title: 'Землетрясение в Японии сегодня' }, // zelfde lange kop: weg
  ];
  assert.deepEqual(dedupe(items).map((i) => i.id), ['1', '2', '3']);
});

test('foutmeldingen van bronnen zijn Nederlands', async () => {
  const { foutNl } = await import('../lib/sources.ts');
  assert.equal(foutNl(Object.assign(new Error('The operation was aborted due to timeout'), { name: 'TimeoutError' })), 'geen antwoord binnen 8 seconden');
  assert.equal(foutNl(new Error('server gaf foutcode 503')), 'server gaf foutcode 503');
  assert.equal(foutNl(new SyntaxError('Unexpected token <')), 'antwoord kon niet worden gelezen');
  assert.equal(foutNl(new TypeError('fetch failed')), 'verbinding mislukt');
});

test('GDACS: lange landenlijst wordt ingekort in de Nederlandse kop', () => {
  const xml = `<rss><channel><item><title>Drought</title><link>https://www.gdacs.org/3</link>
    <pubDate>${now}</pubDate><gdacs:eventtype>DR</gdacs:eventtype><gdacs:alertlevel>Orange</gdacs:alertlevel>
    <gdacs:country>Ethiopia, Kenya, Nigeria, Rwanda, Somalia</gdacs:country><gdacs:eventid>3</gdacs:eventid></item></channel></rss>`;
  assert.equal(parseGdacs(xml)[0].titleNl, 'Droogte, oranje alarm: Ethiopia, Kenya en 3 andere');
});
