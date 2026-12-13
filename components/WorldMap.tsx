'use client';
import type { Item } from '../lib/types.ts';
import { BASE, headline, kindColor, kindLabel } from '../lib/format.ts';
const MAX_LABELS = 8;

// Equirectangulaire projectie, zelfde raster als public/map-dots.svg (lat 84 tot -56)
const px = (lon: number) => lon + 180;
const py = (lat: number) => 84 - lat;

type Box = { x1: number; y1: number; x2: number; y2: number };
const hit = (a: Box, b: Box) => a.x1 < b.x2 && b.x1 < a.x2 && a.y1 < b.y2 && b.y1 < a.y2;

/** Labels alleen voor rood/oranje met een waarde, ernstigste eerst; rechts, anders links, anders geen label. */
export function placeLabels(pins: Item[]): Map<string, 'right' | 'left'> {
  const out = new Map<string, 'right' | 'left'>();
  const boxes: Box[] = [];
  // Alleen labels met een waarde (M5.6, EF3); het type zelf blijkt al uit de kleur
  const order = pins.filter((p) => p.sev !== 'o' && p.value).sort((a, b) => (a.sev === b.sev ? 0 : a.sev === 'k' ? -1 : 1));
  for (const p of order) {
    if (out.size >= MAX_LABELS) break;
    const x = px(p.lon!), y = py(p.lat!);
    const w = Math.max((p.value ?? kindLabel(p.kind)).length * 3.1, Math.min((p.place ?? '').length, 28) * 1.6) + 1;
    const right: Box = { x1: x + 3, y1: y - 6, x2: x + 4 + w, y2: y + 4.5 };
    const left: Box = { x1: x - 4 - w, y1: y - 6, x2: x - 3, y2: y + 4.5 };
    const fits = (b: Box) => b.x1 >= 0 && b.x2 <= 360 && !boxes.some((o) => hit(o, b));
    const side = fits(right) ? 'right' : fits(left) ? 'left' : null;
    if (!side) continue;
    boxes.push(side === 'right' ? right : left);
    out.set(p.id, side);
  }
  return out;
}

export default function WorldMap({ items, onSelect, activeId }: { items: Item[]; onSelect: (id: string) => void; activeId?: string | null }) {
  const pins = items
    .filter((i) => Number.isFinite(i.lat) && Number.isFinite(i.lon) && i.lat! > -56 && i.lat! < 84)
    .sort((a, b) => ({ k: 0, w: 1, o: 2 }[b.sev] - { k: 0, w: 1, o: 2 }[a.sev])); // ernstigste bovenop
  const labelled = placeLabels(pins);
  const active = pins.find((p) => p.id === activeId);
  const crit = pins.filter((p) => p.sev === 'k').length, warn = pins.filter((p) => p.sev === 'w').length;

  return (
    <section className="map" aria-label="Wereldkaart met actieve meldingen">
      <img src={`${BASE}/map-dots.svg`} alt="" width={360} height={140} />
      {/* Klikbaar met muis of vinger; toetsenbord en schermlezer gebruiken de lijsten met dezelfde meldingen */}
      <svg viewBox="0 0 360 140" preserveAspectRatio="xMidYMid slice" role="img"
        aria-label={`Kaart met ${pins.length} meldingen: ${crit} kritiek, ${warn} waarschuwing. Alle meldingen staan ook in de lijst Rampen en incidenten.`}>
        <defs><filter id="glow" x="-2" y="-2" width="5" height="5"><feGaussianBlur stdDeviation="1.8" /></filter></defs>
        {pins.map((p, n) => {
          const x = px(p.lon!), y = py(p.lat!), c = kindColor(p.kind), right = labelled.get(p.id) === 'left';
          const label = `${kindLabel(p.kind)}${p.value ? ' ' + p.value : ''}: ${headline(p)}`;
          return (
            <g key={p.id} className={`pin ${p.sev} appear`} style={{ animationDelay: `${Math.min(n, 20) * 25}ms` }}
              onClick={() => onSelect(p.id)}>
              <title>{label}</title>
              <circle className="halo" cx={x} cy={y} r={p.sev === 'k' ? 5 : p.sev === 'w' ? 3.6 : 1.6} fill={c} opacity={p.sev === 'o' ? 0.35 : 0.6} filter="url(#glow)" />
              <circle className="core" cx={x} cy={y} r={p.sev === 'o' ? 1 : 1.3} fill={p.sev === 'o' ? '#A3A7AE' : '#FFE2C8'} />
              <circle cx={x} cy={y} r="4" fill="transparent" />
              {labelled.has(p.id) && (
                <g className="lbl" textAnchor={right ? 'end' : 'start'}>
                  <text x={right ? x - 4 : x + 4} y={y - 1} fill={c} style={{ fontFamily: "var(--cond)" }} fontWeight="600" fontSize="6">{p.value ?? kindLabel(p.kind)}</text>
                  <text x={right ? x - 4 : x + 4} y={y + 3.4} fill="#A3A7AE" style={{ fontFamily: "var(--body)" }} fontSize="3.1">{(p.place ?? '').slice(0, 28)}</text>
                </g>
              )}
            </g>
          );
        })}
      </svg>
      {active && (
        <svg viewBox="0 0 360 140" preserveAspectRatio="xMidYMid slice" aria-hidden="true" className="focusLayer">
          <circle className="target" cx={px(active.lon!)} cy={py(active.lat!)} r="7" fill="none" stroke="#F2EEE8" strokeWidth="0.6" />
          <circle cx={px(active.lon!)} cy={py(active.lat!)} r="1.6" fill="#F2EEE8" />
        </svg>
      )}
      <div className="legend">
        {[...new Set(pins.map((p) => p.kind))].sort().map((k) => (
          <span key={k}><i className="dot" style={{ background: kindColor(k) }} />{kindLabel(k)}</span>
        ))}
        <span>Groter en pulserend: ernstiger</span>
        <span className="num">{pins.length} meldingen op de kaart</span>
      </div>
    </section>
  );
}
