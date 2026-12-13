'use client';
import type { Item } from '../lib/types.ts';
import { BASE, headline, kindColor, kindLabel } from '../lib/format.ts';

// Equirectangulaire projectie, zelfde raster als public/map-dots.svg (lat 84 tot -56)
const px = (lon: number) => lon + 180;
const py = (lat: number) => 84 - lat;

export default function WorldMap({ items, onSelect, activeId }: { items: Item[]; onSelect: (id: string) => void; activeId?: string | null }) {
  const pins = items
    .filter((i) => Number.isFinite(i.lat) && Number.isFinite(i.lon) && i.lat! > -56 && i.lat! < 84)
    .sort((a, b) => ({ k: 0, w: 1, o: 2 }[b.sev] - { k: 0, w: 1, o: 2 }[a.sev])); // ernstigste bovenop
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
          const x = px(p.lon!), y = py(p.lat!), c = kindColor(p.kind);
          const label = `${kindLabel(p.kind)}${p.value ? ' ' + p.value : ''}: ${headline(p)}`;
          return (
            <g key={p.id} className={`pin ${p.sev} appear`} style={{ animationDelay: `${Math.min(n, 20) * 25}ms` }}
              onClick={() => onSelect(p.id)}>
              <title>{label}</title>
              <circle className="halo" cx={x} cy={y} r={p.sev === 'k' ? 5 : p.sev === 'w' ? 3.6 : 1.6} fill={c} opacity={p.sev === 'o' ? 0.35 : 0.6} filter="url(#glow)" />
              <circle className="core" cx={x} cy={y} r={p.sev === 'o' ? 1.1 : 1.5} fill={c} />
              <circle cx={x} cy={y} r="4" fill="transparent" />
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
