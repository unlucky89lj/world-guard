'use client';
import { useEffect, useRef, useState } from 'react';

// In de geest van react-bits CountUp, maar zonder de motion-bibliotheek: één requestAnimationFrame-lus houdt het licht op de oude Mac
export default function CountUp({ to, duur = 900 }: { to: number; duur?: number }) {
  const [n, setN] = useState(0);
  const van = useRef(0);
  useEffect(() => {
    const start = van.current;
    if (start === to || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) { van.current = to; setN(to); return; }
    const t0 = performance.now();
    let id = 0;
    const stap = (t: number) => {
      const p = Math.min(1, (t - t0) / duur);
      const waarde = Math.round(start + (to - start) * (1 - (1 - p) ** 3)); // ease-out: snel omhoog, rustig landen
      van.current = waarde;
      setN(waarde);
      if (p < 1) id = requestAnimationFrame(stap);
    };
    id = requestAnimationFrame(stap);
    return () => cancelAnimationFrame(id);
  }, [to, duur]);
  return <>{n.toLocaleString('nl-NL')}</>;
}
