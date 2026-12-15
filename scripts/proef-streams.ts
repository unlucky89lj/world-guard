// Tijdelijke proef: wat antwoorden de spelers op een gewoon verzoek? Wordt weer verwijderd.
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
    let regel = `PROEF ${c.id} ${u.hostname}${u.pathname}`;
    try {
      const sp = await fetch(adres, { headers: { ...kop, Referer: pagina }, signal: AbortSignal.timeout(10_000) });
      const t = await sp.text();
      regel += ` ${sp.status} ${t.length} [${[...new Set(t.match(/embedded|deleted|not found|offline|unavailable|not available|error/gi) ?? [])].join(',')}] xfo=${sp.headers.get('x-frame-options') ?? '-'}`;
      if (t.length < 400) regel += ' TEKST: ' + t.replace(/\s+/g, ' ');
    } catch (e) { regel += ' FOUT ' + String(e).slice(0, 60); }
    const alias = u.hostname.endsWith('ipcamlive.com') ? u.searchParams.get('alias') : null;
    if (alias) {
      try { regel += ' STAAT: ' + (await (await fetch(`https://ipcamlive.com/player/getcamerastreamstate.php?alias=${encodeURIComponent(alias)}`, { headers: kop, signal: AbortSignal.timeout(10_000) })).text()).replace(/\s+/g, ' ').slice(0, 260); }
      catch (e) { regel += ' STAATFOUT ' + String(e).slice(0, 60); }
    }
    console.log(regel);
  } catch { /* overslaan */ }
}
