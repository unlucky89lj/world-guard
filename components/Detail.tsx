'use client';
import { useEffect, useRef } from 'react';
import type { Item } from '../lib/types.ts';
import { ago, fullTime, headline, kindLabel, SEV_LABEL } from '../lib/format.ts';

export default function Detail({ item, now, onClose }: { item: Item; now: number; onClose: () => void }) {
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const back = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', key);
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', key); document.body.style.overflow = ''; back?.focus?.(); };
  }, [onClose]);

  let host = '';
  try { host = new URL(item.url).hostname.replace(/^www\./, ''); } catch { /* ongeldige url wordt al gefilterd */ }
  const isRamp = item.section === 'rampen';
  const sevClass = isRamp ? `kick-${item.sev}` : `kick-${item.section}`;

  return (
    <>
      <div className="scrim" onClick={onClose} aria-hidden="true" />
      <aside className="panel" role="dialog" aria-modal="true" aria-labelledby="detail-title">
        <div className="head">
          <span className={sevClass}>{isRamp ? `${kindLabel(item.kind)}, ${SEV_LABEL[item.sev]}` : item.source}</span>
          <button ref={closeRef} className="btn" style={{ padding: 0, width: 44 }} onClick={onClose} aria-label="Sluiten">
            <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M6 6l12 12M18 6 6 18" /></svg>
          </button>
        </div>
        {isRamp && item.value && <div className={`big num sev-${item.sev}`}>{item.value}</div>}
        <h2 id="detail-title">{headline(item)}</h2>
        {item.titleNl && item.titleNl !== item.title && <p lang="en" style={{ color: 'var(--muted)', fontSize: 15 }}>Origineel: {item.title}</p>}
        {item.summary && <p lang={item.lang}>{item.summary}</p>}
        <dl className="num">
          {item.place && <><dt>Locatie</dt><dd>{item.place}</dd></>}
          {(item.details ?? []).filter(([k]) => k !== 'Locatie').map(([k, v]) => <div key={k} style={{ display: 'contents' }}><dt>{k}</dt><dd>{v}</dd></div>)}
          <dt>Tijdstip</dt><dd>{fullTime(item.time)} ({ago(item.time, now)})</dd>
          <dt>Bron</dt><dd>{item.source}</dd>
        </dl>
        <a className="go" href={item.url} target="_blank" rel="noopener noreferrer">
          Open het bericht bij {host || item.source}
          <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" /></svg>
        </a>
      </aside>
    </>
  );
}
