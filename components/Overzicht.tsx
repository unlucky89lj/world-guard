'use client';
import { useEffect, useMemo, useRef } from 'react';
import { cluster, project, telPer, unproject, verdeling, type Plane } from '../lib/live.ts';
import { BASE, headline, kindColor, kindLabel } from '../lib/format.ts';
import type { Item } from '../lib/types.ts';

interface Props {
  planes: Plane[];
  rampen: Item[];
  tellers: [label: string, aantal: number | undefined, kleur: string][];
  status: string;
  vers: boolean;
  onKaart: (lat?: number, lon?: number) => void;
}

const INKT = '#E8E6E1', ORANJE = '#FF8A2A', ROOD = '#FF3B2F';
const nl = (n: number | undefined) => (n === undefined ? '…' : n.toLocaleString('nl-NL'));

function Staven({ waarden, kleur = INKT }: { waarden: number[]; kleur?: string }) {
  const max = Math.max(1, ...waarden);
  return (
    <div className="ov-staven" aria-hidden="true">
      {waarden.map((w, i) => <i key={i} style={{ height: `${(w / max) * 100}%`, background: kleur, opacity: 0.35 + 0.65 * (w / max) }} />)}
    </div>
  );
}

/** Overzichtsscherm: wereldbol van stippen met de tellers en verdelingen van dit moment eromheen. */
export default function Overzicht({ planes, rampen, tellers, status, vers, onKaart }: Props) {
  const cv = useRef<HTMLCanvasElement>(null);
  const kijk = useRef({ lat: 28, lon: 5 });
  const stippen = useRef<[number, number][]>([]);
  const teken = useRef(() => {});

  const drukte = useMemo(() => cluster(planes, 2), [planes]);
  const hoogte = useMemo(() => verdeling(planes.map((p) => p.alt), 0, 13000, 13), [planes]);
  const snelheid = useMemo(() => verdeling(planes.map((p) => p.kmh), 0, 1100, 11), [planes]);
  const europa = useMemo(() => planes.filter((p) => p.lat > 35 && p.lat < 71 && p.lon > -11 && p.lon < 40).length, [planes]);
  const soorten = useMemo(() => telPer(rampen.map((r) => r.kind)).slice(0, 6), [rampen]);
  const laatste = useMemo(() => [...rampen].sort((a, b) => b.time.localeCompare(a.time)).slice(0, 5), [rampen]);
  const kritiek = rampen.filter((r) => r.sev === 'k').length, waarsch = rampen.filter((r) => r.sev === 'w').length;

  useEffect(() => {
    const c = cv.current;
    if (!c) return;
    let wacht = 0;
    const nu = () => {
      wacht = 0;
      const ctx = c.getContext('2d');
      if (!ctx) return;
      const dpr = window.devicePixelRatio || 1, w = c.clientWidth, h = c.clientHeight;
      if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
      ctx.setTransform(dpr, 0, 0, dpr, (w / 2) * dpr, (h / 2) * dpr);
      ctx.clearRect(-w, -h, w * 2, h * 2);
      const r = Math.max(40, Math.min(w, h) / 2 - 36), { lat, lon } = kijk.current;

      const g = ctx.createRadialGradient(-r * 0.3, -r * 0.35, r * 0.1, 0, 0, r);
      g.addColorStop(0, '#1A1D22'); g.addColorStop(1, '#050607');
      ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fillStyle = g; ctx.fill();
      ctx.strokeStyle = 'rgba(232, 230, 225, .3)'; ctx.lineWidth = 1; ctx.stroke();

      ctx.strokeStyle = 'rgba(232, 230, 225, .22)'; ctx.lineWidth = 0.7;
      const lijn = (pts: [number, number][]) => {
        ctx.beginPath(); let pen = false;
        for (const [a, b] of pts) { const p = project(a, b, lat, lon, r); if (!p) { pen = false; continue; } if (pen) ctx.lineTo(p[0], p[1]); else ctx.moveTo(p[0], p[1]); pen = true; }
        ctx.stroke();
      };
      for (let lo = -180; lo < 180; lo += 30) lijn(Array.from({ length: 37 }, (_, i) => [-90 + i * 5, lo] as [number, number]));
      for (let la = -60; la <= 60; la += 20) lijn(Array.from({ length: 73 }, (_, i) => [la, -180 + i * 5] as [number, number]));

      ctx.fillStyle = INKT; ctx.globalAlpha = 0.85;
      for (const [a, b] of stippen.current) { const p = project(a, b, lat, lon, r); if (p) ctx.fillRect(p[0] - 1, p[1] - 1, 2, 2); }
      ctx.globalAlpha = 1;

      // Drukte in de lucht: hoe meer vliegtuigen in een vak van 2 graden, hoe langer het staafje
      ctx.strokeStyle = ORANJE; ctx.lineWidth = 1.3; ctx.lineCap = 'round'; ctx.beginPath();
      for (const d of drukte) {
        if (d.n < 3) continue; // losse vliegtuigen zijn geen drukte; anders staat de hele bol vol staafjes
        const p = project(d.lat, d.lon, lat, lon, r);
        if (!p) continue;
        const q = project(d.lat, d.lon, lat, lon, r * (1 + Math.min(0.28, Math.log2(d.n) * 0.035)))!;
        ctx.moveTo(p[0], p[1]); ctx.lineTo(q[0], q[1]);
      }
      ctx.stroke();

      for (const i of rampen) {
        const p = project(i.lat!, i.lon!, lat, lon, r);
        if (!p) continue;
        ctx.fillStyle = ctx.strokeStyle = i.sev === 'k' ? ROOD : kindColor(i.kind);
        ctx.beginPath(); ctx.arc(p[0], p[1], i.sev === 'k' ? 3.5 : 2, 0, Math.PI * 2); ctx.fill();
        if (i.sev === 'k') { ctx.lineWidth = 1.2; ctx.beginPath(); ctx.arc(p[0], p[1], 9, 0, Math.PI * 2); ctx.stroke(); }
      }
    };
    teken.current = () => { if (!wacht) wacht = requestAnimationFrame(nu); };
    teken.current();
    const ro = new ResizeObserver(() => teken.current());
    ro.observe(c);
    return () => { ro.disconnect(); cancelAnimationFrame(wacht); };
  }, [drukte, rampen]);

  // Landstippen: een extra; zonder dit bestand blijft de bol met graadnet en gegevens werken
  useEffect(() => {
    fetch(`${BASE}/kaart/stippen.json`).then((r) => r.json()).then((j) => {
      if (!Array.isArray(j)) return;
      stippen.current = j.filter((p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]));
      teken.current();
    }).catch(() => {});
  }, []);

  const draai = (dLat: number, dLon: number) => {
    const k = kijk.current;
    k.lat = Math.max(-70, Math.min(70, k.lat + dLat)); k.lon = ((k.lon + dLon + 540) % 360) - 180;
    teken.current();
  };
  const sleep = useRef<{ x: number; y: number; ver: number } | null>(null);
  const straal = () => Math.max(40, Math.min(cv.current!.clientWidth, cv.current!.clientHeight) / 2 - 36);

  return (
    <section className="overzicht" aria-label="Overzicht van de wereld op dit moment">
      <div className="ov-kolom">
        <div className="ov-tellers">
          <div><small><i style={{ background: ORANJE }} />In de lucht</small><b>{nl(planes.length || undefined)}</b></div>
          <div><small><i style={{ background: ORANJE }} />Boven Europa</small><b>{nl(planes.length ? europa : undefined)}</b></div>
          {tellers.slice(0, 2).map(([label, n, kleur]) => <div key={label}><small><i style={{ background: kleur }} />{label}</small><b>{nl(n)}</b></div>)}
        </div>
        <div className="ov-vak">
          <h2>Hoogteverdeling <small>vliegtuigen nu, 0 tot 13 km</small></h2>
          <Staven waarden={hoogte} />
          <p className="ov-as"><span>grond</span><span>6,5 km</span><span>13 km</span></p>
        </div>
        <div className="ov-vak">
          <h2>Snelheid <small>vliegtuigen nu, 0 tot 1.100 km/u</small></h2>
          <Staven waarden={snelheid} kleur={ORANJE} />
          <p className="ov-as"><span>0</span><span>550</span><span>1.100 km/u</span></p>
        </div>
      </div>

      <div className="ov-midden">
        <canvas
          ref={cv} tabIndex={0} role="application"
          aria-label="Wereldbol met vliegtuigdrukte en rampen. Pijltjestoetsen draaien de bol, Enter opent de kaart op het midden."
          onPointerDown={(e) => { sleep.current = { x: e.clientX, y: e.clientY, ver: 0 }; e.currentTarget.setPointerCapture(e.pointerId); }}
          onPointerMove={(e) => {
            const s = sleep.current;
            if (!s) return;
            const dx = e.clientX - s.x, dy = e.clientY - s.y, perPx = 60 / straal();
            s.x = e.clientX; s.y = e.clientY; s.ver += Math.abs(dx) + Math.abs(dy);
            draai(dy * perPx, -dx * perPx);
          }}
          onPointerUp={(e) => {
            const s = sleep.current; sleep.current = null;
            if (!s || s.ver > 5) return; // slepen is geen klik
            const b = e.currentTarget.getBoundingClientRect();
            const ll = unproject(e.clientX - b.left - b.width / 2, e.clientY - b.top - b.height / 2, kijk.current.lat, kijk.current.lon, straal());
            if (ll) onKaart(ll[0], ll[1]);
          }}
          onPointerCancel={() => { sleep.current = null; }}
          onKeyDown={(e) => {
            const stap: Record<string, [number, number]> = { ArrowLeft: [0, -10], ArrowRight: [0, 10], ArrowUp: [10, 0], ArrowDown: [-10, 0] };
            if (stap[e.key]) { e.preventDefault(); draai(...stap[e.key]); }
            else if (e.key === 'Enter') onKaart(kijk.current.lat, kijk.current.lon);
          }}
        />
        <p className="ov-uitleg">Sleep om te draaien. Klik op de bol om daar de kaart te openen.</p>
        <button className="btn ov-open" onClick={() => onKaart()}>Open de kaart</button>
      </div>

      <div className="ov-kolom">
        <div className="ov-alarm">
          <div className="k"><i /><b>{kritiek}</b> kritiek</div>
          <div className="w"><i /><b>{waarsch}</b> waarschuwing</div>
        </div>
        <div className="ov-vak">
          <h2>Laatste rampen</h2>
          {laatste.length === 0 && <p className="ov-leeg">Nog geen rampen geladen.</p>}
          <ul className="ov-lijst">
            {laatste.map((i) => (
              <li key={i.id}>
                <button onClick={() => onKaart(i.lat, i.lon)}>
                  <time dateTime={i.time}>{new Date(i.time).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' })}</time>
                  <span><i style={{ background: i.sev === 'k' ? ROOD : kindColor(i.kind) }} />{kindLabel(i.kind)}</span>
                  <em>{i.place ?? headline(i)}</em>
                </button>
              </li>
            ))}
          </ul>
        </div>
        <div className="ov-vak">
          <h2>Rampen per soort</h2>
          <ul className="ov-balken">
            {soorten.map(([soort, n]) => (
              <li key={soort}><span>{kindLabel(soort)}</span><i style={{ width: `${(n / soorten[0][1]) * 100}%`, background: kindColor(soort) }} /><b>{n}</b></li>
            ))}
          </ul>
        </div>
        <div className="ov-tellers klein">
          {tellers.slice(2).map(([label, n, kleur]) => <div key={label}><small><i style={{ background: kleur }} />{label}</small><b>{nl(n)}</b></div>)}
        </div>
        <p className="ov-status" role="status">{status && <i className={`vers ${vers ? 'ok' : 'oud'}`} aria-hidden="true" />}{status}</p>
      </div>
    </section>
  );
}
