// GPS-storing: vliegtuigen melden hoe nauwkeurig hun navigatie is (NACp). Veel slechte meldingen in één vak wijzen op storing van satellietnavigatie.
// Eigen telling naar het voorbeeld van GPSJAM; bron: adsb.lol (open gegevens, ODbL).
export interface GpsCel { lat: number; lon: number; n: number; slecht: number } // lat/lon = midden van een vak van 1°
export interface GpsData { cellen: GpsCel[]; errors: string[]; generatedAt: string }
/** NACp tot en met dit getal telt als slecht: meer dan ongeveer 0,5 zeemijl fout. Gezonde passagiersvliegtuigen melden 8 of hoger. */
export const NACP_SLECHT = 5;
export const MIN_VLIEGTUIGEN = 10; // minder in een vak zegt niets (bij 6 vliegtuigen is één slechte melding al 17%)
export const WEINIG = 20; // onder dit aantal noemt het kaartje de uitkomst voorzichtig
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

/** Gebieden waar het ophaalscript opvraagt (straal 250 zeemijl rond het punt). */
export const GEBIEDEN: [string, number, number][] = [
  ['Baltische Zee', 56, 20], ['Finland', 60.5, 25], ['Zwarte Zee', 44, 33], ['Oekraïne', 49, 32], ['Kaukasus', 41, 45],
  ['Oostelijke Middellandse Zee', 34.5, 34.5], ['Irak en Iran', 33, 46], ['Perzische Golf', 26, 52], ['Rode Zee', 18, 40], ['Noord-India en Pakistan', 30, 74], ['Myanmar', 20, 96],
];
/** Naam van het dichtstbijzijnde opvraaggebied, als het vak binnen 250 zeemijl (463 km) van het midden ligt; anders niets. */
export function gebiedVan(lat: number, lon: number): string | null {
  const km = (la: number, lo: number) => Math.hypot((la - lat) * 111.2, (lo - lon) * 111.2 * Math.cos(lat * Math.PI / 180));
  const [naam, la, lo] = [...GEBIEDEN].sort((a, b) => km(a[1], a[2]) - km(b[1], b[2]))[0];
  return km(la, lo) <= 463 ? naam : null;
}
