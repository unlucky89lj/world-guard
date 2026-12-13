'use client';
import 'leaflet/dist/leaflet.css';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { Map as LMap, LayerGroup, Polygon } from 'leaflet';
import type { Item as FeedItem, FeedResponse } from '../lib/types.ts';
import { cluster, nightPolygon, type Cam, type LiveData, type Plane, type Ship } from '../lib/live.ts';
import { ago, BASE, headline, kindColor, kindLabel } from '../lib/format.ts';

type LayerId = 'rampen' | 'vliegtuigen' | 'schepen' | 'webcams';
const LAYERS: { id: LayerId; label: string; color: string }[] = [
  { id: 'rampen', label: 'Rampen', color: '#FF3B2F' },
  { id: 'vliegtuigen', label: 'Vliegtuigen', color: '#E8B48A' },
  { id: 'schepen', label: 'Schepen', color: '#5FD4E4' },
  { id: 'webcams', label: 'Webcams', color: '#9AE66E' },
];
const COLOR = Object.fromEntries(LAYERS.map((l) => [l.id, l.color])) as Record<LayerId, string>;
const SEV_R = { k: 9, w: 7, o: 4 } as const;
const DETAIL_ZOOM = 6;  // daaronder worden vliegtuigen en schepen samengevoegd tot bolletjes
const FRESH_MIN = 20;   // ouder dan dit: oranje lampje

interface Detail { title: string; lines: string[]; link?: [string, string]; img?: string; color: string }
const plane = (p: Plane): Detail => ({
  title: p.call, color: COLOR.vliegtuigen,
  lines: [p.country, p.alt !== null ? `Hoogte ${p.alt.toLocaleString('nl-NL')} m` : '', p.kmh !== null ? `${p.kmh} km/u` : '', p.hdg != null ? `Koers ${p.hdg}°` : ''],
  link: [`https://globe.adsbexchange.com/?icao=${p.id}`, 'Bekijk vlucht'],
});
const ship = (s: Ship): Detail => ({
  title: s.name, color: COLOR.schepen, lines: [`${s.sog.toFixed(1)} knopen, koers ${Math.round(s.cog)}°`, `MMSI ${s.id}`],
  link: [`https://www.marinetraffic.com/nl/ais/details/ships/mmsi:${s.id}`, 'Bekijk op MarineTraffic'],
});
const cam = (c: Cam): Detail => ({ title: c.title, color: COLOR.webcams, lines: [c.place], link: [c.url, 'Bekijk live op Windy'], img: c.img || undefined });
const ramp = (i: FeedItem): Detail => ({
  title: headline(i), color: kindColor(i.kind), link: [i.url, 'Lees meer'],
  lines: [`${kindLabel(i.kind)}${i.value ? ' ' + i.value : ''}`, i.place ?? '', `${i.source}, ${ago(i.time, Date.now())}`],
});

type Hit = [number, number, Detail];

export default function LiveMap() {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<LMap | null>(null);
  const groups = useRef<Partial<Record<LayerId, LayerGroup>>>({});
  const data = useRef<{ planes: Plane[]; ships: Ship[]; cams: Cam[]; rampen: FeedItem[] }>({ planes: [], ships: [], cams: [], rampen: [] });
  const [on, setOn] = useState<Record<LayerId, boolean>>({ rampen: true, vliegtuigen: true, schepen: true, webcams: true });
  const [count, setCount] = useState<Partial<Record<LayerId, number>>>({});
  const [notes, setNotes] = useState<Partial<Record<LayerId, string>>>({});
  const [stamp, setStamp] = useState('');
  const [sel, setSel] = useState<Detail | null>(null);
  const [query, setQuery] = useState('');
  const [searchNote, setSearchNote] = useState('');
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    let dead = false, night: Polygon | undefined, nightTimer: ReturnType<typeof setInterval> | undefined;
    const tick = setInterval(() => setNow(Date.now()), 60_000);
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setSel(null); };
    document.addEventListener('keydown', esc);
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
      m.attributionControl.addAttribution('Vliegtuigen: <a href="https://opensky-network.org">OpenSky</a>, schepen: <a href="https://aisstream.io">aisstream.io</a>, webcams: <a href="https://www.windy.com/webcams">Windy.com</a>, zoeken: <a href="https://nominatim.org">Nominatim</a>');
      m.on('click', () => setSel(null));

      // Dag- en nachtgrens, elke minuut bijgewerkt; onder de stippen
      m.createPane('nacht').style.zIndex = '350';
      const drawNight = () => {
        night?.remove();
        night = L.polygon(nightPolygon(new Date()), { pane: 'nacht', interactive: false, stroke: false, fillColor: '#000', fillOpacity: 0.35 }).addTo(m);
      };
      drawNight();
      nightTimer = setInterval(drawNight, 60_000);

      for (const l of LAYERS) groups.current[l.id] = L.layerGroup().addTo(m);
      const g = groups.current as Record<LayerId, LayerGroup>;
      const note = (id: LayerId, t: string) => setNotes((n) => ({ ...n, [id]: t }));
      const pick = (d: Detail) => (e: { originalEvent?: Event }) => { if (e.originalEvent) L.DomEvent.stopPropagation(e as never); setSel(d); };
      const dot = (lat: number, lon: number, color: string, r: number, d: Detail) =>
        L.circleMarker([lat, lon], { radius: r, color, weight: 1, fillColor: color, fillOpacity: 0.8 }).on('click', pick(d));

      // Pijltje in vliegrichting, op hetzelfde canvas als de stippen (10.000 DOM-elementen zou te traag zijn).
      // shortcut: gebruikt Leaflets interne canvas-functies (_ctx, _fillStroke); controleren bij een Leaflet-update naar 2.x
      const Arrow = L.CircleMarker.extend({
        _updatePath(this: any) {
          const r = this._renderer, ctx = r._ctx as CanvasRenderingContext2D, p = this._point, s = this._radius;
          if (!r._drawing || this._empty()) return;
          const a = ((this.options.hdg ?? 0) * Math.PI) / 180;
          const pt = (d: number, ang: number): [number, number] => [p.x + Math.sin(a + ang) * d, p.y - Math.cos(a + ang) * d];
          ctx.beginPath();
          ctx.moveTo(...pt(s * 1.8, 0));
          ctx.lineTo(...pt(s, 2.5));
          ctx.lineTo(...pt(s * 0.4, Math.PI));
          ctx.lineTo(...pt(s, -2.5));
          ctx.closePath();
          r._fillStroke(ctx, this);
        },
      });

      // Vliegtuigen en schepen: bolletjes met aantal bij uitzoomen, losse pijltjes/stippen bij inzoomen
      let lastKey = '';
      const drawDense = (force = false) => {
        const z = m.getZoom(), key = z < DETAIL_ZOOM ? `c${z}` : 'los';
        if (key === lastKey && !force) return;
        lastKey = key;
        const { planes, ships } = data.current;
        for (const [id, items] of [['vliegtuigen', planes], ['schepen', ships]] as const) {
          g[id].clearLayers();
          if (z < DETAIL_ZOOM) {
            for (const c of cluster<Plane | Ship>(items, 360 / 2 ** (z + 2))) {
              const size = Math.round(20 + Math.min(20, Math.log10(c.n) * 8));
              L.marker([c.lat, c.lon], {
                icon: L.divIcon({ className: `bundel bundel-${id}`, html: `<span>${c.n > 999 ? (c.n / 1000).toFixed(1).replace('.', ',') + 'k' : c.n}</span>`, iconSize: [size, size] }),
                keyboard: false, title: `${c.n} ${id}, klik om in te zoomen`,
              }).on('click', () => m.setView([c.lat, c.lon], Math.min(z + 2, DETAIL_ZOOM))).addTo(g[id]);
            }
          } else if (id === 'vliegtuigen') {
            for (const p of planes) new (Arrow as any)([p.lat, p.lon], { radius: 4, hdg: p.hdg, color: COLOR.vliegtuigen, weight: 1, fillColor: COLOR.vliegtuigen, fillOpacity: 0.9 })
              .on('click', pick(plane(p))).addTo(g.vliegtuigen);
          } else {
            for (const s of ships) dot(s.lat, s.lon, COLOR.schepen, 3, ship(s)).addTo(g.schepen);
          }
        }
      };
      m.on('zoomend', () => drawDense());

      // Rampen: dezelfde feeds.json als het dashboard; kritieke rampen pulseren
      fetch(`${BASE}/data/feeds.json?t=${Date.now()}`, { cache: 'no-store' }).then((r) => r.json() as Promise<FeedResponse>).then((d) => {
        const pins = d.items.filter((i) => i.section === 'rampen' && Number.isFinite(i.lat) && Number.isFinite(i.lon));
        data.current.rampen = pins;
        for (const i of pins) {
          if (i.sev === 'k') L.marker([i.lat!, i.lon!], { icon: L.divIcon({ className: 'puls', html: `<i style="--c:${kindColor(i.kind)}"></i>`, iconSize: [44, 44] }), interactive: false, keyboard: false }).addTo(g.rampen);
          dot(i.lat!, i.lon!, kindColor(i.kind), SEV_R[i.sev], ramp(i)).addTo(g.rampen);
        }
        setCount((c) => ({ ...c, rampen: pins.length }));
      }).catch(() => note('rampen', 'Rampen konden niet worden geladen'));

      // Vliegtuigen, schepen en webcams: momentopname van GitHub Actions (elke ~10 min)
      fetch(`${BASE}/data/live.json?t=${Date.now()}`, { cache: 'no-store' }).then((r) => r.json() as Promise<LiveData>).then((d) => {
        data.current = { ...data.current, planes: d.planes ?? [], ships: d.ships, cams: d.cams };
        drawDense(true);
        for (const c of d.cams) dot(c.lat, c.lon, COLOR.webcams, 4, cam(c)).addTo(g.webcams);
        setCount((n) => ({ ...n, vliegtuigen: d.planes?.length ?? 0, schepen: d.ships.length, webcams: d.cams.length }));
        setStamp(d.generatedAt);
        for (const e of d.errors) note(e.startsWith('Webcams') ? 'webcams' : e.startsWith('Vliegtuigen') ? 'vliegtuigen' : 'schepen', e);
      }).catch(() => { for (const id of ['vliegtuigen', 'schepen', 'webcams'] as const) note(id, 'Nog geen gegevens'); });
    })();
    return () => {
      dead = true; clearInterval(tick); clearInterval(nightTimer);
      document.removeEventListener('keydown', esc);
      map.current?.remove(); map.current = null;
    };
  }, []);

  const toggle = (id: LayerId) => {
    const m = map.current, g = groups.current[id];
    setOn((o) => ({ ...o, [id]: !o[id] }));
    if (!m || !g) return;
    if (m.hasLayer(g)) m.removeLayer(g); else m.addLayer(g);
  };

  // Zoeken: eerst in onze eigen gegevens, anders een plaats of land via Nominatim (OpenStreetMap)
  const search = async (e: FormEvent) => {
    e.preventDefault();
    const m = map.current, raw = query.trim(), q = raw.toLowerCase();
    if (!m || !q) return;
    const { planes, ships, cams, rampen } = data.current;
    const has = (s: string) => s.toLowerCase().includes(q);
    const flat = q.replace(/\s/g, '');
    const p = planes.find((x) => x.call.toLowerCase().startsWith(flat));
    const s = ships.find((x) => has(x.name));
    const r = rampen.find((x) => has(headline(x)) || has(x.place ?? ''));
    const c = cams.find((x) => has(x.title) || has(x.place));
    const hit: Hit | undefined = p ? [p.lat, p.lon, plane(p)] : s ? [s.lat, s.lon, ship(s)] : r ? [r.lat!, r.lon!, ramp(r)] : c ? [c.lat, c.lon, cam(c)] : undefined;
    if (hit) { m.setView([hit[0], hit[1]], Math.max(m.getZoom(), 8)); setSel(hit[2]); setSearchNote(''); return; }
    setSearchNote('Zoeken…');
    try {
      const res = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=1&accept-language=nl&q=${encodeURIComponent(raw)}`);
      const [place] = (await res.json()) as { boundingbox: [string, string, string, string] }[];
      if (!place) { setSearchNote(`Niets gevonden voor "${raw}"`); return; }
      const [south, north, west, east] = place.boundingbox.map(Number);
      m.fitBounds([[south, west], [north, east]], { maxZoom: 10 });
      setSearchNote('');
    } catch { setSearchNote('Zoeken lukt nu niet, probeer het later opnieuw'); }
  };

  const ageMin = stamp ? (now - Date.parse(stamp)) / 60_000 : Infinity;

  return (
    <div className="livepage">
      <header className="top">
        <h1>World Guard live</h1>
        <form className="zoek" role="search" onSubmit={search}>
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Zoek vlucht, schip, plaats of land" aria-label="Zoek vlucht, schip, plaats of land" />
          <button className="btn" type="submit">Zoek</button>
        </form>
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
          {stamp && <i className={`vers ${ageMin < FRESH_MIN ? 'ok' : 'oud'}`} aria-label={ageMin < FRESH_MIN ? 'Gegevens zijn vers' : 'Gegevens zijn ouder dan 20 minuten'} />}
          {[searchNote, ...LAYERS.map((l) => on[l.id] && notes[l.id]), stamp && `Bijgewerkt ${ago(stamp, now)}`]
            .filter(Boolean).map((t) => `${t}. `).join('')}
        </span>
      </div>
      <div className="livewrap">
        <div ref={box} className="livemap" aria-label="Live wereldkaart met rampen, vliegtuigen, schepen en webcams" />
        {sel && (
          <aside className="detail" aria-label="Details">
            <button className="sluit" onClick={() => setSel(null)} aria-label="Sluiten">×</button>
            <strong style={{ borderColor: sel.color }}>{sel.title}</strong>
            {sel.img && <img src={sel.img} alt={`Webcambeeld: ${sel.title}`} width={400} height={225} />}
            {sel.lines.filter(Boolean).map((l) => <span key={l}>{l}</span>)}
            {sel.link && <a href={sel.link[0]} target="_blank" rel="noopener noreferrer">{sel.link[1]}</a>}
          </aside>
        )}
      </div>
    </div>
  );
}
