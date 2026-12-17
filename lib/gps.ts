// GPS-storing: vliegtuigen melden hoe nauwkeurig hun navigatie is (NACp). Veel slechte meldingen in één vak wijzen op storing van satellietnavigatie.
// Eigen telling naar het voorbeeld van GPSJAM; bron: airplanes.live (niet-commercieel gebruik).
export interface GpsCel { lat: number; lon: number; n: number; slecht: number } // lat/lon = midden van een vak van 1°
export interface GpsData { cellen: GpsCel[]; errors: string[]; generatedAt: string }
/** NACp tot en met dit getal telt als slecht: meer dan ongeveer 0,5 zeemijl fout. Gezonde passagiersvliegtuigen melden 8 of hoger. */
export const NACP_SLECHT = 5;
export const MIN_VLIEGTUIGEN = 5; // minder in een vak zegt niets
export const GPS_DREMPEL = 0.02, GPS_HOOG = 0.1; // aandeel slecht: boven 2% tonen, boven 10% rood

/** Telt per vak van 1° hoeveel vliegtuigen er zijn en hoeveel daarvan een slechte nauwkeurigheid melden. Elk vliegtuig telt één keer, ook bij overlappende opvragingen. */
export function gpsCellen(ac: unknown): GpsCel[] {
  const gezien = new Set<string>(), cel = new Map<string, GpsCel>();
  for (const a of Array.isArray(ac) ? ac : []) {
    if (!a || typeof a.hex !== 'string' || gezien.has(a.hex) || a.alt_baro === 'ground') continue;
    const { lat, lon, nac_p } = a;
    if (![lat, lon, nac_p].every(Number.isFinite)) continue; // zonder nauwkeurigheid niets te zeggen
    gezien.add(a.hex);
    const la = Math.floor(lat), lo = Math.floor(lon), k = `${la},${lo}`;
    const c = cel.get(k) ?? { lat: la + 0.5, lon: lo + 0.5, n: 0, slecht: 0 };
    c.n++;
    if (nac_p <= NACP_SLECHT) c.slecht++;
    cel.set(k, c);
  }
  return [...cel.values()].filter((c) => c.n >= MIN_VLIEGTUIGEN);
}
