'use client';
import { useEffect, useRef, useState } from 'react';
import { coordTekst, project, subsolar, unproject, weerWoord } from '../lib/live.ts';

export type GlobePoint = [lat: number, lon: number, color: string];

interface Props { lat: number; lon: number; points: GlobePoint[]; onPick: (lat: number, lon: number) => void }

const TZ = Intl.DateTimeFormat().resolvedOptions().timeZone;
const offset = () => {
  const min = -new Date().getTimezoneOffset();
  return `UTC${min >= 0 ? '+' : '−'}${Math.floor(Math.abs(min) / 60)}${min % 60 ? ':' + String(Math.abs(min) % 60).padStart(2, '0') : ''}`;
};

/** Draaiende wereldbol linksonder met klok, weer en coördinaten van het midden van de kaart. */
export default function MiniGlobe({ lat, lon, points, onPick }: Props) {
  const cv = useRef<HTMLCanvasElement>(null);
  const [time, setTime] = useState('');
  const [weer, setWeer] = useState('');
  const [zone, setZone] = useState(''); // pas in de browser: de bouwserver staat op UTC en dat gaf een verschil bij het laden

  useEffect(() => {
    const t = () => setTime(new Date().toLocaleTimeString('nl-NL', { timeZone: TZ }));
    t();
    setZone(offset());
    const id = setInterval(t, 1000);
    return () => clearInterval(id);
  }, []);

  // Weer bij het midden van de kaart (Open-Meteo, gratis en zonder sleutel); pas na 1,5 s stilstand
  useEffect(() => {
    const ctl = new AbortController();
    const id = setTimeout(() => {
      fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(2)}&longitude=${lon.toFixed(2)}&current=temperature_2m,weather_code`, { signal: ctl.signal })
        .then((r) => r.json())
        .then((j) => setWeer(`${Math.round(j.current.temperature_2m)}° ${weerWoord(j.current.weather_code)}`))
        .catch(() => setWeer(''));
    }, 1500);
    return () => { clearTimeout(id); ctl.abort(); };
  }, [Math.round(lat * 2), Math.round(lon * 2)]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const c = cv.current, ctx = c?.getContext('2d');
    if (!c || !ctx) return;
    const dpr = window.devicePixelRatio || 1, size = c.clientWidth;
    c.width = c.height = size * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, size / 2, size / 2);
    const r = size / 2 - 2;
    ctx.clearRect(-size, -size, size * 2, size * 2);

    // Bol met licht van de zonkant
    const sun = subsolar(new Date()), sp = project(sun.lat, sun.lon, lat, lon, r * 0.7) ?? [0, 0];
    const g = ctx.createRadialGradient(sp[0], sp[1], r * 0.1, 0, 0, r);
    g.addColorStop(0, '#1d3a4a'); g.addColorStop(1, '#070b10');
    ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fillStyle = g; ctx.fill();

    // Lengte- en breedtegraden
    ctx.strokeStyle = 'rgba(242, 238, 232, .12)'; ctx.lineWidth = 0.6;
    const line = (pts: [number, number][]) => {
      ctx.beginPath(); let pen = false;
      for (const [a, b] of pts) { const p = project(a, b, lat, lon, r); if (!p) { pen = false; continue; } if (pen) ctx.lineTo(p[0], p[1]); else ctx.moveTo(p[0], p[1]); pen = true; }
      ctx.stroke();
    };
    for (let lo = -180; lo < 180; lo += 30) line(Array.from({ length: 37 }, (_, i) => [-90 + i * 5, lo] as [number, number]));
    for (let la = -60; la <= 60; la += 30) line(Array.from({ length: 73 }, (_, i) => [la, -180 + i * 5] as [number, number]));

    // Gegevenspunten: samen vormen ze de continenten
    for (const [a, b, col] of points) {
      const p = project(a, b, lat, lon, r);
      if (!p) continue;
      ctx.fillStyle = col; ctx.globalAlpha = 0.75; ctx.fillRect(p[0] - 0.7, p[1] - 0.7, 1.4, 1.4);
    }
    ctx.globalAlpha = 1;

    // Waar je kijkt, en de rand
    ctx.strokeStyle = '#FF6A1A'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(0, 0, 5, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = 'rgba(255, 106, 26, .45)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.stroke();
  }, [lat, lon, points]);

  const pick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const b = e.currentTarget.getBoundingClientRect(), r = b.width / 2 - 2;
    const hit = unproject(e.clientX - b.left - b.width / 2, e.clientY - b.top - b.height / 2, lat, lon, r);
    if (hit) onPick(hit[0], hit[1]);
  };

  return (
    <div className="wereldbol">
      <canvas ref={cv} onClick={pick} role="img" aria-label={`Wereldbol rond ${coordTekst(lat, lon)}; klik om de kaart daarheen te verplaatsen`} />
      <div className="bolinfo">
        <b>{time}</b>
        <span>{zone}{weer && ` · ${weer}`}</span>
        <span>{coordTekst(lat, lon)}</span>
      </div>
    </div>
  );
}
