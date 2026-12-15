// Tijdelijke proef: wat antwoordt ipcamlive? Wordt weer verwijderd.
import { readFileSync } from 'node:fs';
import { streamAdres, type LiveData } from '../lib/live.ts';
const data = JSON.parse(readFileSync('public/data/live.json', 'utf8')) as LiveData;
const kop = { 'User-Agent': 'world-guard (github.com/unlucky89lj/world-guard)' };
const browser = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36', Accept: 'text/html' };
const kort = async (url: string, h: Record<string, string>) => { try { const r = await fetch(url, { headers: h, signal: AbortSignal.timeout(10_000) }); const t = (await r.text()).replace(/\s+/g, ' '); return `${r.status} ${t.length} emb=${/cannot be embedded/i.test(t)} ${t.length < 500 ? t : ''}`; } catch (e) { return 'FOUT ' + String(e).slice(0, 50); } };
for (const c of data.cams.filter((c) => c.live && /^\d+$/.test(c.id))) {
  try {
    const pagina = `https://webcams.windy.com/webcams/stream/${c.id}`;
    const adres = streamAdres(await (await fetch(pagina, { headers: kop, signal: AbortSignal.timeout(10_000) })).text());
    if (!adres || !adres.includes('ipcamlive.com')) continue;
    const u = new URL(adres.replace(/&amp;/g, '&'));
    const alias = u.searchParams.get('alias') ?? '';
    console.log(`PROEF ${c.id} ${u.hostname} sleutels=${[...u.searchParams.keys()].join(',')} alias=${alias}`);
    console.log(`PROEF ${c.id} speler: ${await kort(u.href, { ...browser, Referer: 'https://webcams.windy.com/' })}`);
    if (alias) console.log(`PROEF ${c.id} staat: ${await kort(`https://ipcamlive.com/player/getcamerastreamstate.php?alias=${encodeURIComponent(alias)}`, { ...browser, Referer: u.href })}`);
  } catch { /* overslaan */ }
}
