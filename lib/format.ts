import type { Item, Severity } from './types.ts';

export const BASE = process.env.NEXT_PUBLIC_BASE_PATH ?? '';

export const SEV_LABEL: Record<Severity, string> = { k: 'kritiek', w: 'waarschuwing', o: 'overig' };

const KINDS: Record<string, string> = {
  aardbeving: 'Aardbeving', overstroming: 'Overstroming', storm: 'Storm', bosbrand: 'Bosbrand',
  vulkaan: 'Vulkaan', droogte: 'Droogte', incident: 'Incident', nieuws: 'Nieuws',
};
export const kindLabel = (k: string) => KINDS[k] ?? k;
// Kleur per ramptype op kaart, legenda en filterknoppen; ernst zit in grootte en pulsatie
export const KIND_COLOR: Record<string, string> = {
  bosbrand: '#FF3B2F', storm: '#4C8DFF', aardbeving: '#FF8A1A', droogte: '#FACC15',
  overstroming: '#2DD4BF', vulkaan: '#B57CFF', incident: '#F2EEE8', nieuws: '#8C9098',
};
export const kindColor = (k: string) => KIND_COLOR[k] ?? '#8C9098';
const SHORT: Record<string, string> = { overstroming: 'Vloed', storm: 'Storm', bosbrand: 'Brand', vulkaan: 'Vulkaan', droogte: 'Droogte', incident: 'Incident', aardbeving: 'Beving' };
export const kindShort = (k: string) => SHORT[k] ?? '';

export const headline = (i: Item) => i.titleNl || i.title;

export function ago(iso: string, now: number): string {
  const s = Math.max(0, Math.round((now - Date.parse(iso)) / 1000));
  if (s < 60) return 'zojuist';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min geleden`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} uur geleden`;
  const d = Math.round(h / 24);
  return d === 1 ? 'gisteren' : `${d} dagen geleden`;
}

export const clock = (now: number, timeZone: string) =>
  new Intl.DateTimeFormat('nl-NL', { hour: '2-digit', minute: '2-digit', timeZone }).format(now);

export const fullTime = (iso: string) =>
  new Intl.DateTimeFormat('nl-NL', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Amsterdam' }).format(Date.parse(iso));
