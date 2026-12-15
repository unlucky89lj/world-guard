// Lopende conflicten in de wereld: een eigen, met de hand bijgehouden lijst (namen, plaats en trefwoorden zijn van ons).
// Welke conflicten erin staan volgt de Global Conflict Tracker van de Council on Foreign Relations; de duiding staat daar, niet hier.
// shortcut: vaste lijst en trefwoorden; nalopen als de tracker een conflict toevoegt of schrapt, of als berichten verkeerd gelabeld worden.
export interface Conflict { id: string; naam: string; regio: string; lat: number; lon: number; woorden: string }

export const CFR_URL = 'https://www.cfr.org/global-conflict-tracker';

// woorden: reguliere expressie op kop en samenvatting (Engels en Nederlands), altijd aan het begin van een woord.
// Volgorde telt: het eerste conflict dat past wint, dus Zuid-Soedan staat vóór Soedan.
export const CONFLICTEN: Conflict[] = [
  { id: 'oekraine', naam: 'Oorlog in Oekraïne', regio: 'Europa en Eurazië', lat: 48.5, lon: 35.0, woorden: 'ukrain|oekra|kyiv|kiev|zelensk|donbas|kharkiv|charkiv|crimea|krim(?![a-z])' },
  { id: 'armenie-azerbeidzjan', naam: 'Spanningen tussen Armenië en Azerbeidzjan', regio: 'Europa en Eurazië', lat: 39.8, lon: 46.7, woorden: 'armeni|azerbai|azerbei|karabakh|karabach' },
  { id: 'israel-palestina', naam: 'Israëlisch-Palestijns conflict', regio: 'Midden-Oosten en Noord-Afrika', lat: 31.5, lon: 34.5, woorden: 'gaza|israel|israël|hamas|palestin|west bank|westelijke jordaanoever' },
  { id: 'hezbollah', naam: 'Conflict met Hezbollah in Libanon', regio: 'Midden-Oosten en Noord-Afrika', lat: 33.6, lon: 35.6, woorden: 'hezbollah|hezbolla|lebanon|lebanese|libanon|libanese|beirut|beiroet' },
  { id: 'iran', naam: 'Conflict met Iran', regio: 'Midden-Oosten en Noord-Afrika', lat: 32.4, lon: 53.7, woorden: 'iran|tehran|teheran|hormuz|hormoez' },
  { id: 'jemen', naam: 'Conflict in Jemen en de Rode Zee', regio: 'Midden-Oosten en Noord-Afrika', lat: 15.5, lon: 44.2, woorden: 'yemen|jemen|houthi|red sea|rode zee' },
  { id: 'syrie', naam: 'Instabiliteit in Syrië', regio: 'Midden-Oosten en Noord-Afrika', lat: 35.0, lon: 38.5, woorden: 'syria|syrië|syrie|syrisch|damascus|aleppo' },
  { id: 'irak', naam: 'Instabiliteit in Irak', regio: 'Midden-Oosten en Noord-Afrika', lat: 33.2, lon: 43.7, woorden: 'iraq|irak|baghdad|bagdad' },
  { id: 'libie', naam: 'Instabiliteit in Libië', regio: 'Midden-Oosten en Noord-Afrika', lat: 27.0, lon: 17.5, woorden: 'libya|libië|libie|libisch|tripoli|benghazi' },
  { id: 'turkije-koerden', naam: 'Conflict tussen Turkije en Koerdische groepen', regio: 'Midden-Oosten en Noord-Afrika', lat: 37.5, lon: 42.5, woorden: 'pkk(?![a-z])|kurd|koerd' },
  { id: 'zuid-soedan', naam: 'Instabiliteit in Zuid-Soedan', regio: 'Afrika ten zuiden van de Sahara', lat: 7.0, lon: 30.0, woorden: 'south sudan|zuid-soedan|juba(?![a-z])' },
  { id: 'soedan', naam: 'Burgeroorlog in Soedan', regio: 'Afrika ten zuiden van de Sahara', lat: 15.6, lon: 30.5, woorden: 'sudan|soedan|darfur|khartoum|khartoem|rsf(?![a-z])' },
  { id: 'ethiopie', naam: 'Conflict in Ethiopië', regio: 'Afrika ten zuiden van de Sahara', lat: 9.5, lon: 39.5, woorden: 'ethiopi|tigray|amhara' },
  { id: 'car', naam: 'Conflict in de Centraal-Afrikaanse Republiek', regio: 'Afrika ten zuiden van de Sahara', lat: 6.6, lon: 20.9, woorden: 'central african republic|centraal-afrikaanse republiek|bangui' },
  { id: 'congo', naam: 'Conflict in de Democratische Republiek Congo', regio: 'Afrika ten zuiden van de Sahara', lat: -1.7, lon: 28.5, woorden: 'congo|goma(?![a-z])|m23(?![a-z0-9])|kinshasa' },
  { id: 'somalie', naam: 'Conflict met Al-Shabaab in Somalië', regio: 'Afrika ten zuiden van de Sahara', lat: 3.5, lon: 45.0, woorden: 'somali|shabaab|mogadishu|mogadisjoe' },
  { id: 'sahel', naam: 'Gewelddadig extremisme in de Sahel', regio: 'Afrika ten zuiden van de Sahara', lat: 15.0, lon: 0.0, woorden: 'sahel|mali(?![a-z])|malian|malinese|burkina|niger(?![a-z])' },
  { id: 'myanmar', naam: 'Burgeroorlog in Myanmar', regio: 'Azië', lat: 20.0, lon: 96.5, woorden: 'myanmar|birma|rohingya' },
  { id: 'afghanistan-pakistan', naam: 'Conflict tussen Afghanistan en Pakistan', regio: 'Azië', lat: 33.5, lon: 69.5, woorden: 'afghan|taliban' },
  { id: 'india-pakistan', naam: 'Conflict tussen India en Pakistan', regio: 'Azië', lat: 34.0, lon: 75.5, woorden: 'kashmir|kasjmir|line of control' },
  { id: 'taiwan', naam: 'Confrontatie rond Taiwan', regio: 'Azië', lat: 23.8, lon: 121.0, woorden: 'taiwan' },
  { id: 'noord-korea', naam: 'Confrontatie met Noord-Korea', regio: 'Azië', lat: 39.5, lon: 127.0, woorden: 'north korea|noord-korea|pyongyang|kim jong' },
  { id: 'zuid-chinese-zee', naam: 'Territoriale geschillen in de Zuid-Chinese Zee', regio: 'Azië', lat: 12.0, lon: 114.5, woorden: 'south china sea|zuid-chinese zee|scarborough|spratly' },
  { id: 'haiti', naam: 'Crimineel geweld in Haïti', regio: 'Amerika', lat: 18.9, lon: -72.3, woorden: 'haiti|haïti|port-au-prince' },
  { id: 'mexico', naam: 'Crimineel geweld in Mexico', regio: 'Amerika', lat: 24.0, lon: -104.0, woorden: 'cartel|kartel|sinaloa|jalisco' },
  { id: 'noordelijke-driehoek', naam: 'Instabiliteit in de Noordelijke Driehoek', regio: 'Amerika', lat: 14.6, lon: -89.0, woorden: 'honduras|hondurees|guatemal|el salvador|salvadora' },
  { id: 'venezuela', naam: 'Instabiliteit in Venezuela', regio: 'Amerika', lat: 8.0, lon: -66.0, woorden: 'venezuel|caracas|maduro' },
];

const PATROON = CONFLICTEN.map((c) => new RegExp(`(?<![a-zà-ÿ])(?:${c.woorden})`, 'i'));

/** Bij welk conflict hoort deze tekst (kop plus samenvatting)? Het eerste dat past; geen = undefined. */
export function conflictVan(tekst: string): Conflict | undefined {
  const i = PATROON.findIndex((p) => p.test(tekst));
  return i < 0 ? undefined : CONFLICTEN[i];
}
