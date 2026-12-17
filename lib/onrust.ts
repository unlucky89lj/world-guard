// Onrust per land: elk land krijgt punten voor de conflicten en rampen die er (volgens hun plek op de kaart) liggen.
// Eigen eenvoudige telling, geen oordeel van een andere dienst.
export type Ring = [number, number][]; // [breedte, lengte]
export type Land = Ring[]; // de delen van één land
export interface Punt { lat: number; lon: number; punten: number; tekst: string }
export interface Onrust { score: number; redenen: string[] }

/** Ligt het punt in de ring? (even-oneven regel; ringen hebben geen gaten in het landenbestand) */
export function inRing(lat: number, lon: number, ring: Ring): boolean {
  let binnen = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [a, b] = ring[i], [c, d] = ring[j];
    if ((b > lon) !== (d > lon) && lat < ((c - a) * (lon - b)) / (d - b) + a) binnen = !binnen;
  }
  return binnen;
}

/** Index van het land waar het punt in ligt, of -1 (open zee). */
export function landVan(landen: Land[], lat: number, lon: number): number {
  return landen.findIndex((l) => l.some((r) => inRing(lat, lon, r)));
}

/** Score en redenen per land (zelfde volgorde als `landen`); landen zonder punten blijven leeg. */
export function onrustPerLand(landen: Land[], punten: Punt[]): Onrust[] {
  const uit: Onrust[] = landen.map(() => ({ score: 0, redenen: [] }));
  for (const p of punten) {
    const i = landVan(landen, p.lat, p.lon);
    if (i < 0) continue; // shortcut: een ramp op zee telt voor geen enkel land, daarvoor is de ramplaag
    uit[i].score += p.punten;
    uit[i].redenen.push(p.tekst);
  }
  return uit;
}

/** Kleur bij een score: geel (weinig), oranje, rood (veel). */
export function onrustKleur(score: number): string {
  return score >= 8 ? '#FF3B2F' : score >= 4 ? '#FF8A3D' : '#FFD166';
}
