'use client';
import type { Nieuwsupdate } from '../lib/live.ts';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FeedResponse, Item, Section } from '../lib/types.ts';
import { ago, BASE, clock, headline, kindColor, kindLabel, kindShort, SEV_LABEL } from '../lib/format.ts';
import WorldMap from './WorldMap.tsx';
import { CONFLICTEN, conflictVan } from '../lib/conflicten.ts';
import Detail from './Detail.tsx';
import LogoLoop from './reactbits/LogoLoop.tsx';
import CountUp from './CountUp.tsx';

const REFRESH_MS = 2 * 60_000;
const STALE_MS = 25 * 60_000; // data wordt elke ~10 min vernieuwd; ouder dan dit = waarschuwen
const SEV_ORDER = { k: 0, w: 1, o: 2 } as const;
const TABS: { id: Section; label: string }[] = [
  { id: 'rampen', label: 'Rampen' }, { id: 'wereld', label: 'Wereld' }, { id: 'tech', label: 'Tech en AI' },
];

const Refresh = ({ spin }: { spin?: boolean }) => (
  <svg className={spin ? 'spin' : undefined} aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M20 11a8 8 0 1 0-2.3 5.7" /><path d="M20 4v7h-7" /></svg>
);

/** ingebed: als weergave Nieuws binnen de gezamenlijke pagina; die heeft zelf al de titel en de knoppen. */
export default function Dashboard({ ingebed = false, update = null }: { ingebed?: boolean; update?: Nieuwsupdate | null }) {
  const Kader: React.ElementType = ingebed ? 'div' : 'main'; // ingebed zit al in het hoofdgebied van de gezamenlijke pagina: maar één main per pagina
  const [data, setData] = useState<FeedResponse | null>(null);
  const [status, setStatus] = useState<'loading' | 'ok' | 'error'>('loading');
  const [now, setNow] = useState(0); // 0 = nog niet in de browser; voorkomt verschil met de server-render
  const [tab, setTab] = useState<Section>('rampen');
  const [kind, setKind] = useState<string>('alles');
  const [q, setQ] = useState('');
  const [selId, setSelId] = useState<string | null>(null);
  const [hoverId, setHoverId] = useState<string | null>(null);
  const [showAll, setShowAll] = useState<Record<Section, boolean>>({ rampen: false, wereld: false, tech: false });
  const seen = useRef<Set<string> | null>(null);
  const [fresh, setFresh] = useState<Set<string>>(new Set());
  const lastLoad = useRef(0);
  const close = useCallback(() => setSelId(null), []);

  const etag = useRef('');
  const load = useCallback(async () => {
    setStatus('loading');
    try {
      // Alleen binnenhalen als het bestand veranderd is (ETag); bij 'niet gewijzigd' blijft staan wat er stond
      const res = await fetch(`${BASE}/data/feeds.json?t=${Date.now()}`, { cache: 'no-store', headers: etag.current ? { 'If-None-Match': etag.current } : {} });
      if (res.status === 304) { setStatus('ok'); return; }
      if (!res.ok) throw new Error(String(res.status));
      etag.current = res.headers.get('ETag') ?? '';
      const json = (await res.json()) as FeedResponse;
      const ids = new Set(json.items.map((i) => i.id));
      // Nieuwe items alleen markeren na de eerste keer laden
      if (seen.current) setFresh(new Set([...ids].filter((id) => !seen.current!.has(id))));
      seen.current = ids;
      setData(json);
      setStatus('ok');
      lastLoad.current = Date.now();
    } catch {
      setStatus('error');
    }
  }, []);

  useEffect(() => {
    setNow(Date.now());
    load();
    const t = setInterval(load, REFRESH_MS);
    const c = setInterval(() => setNow(Date.now()), 30_000);
    const vis = () => { if (!document.hidden && Date.now() - lastLoad.current > 60_000) load(); };
    document.addEventListener('visibilitychange', vis);
    return () => { clearInterval(t); clearInterval(c); document.removeEventListener('visibilitychange', vis); };
  }, [load]);

  const items = data?.items ?? [];
  const [conf, setConf] = useState(''); // id van het gekozen conflict, leeg = alle wereldberichten
  const query = q.trim().toLowerCase();
  const match = useCallback((i: Item) => !query
    || [i.title, i.titleNl, i.place, i.source, i.summary].some((s) => s?.toLowerCase().includes(query)), [query]);

  // Conflicten waar nu nieuws over is, met het aantal berichten; een knop laat alleen die berichten zien
  const perConflict = useMemo(() => {
    const n = new Map<string, number>();
    for (const i of items) if (i.section === 'wereld') { const c = conflictVan(`${i.title} ${i.summary}`); if (c) n.set(c.id, (n.get(c.id) ?? 0) + 1); }
    return CONFLICTEN.filter((c) => n.has(c.id)).map((c) => ({ ...c, n: n.get(c.id)! })).sort((a, b) => b.n - a.n);
  }, [items]);

  const bySection = useMemo(() => {
    const out: Record<Section, Item[]> = { rampen: [], wereld: [], tech: [] };
    for (const i of items) if (match(i) && (i.section !== 'rampen' || kind === 'alles' || i.kind === kind)
      && (i.section !== 'wereld' || !conf || conflictVan(`${i.title} ${i.summary}`)?.id === conf)) out[i.section].push(i);
    // Kritiek bovenaan, daarna op tijd: waarschuwingen van dagen oud (droogte) hielden anders het nieuws van vandaag onderaan
    out.rampen.sort((a, b) => Number(b.sev === 'k') - Number(a.sev === 'k') || Date.parse(b.time) - Date.parse(a.time));
    out.wereld.sort((a, b) => Date.parse(b.time) - Date.parse(a.time));
    out.tech.sort((a, b) => Date.parse(b.time) - Date.parse(a.time));
    return out;
  }, [items, match, kind, conf]);

  const rampen = items.filter((i) => i.section === 'rampen');
  const kinds = [...new Set(rampen.map((i) => i.kind))].sort();
  const crit = rampen.filter((i) => i.sev === 'k').length;
  const warn = rampen.filter((i) => i.sev === 'w').length;
  const maxQuake = rampen.filter((i) => i.kind === 'aardbeving' && i.value).map((i) => parseFloat(i.value!.slice(1))).sort((a, b) => b - a)[0];
  const srcOk = data?.sources.filter((s) => s.ok).length ?? 0;
  const urgent = rampen.filter((i) => i.sev !== 'o').sort((a, b) => SEV_ORDER[a.sev] - SEV_ORDER[b.sev]);
  const selected = items.find((i) => i.id === selId) ?? null;
  const stale = !!data && now > 0 && now - Date.parse(data.generatedAt) > STALE_MS;

  const list = (sec: Section) => {
    const rows = bySection[sec];
    if (!data && status !== 'error') return [0, 1, 2, 3].map((n) => <li key={n} className="skel" aria-hidden="true" />);
    if (!rows.length) return <li className="empty">{query || kind !== 'alles' ? 'Geen meldingen voor dit filter.' : 'Geen berichten in de afgelopen 24 uur.'}</li>;
    const limit = showAll[sec] ? 60 : sec === 'rampen' ? 8 : 10;
    const shown = rows.slice(0, limit).map((i) => (
      <li key={i.id} className={fresh.has(i.id) ? 'new' : undefined}>
        <button className="row" data-sel={selId === i.id} aria-haspopup="dialog" onClick={() => setSelId(i.id)}
          {...(sec === 'rampen' ? { onMouseEnter: () => setHoverId(i.id), onMouseLeave: () => setHoverId(null), onFocus: () => setHoverId(i.id), onBlur: () => setHoverId(null) } : {})}>
          {sec === 'rampen' && <span className={`v sev-${i.sev}${i.value ? '' : ' word'}`} aria-hidden="true">{i.value ?? kindShort(i.kind)}</span>}
          <span style={{ minWidth: 0 }}>
            <span className={`k ${sec === 'rampen' ? 'kick-' + i.sev : 'kick-' + sec}`}>
              {sec === 'rampen' ? `${kindLabel(i.kind)}${i.sev !== 'o' ? ', ' + SEV_LABEL[i.sev] : ''}` : i.source}
              {sec === 'wereld' && conflictVan(`${i.title} ${i.summary}`) && <span className="conflictlabel"> · {conflictVan(`${i.title} ${i.summary}`)!.naam}</span>}
            </span>
            <span className="t">{headline(i)}</span>
            {i.titleNl && i.titleNl !== i.title && <span className="orig" lang="en">{i.title}</span>}
            <span className="m">{[sec === 'rampen' && i.place && !i.title.includes(i.place) && !headline(i).includes(i.place) ? i.place : null /* staat de plaats al in de kop, dan niet nog eens */, sec === 'rampen' ? i.source : null, ago(i.time, now)].filter(Boolean).join(', ')}</span>
          </span>
        </button>
      </li>
    ));
    if (rows.length > limit || showAll[sec]) shown.push(
      <li key="more"><button className="more" onClick={() => setShowAll((s) => ({ ...s, [sec]: !s[sec] }))}>
        {showAll[sec] ? 'Toon minder' : `Toon alle ${rows.length}`}
      </button></li>);
    return shown;
  };

  const count = (sec: Section) => (sec === 'rampen' ? `${bySection.rampen.length} meldingen` : `${bySection[sec].length} berichten, 24 uur`);

  return (
    <>
      <a className="skip" href="#meldingen" inert={!!selected}>Naar de meldingen</a>
      <header className="top" inert={!!selected}>
        {!ingebed && <h1>World Guard</h1>}
        <div className="clocks num">
          <span>Amsterdam <strong>{now ? clock(now, 'Europe/Amsterdam') : '--:--'}</strong></span>
          <span className="utc">UTC <strong>{now ? clock(now, 'UTC') : '--:--'}</strong></span>
        </div>
        <div className="live" data-state={stale ? 'error' : status} role="status">
          <i aria-hidden="true" />
          <span className="txt">
            {status === 'error' ? 'Verbinding mislukt, probeer opnieuw' : !data ? 'Laden…'
              : `${stale ? 'Verouderd' : 'Actueel'}, bijgewerkt ${ago(data.generatedAt, now)}`}
          </span>
        </div>
        {!ingebed && <a className="btn" href={`${BASE}/live/`}>Live kaart</a>}
        <button className="btn" onClick={load} disabled={status === 'loading'} aria-label="Vernieuwen">
          <Refresh spin={status === 'loading'} /><span className="txt">Vernieuwen</span>
        </button>
      </header>

      <div className="ticker" inert={!!selected}>
        {urgent.length > 0 ? (
          <LogoLoop
            logos={urgent.map((i) => ({
              node: <span className="tick"><i style={{ background: kindColor(i.kind) }} />{headline(i)}</span>,
              title: headline(i),
            }))}
            speed={40} gap={40} logoHeight={26} pauseOnHover fadeOut fadeOutColor="#0E1013" ariaLabel="Urgente meldingen"
          />
        ) : (
          <span className="tick quiet">{data ? 'Geen urgente meldingen op dit moment' : 'Meldingen laden…'}</span>
        )}
      </div>

      <Kader className="wrap" inert={!!selected}>
        <section className="kpis" aria-label="Kerncijfers">
          <div className="kpi"><b className={crit ? 'sev-k' : undefined}><CountUp to={crit} /></b><span>{crit === 1 ? 'kritieke melding' : 'kritieke meldingen'}</span></div>
          <div className="kpi"><b className={warn ? 'sev-w' : undefined}><CountUp to={warn} /></b><span>waarschuwingen</span></div>
          <div className="kpi"><b>{maxQuake ? `M${maxQuake.toFixed(1)}` : data ? 'geen' : '…'}</b><span>zwaarste beving, 24 uur</span></div>
          <div className="kpi src"><b>{data ? `${srcOk}/${data.sources.length}` : '…'}</b><span>bronnen bereikbaar</span></div>
        </section>
        {update && (
          <details className="nieuwsupdate" open>
            <summary><h2>Nieuwsupdate</h2><span>van {new Date(update.tijd).toLocaleString('nl-NL', { weekday: 'long', hour: '2-digit', minute: '2-digit' })}, samengesteld door Claude</span></summary>
            {update.conclusie && <p className="nu-conclusie">{update.conclusie}</p>}
            <div className="nu-kolommen">
              {([['rampen', 'Rampen en incidenten', 'Ramp', 'var(--crit)'], ['wereld', 'Wereldnieuws', 'Wereld', 'var(--world)'], ['tech', 'Tech en AI', 'Tech', 'var(--tech)']] as const).map(([id, titel, kort, kleur]) => (
                <section key={id} aria-label={titel}>
                  <h3 style={{ borderColor: kleur }}>{titel}</h3>
                  {update[id].length === 0 && <p className="nu-leeg">Niets nieuws in dit uur.</p>}
                  <ol>
                    {update[id].map((i, n) => (
                      <li key={n}>
                        <strong><span style={{ color: kleur }}>{kort} #{n + 1}</span> {i.kop}</strong>
                        <p>{i.tekst}</p>
                        <small>{i.url ? <a href={i.url} target="_blank" rel="noopener noreferrer">{i.bron || 'Bron'}</a> : i.bron}{i.leeftijd && ` · ${i.leeftijd}`}</small>
                      </li>
                    ))}
                  </ol>
                </section>
              ))}
            </div>
          </details>
        )}

        <WorldMap items={kind === 'alles' ? rampen : rampen.filter((i) => i.kind === kind)} onSelect={setSelId} activeId={hoverId ?? selId} />

        <nav className="tabs" aria-label="Secties">
          {TABS.map((t) => (
            <button key={t.id} aria-pressed={tab === t.id} aria-controls={`sectie-${t.id}`} onClick={() => setTab(t.id)}>
              {t.label} <span className="num">{bySection[t.id].length}</span>
            </button>
          ))}
        </nav>

        <div className="tools" data-tab={tab}>
          <label className="search">
            <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><circle cx="11" cy="11" r="7" /><path d="m20 20-4-4" /></svg>
            <input type="search" aria-label="Zoek in alle meldingen" placeholder="Zoek in alle meldingen" value={q} onChange={(e) => setQ(e.target.value)} />
          </label>
          <div className="chips" role="group" aria-label="Rampen filteren op soort">
            {['alles', ...kinds].map((k) => (
              <button key={k} className="chip" aria-pressed={kind === k} onClick={() => setKind(k)}>{k !== 'alles' && <i className="dot" style={{ background: kindColor(k) }} aria-hidden="true" />}{k === 'alles' ? 'Alles' : kindLabel(k)}</button>
            ))}
          </div>
        </div>

        {perConflict.length > 0 && (
          <div className="chips conflictknoppen" role="group" aria-label="Wereldnieuws filteren op conflict">
            <span className="chipkop">Conflicten in het nieuws</span>
            {perConflict.map((c) => (
              <button key={c.id} className="chip" aria-pressed={conf === c.id} onClick={() => setConf(conf === c.id ? '' : c.id)} title={conf === c.id ? 'Alle wereldberichten tonen' : 'Alleen berichten over dit conflict'}>
                <i className="dot" style={{ background: '#FF4D8D' }} aria-hidden="true" />{c.naam} <span className="num">{c.n}</span>
              </button>
            ))}
          </div>
        )}

        <div className="cols" id="meldingen" tabIndex={-1}>
          {TABS.map((t) => (
            <section key={t.id} id={`sectie-${t.id}`} className={`col${tab === t.id ? ' active' : ''}`} aria-labelledby={`kop-${t.id}`}>
              <h2 id={`kop-${t.id}`}>{t.id === 'rampen' ? 'Rampen en incidenten' : t.label}<small className="num">{count(t.id)}</small></h2>
              {status === 'error' && !data && <p className="err">De feeds konden niet worden geladen. Controleer je verbinding en kies Vernieuwen.</p>}
              <ul className="list">{list(t.id)}</ul>
            </section>
          ))}
        </div>

        {data && (
          <footer className="foot">
            <details>
              <summary>Bronnen: {srcOk} van {data.sources.length} bereikbaar</summary>
              <ul>{data.sources.map((s, n) => <li key={n}>{s.name}: {s.ok ? `${s.count} berichten` : `niet bereikbaar (${s.error})`}</li>)}</ul>
            </details>
          </footer>
        )}
      </Kader>

      {selected && <Detail item={selected} now={now} onClose={close} />}
    </>
  );
}
