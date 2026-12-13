'use client';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { parseCoord, type Treffer } from '../lib/live.ts';

export interface Actie { id: string; label: string; icon: ReactNode; doe: () => void }

interface Props {
  open: boolean;
  onClose: () => void;
  zoek: (q: string) => Treffer[];
  kiesTreffer: (t: Treffer) => void;
  gaNaar: (lat: number, lon: number) => void;
  zoekPlaats: (q: string) => Promise<string | null>; // geeft een foutmelding terug, of null bij succes
  acties: Actie[];
  icoon: (soort: string) => ReactNode;
}

type Regel = { key: string; icon: ReactNode; titel: string; sub?: string; doe: () => void | Promise<void> };

/** Zoekvenster (⌘K / Ctrl+K): resultaten terwijl je typt, coördinaten, plaatsen en snelkoppelingen. */
export default function Zoekvenster({ open, onClose, zoek, kiesTreffer, gaNaar, zoekPlaats, acties, icoon }: Props) {
  const [q, setQ] = useState('');
  const [actief, setActief] = useState(0);
  const [melding, setMelding] = useState('');
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => { if (open) { setQ(''); setMelding(''); setActief(0); } }, [open]);

  const regels = useMemo<Regel[]>(() => {
    const t = q.trim();
    if (!t) return acties.map((a) => ({ key: a.id, icon: a.icon, titel: a.label, doe: () => { a.doe(); onClose(); } }));
    const out: Regel[] = [];
    const c = parseCoord(t);
    if (c) out.push({ key: 'coord', icon: icoon('punt'), titel: `Ga naar ${t}`, sub: 'Coördinaten', doe: () => { gaNaar(c[0], c[1]); onClose(); } });
    for (const r of zoek(t)) out.push({ key: `${r.soort}-${r.index}`, icon: icoon(r.soort), titel: r.titel, sub: r.sub, doe: () => { kiesTreffer(r); onClose(); } });
    if (!c) out.push({
      key: 'plaats', icon: icoon('punt'), titel: `Zoek plaats of land "${t}"`, sub: 'Via OpenStreetMap',
      doe: async () => { setMelding('Zoeken…'); const fout = await zoekPlaats(t); if (fout) setMelding(fout); else onClose(); },
    });
    return out;
  }, [q, acties, zoek, kiesTreffer, gaNaar, zoekPlaats, onClose, icoon]);

  useEffect(() => setActief(0), [q]);

  if (!open) return null;
  const toets = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActief((a) => Math.min(a + 1, regels.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActief((a) => Math.max(a - 1, 0)); }
    else if (e.key === 'Enter') { e.preventDefault(); regels[actief]?.doe(); }
    else if (e.key === 'Escape') { e.preventDefault(); onClose(); }
  };

  return (
    <div className="zoekscherm" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="zoekvenster" role="dialog" aria-modal="true" aria-label="Zoeken">
        <div className="zoekregel">
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-4-4" /></svg>
          <input
            ref={input} autoFocus value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={toets}
            placeholder="Vlucht, schip, satelliet, ramp, webcam, plaats of coördinaten" aria-label="Zoeken"
            role="combobox" aria-expanded="true" aria-controls="zoekresultaten" aria-activedescendant={regels[actief] ? `zr-${regels[actief].key}` : undefined}
          />
          <button className="sluit" onClick={onClose} aria-label="Zoeken sluiten">Esc</button>
        </div>
        {melding && <p className="zoekmelding" role="status">{melding}</p>}
        <p className="zoekkop">{q.trim() ? 'Resultaten' : 'Snelkoppelingen'}</p>
        <ul id="zoekresultaten" role="listbox" aria-label={q.trim() ? 'Resultaten' : 'Snelkoppelingen'}>
          {regels.map((r, i) => (
            <li key={r.key} id={`zr-${r.key}`} role="option" aria-selected={i === actief}
              onMouseEnter={() => setActief(i)} onClick={() => r.doe()}>
              <span className="zoekicoon">{r.icon}</span>
              <span className="zoektekst"><b>{r.titel}</b>{r.sub && <small>{r.sub}</small>}</span>
            </li>
          ))}
        </ul>
        <p className="zoekhulp"><kbd>↑</kbd><kbd>↓</kbd> kiezen · <kbd>Enter</kbd> openen · <kbd>Esc</kbd> sluiten</p>
      </div>
    </div>
  );
}
