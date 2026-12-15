// Tijdelijke proef: wat antwoorden de spelers? Wordt weer verwijderd.
import { readFileSync } from 'node:fs';
import { streamAdres, type LiveData } from '../lib/live.ts';
const data = JSON.parse(readFileSync('public/data/live.json', 'utf8')) as LiveData;
const kop = { 'User-Agent': 'world-guard (github.com/unlucky89lj/world-guard)' };
for (const c of data.cams.filter((c) => c.live && /^\d+$/.test(c.id))) {
  try {
    const pagina = `https://webcams.windy.com/webcams/stream/${c.id}`;
    const adres = streamAdres(await (await fetch(pagina, { headers: kop, signal: AbortSignal.timeout(10_000) })).text());
    if (!adres) continue;
    const u = new URL(adres);
    let regel = `PROEF ${c.id} ${u.hostname}${u.pathname.slice(0, 40)}`;
    try {
      const sp = await fetch(adres, { headers: { ...kop, Referer: pagina }, signal: AbortSignal.timeout(10_000) });
      const t = (await sp.text()).replace(/\s+/g, ' ');
      const rond = (w: RegExp) => { const m = w.exec(t); return m ? ` «${t.slice(Math.max(0, m.index - 70), m.index + 90)}»` : ''; };
      regel += ` ${sp.status} ${t.length} xfo=${sp.headers.get('x-frame-options') ?? '-'}${rond(/cannot be embedded/i)}${rond(/camera deleted/i)}${rond(/streamavailable|offline/i)}`;
      if (t.length < 300) regel += ' TEKST: ' + t;
    } catch (e) { regel += ' FOUT ' + String(e).slice(0, 60); }
    const alias = u.hostname.endsWith('ipcamlive.com') ? u.searchParams.get('alias') : null;
    if (alias) {
      try { regel += ' STAAT: ' + (await (await fetch(`https://ipcamlive.com/player/getcamerastreamstate.php?alias=${encodeURIComponent(alias)}`, { headers: kop, signal: AbortSignal.timeout(10_000) })).text()).replace(/\s+/g, ' ').slice(0, 200); }
      catch (e) { regel += ' STAATFOUT ' + String(e).slice(0, 60); }
    }
    console.log(regel);
  } catch { /* overslaan */ }
}
