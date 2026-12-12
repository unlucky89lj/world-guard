export type Section = 'rampen' | 'wereld' | 'tech';
export type Severity = 'k' | 'w' | 'o'; // kritiek, waarschuwing, overig
export type Kind =
  | 'aardbeving' | 'overstroming' | 'storm' | 'bosbrand' | 'vulkaan' | 'droogte' | 'incident'
  | 'nieuws';

export interface Item {
  id: string;
  section: Section;
  kind: Kind;
  sev: Severity;
  title: string;
  titleNl?: string;     // Nederlandse kop, als die er is
  lang: 'nl' | 'en';
  summary: string;
  source: string;
  url: string;
  time: string;         // ISO
  place?: string;
  lat?: number;
  lon?: number;
  value?: string;       // groot cijfer: "M5.2", "Rood", ...
  details?: [string, string][];
}

export interface SourceStatus { name: string; ok: boolean; count: number; error?: string }

export interface FeedResponse {
  items: Item[];
  sources: SourceStatus[];
  generatedAt: string;
}
