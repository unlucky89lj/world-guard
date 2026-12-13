'use client';
import 'leaflet/dist/leaflet.css';
import { useEffect, useRef, useState } from 'react';
import type { Map as LMap, LayerGroup } from 'leaflet';
import type { FeedResponse } from '../lib/types.ts';
import type { LiveData } from '../lib/live.ts';
import { ago, BASE, headline, kindColor, kindLabel } from '../lib/format.ts';

type LayerId = 'rampen' | 'vliegtuigen' | 'schepen' | 'webcams';
const LAYERS: { id: LayerId; label: string; color: string }[] = [
  { id: 'rampen', label: 'Rampen', color: '#FF3B2F' },
  { id: 'vliegtuigen', label: 'Vliegtuigen', color: '#E8B48A' },
  { id: 'schepen', label: 'Schepen', color: '#5FD4E4' },
  { id: 'webcams', label: 'Webcams', color: '#9AE66E' },
];
const SEV_R = { k: 9, w: 7, o: 4 } as const;

/** Pop-up zonder innerHTML: alle tekst komt van buiten. */
function pop(title: string, lines: string[], link?: [string, string], img?: string) {
  const d = document.createElement('div');
  d.className = 'pop';
  const h = d.appendChild(document.createElement('strong')); h.textContent = title;
  if (img) { const i = d.appendChild(document.createElement('img')); i.src = img; i.alt = ''; i.loading = 'lazy'; i.width = 240; i.height = 135; }
  for (const l of lines.filter(Boolean)) d.appendChild(document.createElement('span')).textContent = l;
  if (link) { const a = d.appendChild(document.createElement('a')); a.href = link[0]; a.textContent = link[1]; a.target = '_blank'; a.rel = 'noopener noreferrer'; }
  return d;
}

export default function LiveMap() {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<LMap | null>(null);
  const groups = useRef<Partial<Record<LayerId, LayerGroup>>>({});
  const [on, setOn] = useState<Record<LayerId, boolean>>({ rampen: true, vliegtuigen: true, schepen: true, webcams: true });
  const [count, setCount] = useState<Partial<Record<LayerId, number>>>({});
  const [notes, setNotes] = useState<Partial<Record<LayerId, string>>>({});
  const [stamp, setStamp] = useState('');

  useEffect(() => {
    let dead = false;
    (async () => {
      const L = (await import('leaflet')).default;
      if (dead || !box.current) return;
      const m = L.map(box.current, { preferCanvas: true, worldCopyJump: true, minZoom: 2 }).setView([30, 10], 3);
      map.current = m;
      // CARTO vraagt sinds kort een sleutel; OSM-tegels worden met CSS donker gemaakt (.tegels-donker)
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19, className: 'tegels-donker',
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>-bijdragers',
      }).addTo(m);
      m.attributionControl.addAttribution('Vliegtuigen: <a href="https://opensky-network.org">OpenSky</a>, schepen: <a href="https://aisstream.io">aisstream.io</a>, webcams: <a href="https://www.windy.com/webcams">Windy.com</a>');
      for (const l of LAYERS) groups.current[l.id] = L.layerGroup().addTo(m);
      const g = groups.current as Record<LayerId, LayerGroup>;
      const note = (id: LayerId, t: string) => setNotes((n) => ({ ...n, [id]: t }));
      const dot = (lat: number, lon: number, color: string, r: number, el: HTMLElement) =>
        L.circleMarker([lat, lon], { radius: r, color, weight: 1, fillColor: color, fillOpacity: 0.75 }).bindPopup(el);

      // Rampen: dezelfde feeds.json als het dashboard
      fetch(`${BASE}/data/feeds.json?t=${Date.now()}`, { cache: 'no-store' }).then((r) => r.json() as Promise<FeedResponse>).then((d) => {
        const pins = d.items.filter((i) => i.section === 'rampen' && Number.isFinite(i.lat) && Number.isFinite(i.lon));
        for (const i of pins) dot(i.lat!, i.lon!, kindColor(i.kind), SEV_R[i.sev],
          pop(headline(i), [`${kindLabel(i.kind)}${i.value ? ' ' + i.value : ''}`, i.place ?? '', `${i.source}, ${ago(i.time, Date.now())}`], [i.url, 'Lees meer'])).addTo(g.rampen);
        setCount((c) => ({ ...c, rampen: pins.length }));
      }).catch(() => note('rampen', 'Rampen konden niet worden geladen'));

      // Vliegtuigen, schepen en webcams: momentopname van GitHub Actions (elke ~10 min)
      fetch(`${BASE}/data/live.json?t=${Date.now()}`, { cache: 'no-store' }).then((r) => r.json() as Promise<LiveData>).then((d) => {
        for (const p of d.planes ?? []) dot(p.lat, p.lon, '#E8B48A', 2.5, pop(p.call, [
          p.country, p.alt !== null ? `Hoogte ${Math.round(p.alt).toLocaleString('nl-NL')} m` : '', p.kmh !== null ? `${p.kmh} km/u` : '',
        ], [`https://globe.adsbexchange.com/?icao=${p.id}`, 'Bekijk vlucht'])).addTo(g.vliegtuigen);
        for (const s of d.ships) dot(s.lat, s.lon, '#5FD4E4', 2.5,
          pop(s.name, [`${s.sog.toFixed(1)} knopen, koers ${Math.round(s.cog)}°`, `MMSI ${s.id}`], [`https://www.marinetraffic.com/nl/ais/details/ships/mmsi:${s.id}`, 'Bekijk op MarineTraffic'])).addTo(g.schepen);
        for (const c of d.cams) dot(c.lat, c.lon, '#9AE66E', 4, pop(c.title, [c.place], [c.url, 'Bekijk live op Windy'], c.img || undefined)).addTo(g.webcams);
        setCount((n) => ({ ...n, vliegtuigen: d.planes?.length ?? 0, schepen: d.ships.length, webcams: d.cams.length }));
        setStamp(d.generatedAt);
        for (const e of d.errors) note(e.startsWith('Webcams') ? 'webcams' : e.startsWith('Vliegtuigen') ? 'vliegtuigen' : 'schepen', e);
      }).catch(() => { for (const id of ['vliegtuigen', 'schepen', 'webcams'] as const) note(id, 'Nog geen gegevens'); });

    })();
    return () => { dead = true; map.current?.remove(); map.current = null; };
  }, []);

  const toggle = (id: LayerId) => {
    const m = map.current, g = groups.current[id];
    setOn((o) => ({ ...o, [id]: !o[id] }));
    if (!m || !g) return;
    if (m.hasLayer(g)) m.removeLayer(g); else m.addLayer(g);
  };

  return (
    <div className="livepage">
      <header className="top">
        <h1>World Guard live</h1>
        <a className="btn" href={`${BASE}/`}>Dashboard</a>
      </header>
      <div className="layers" role="group" aria-label="Kaartlagen">
        {LAYERS.map((l) => (
          <button key={l.id} className="chip" aria-pressed={on[l.id]} onClick={() => toggle(l.id)}>
            <i className="dot" style={{ background: l.color }} />{l.label}
            <span className="num">{count[l.id] !== undefined ? count[l.id]!.toLocaleString('nl-NL') : '…'}</span>
          </button>
        ))}
        <span className="layernotes" role="status">
          {[...LAYERS.map((l) => on[l.id] && notes[l.id]), stamp && `Vliegtuigen, schepen en webcams bijgewerkt ${ago(stamp, Date.now())}`]
            .filter(Boolean).map((t) => `${t}. `).join('')}
        </span>
      </div>
      <div ref={box} className="livemap" aria-label="Live wereldkaart met rampen, vliegtuigen, schepen en webcams" />
    </div>
  );
}
