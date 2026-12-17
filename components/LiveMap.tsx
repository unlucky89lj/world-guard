'use client';
import 'leaflet/dist/leaflet.css';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Layer, Map as LMap, LayerGroup, Polygon } from 'leaflet';
import type { Item as FeedItem, FeedResponse } from '../lib/types.ts';
import { cluster, coordTekst, nightPolygon, zoekLokaal, satPos, type Kabel, type SatData, type SatEl, type Treffer, type VastData, type Windpark, type Cam, type LiveData, type Plane, type Ship, landNl, isPrive, type Nieuwsupdate, ringenVoor, type Ring, parseGeschiedenis, type Meting, type Route } from '../lib/live.ts';
import MiniGlobe, { type GlobePoint } from './MiniGlobe.tsx';
import Zoekvenster, { type Actie } from './Zoekvenster.tsx';
import { preload } from 'react-dom';
import Overzicht from './Overzicht.tsx';
import Dashboard from './Dashboard.tsx';
import { rampFeiten } from '../lib/parse.ts';
import { CFR_URL, CONFLICTEN, conflictVan, type Conflict } from '../lib/conflicten.ts';
import { GPS_DREMPEL, GPS_HOOG, VENSTER_UREN, WEINIG, gebiedVan, type GpsCel, type GpsData } from '../lib/gps.ts';
import { inRing, landVan, onrustKleur, onrustPerLand, type Land, type Onrust, type Punt } from '../lib/onrust.ts';
import { ago, BASE, headline, kindColor, kindLabel, SEV_LABEL } from '../lib/format.ts';

type Base = 'gloed' | 'satelliet' | 'kaart';
const BASES: { id: Base; label: string }[] = [{ id: 'gloed', label: 'Gloed' }, { id: 'satelliet', label: 'Satelliet' }, { id: 'kaart', label: 'Kaart' }];
const GLOED_MAX = 7; // verder ingezoomd heeft de gloedkaart geen detail meer: dan satelliet
const BASE_KEY = 'wg-achtergrond';
const savedBase = (): Base => { try { const b = localStorage.getItem(BASE_KEY); return BASES.some((x) => x.id === b) ? (b as Base) : 'satelliet'; } catch { return 'satelliet'; } };
type LayerId = 'rampen' | 'conflicten' | 'vliegtuigen' | 'schepen' | 'webcams' | 'kabels' | 'windparken' | 'satellieten' | 'onrust' | 'gps';
const LAYERS: { id: LayerId; label: string; color: string }[] = [
  { id: 'rampen', label: 'Rampen', color: '#FF3B2F' },
  { id: 'conflicten', label: 'Conflicten', color: '#FF4D8D' },
  { id: 'vliegtuigen', label: 'Vliegtuigen', color: '#E8B48A' },
  { id: 'schepen', label: 'Schepen', color: '#5FD4E4' },
  { id: 'webcams', label: 'Webcams', color: '#9AE66E' },
  { id: 'kabels', label: 'Zeekabels', color: '#8B9DFF' },
  { id: 'windparken', label: 'Windparken', color: '#FFD166' },
  { id: 'satellieten', label: 'Satellieten', color: '#D0A8FF' },
  { id: 'onrust', label: 'Onrust per land', color: '#FFA23D' },
  { id: 'gps', label: 'GPS-storing', color: '#4DFFD2' },
];
// Legenda bij de gekleurde lagen: kleur én woorden, want kleur alleen is niet voor iedereen te zien
const LEGENDA: Record<'onrust' | 'gps', [string, string][]> = {
  onrust: [['#FFD166', '1 tot 3 punten: weinig'], ['#FF8A3D', '4 tot 7 punten: meer'], ['#FF3B2F', '8 punten of meer: veel']],
  gps: [['#FFB020', '2 tot 10% slecht: enkele'], ['#FF3B2F', 'meer dan 10% slecht: veel']],
};
const COLOR = Object.fromEntries(LAYERS.map((l) => [l.id, l.color])) as Record<LayerId, string>;
const LIVE_URL = `${BASE}/data/live.json`;
type Beeld = 'overzicht' | 'kaart' | 'nieuws';
const BEELDEN: [Beeld, string][] = [['overzicht', 'Overzicht'], ['kaart', 'Kaart'], ['nieuws', 'Nieuws']];
const PRIVE = { vliegtuigen: '#FF6FB5', schepen: '#F2EEE8', webcams: '#E6FF4D', live: '#FFFFFF' }; // privévluchten roze, jachten wit, verkeerscamera's geel, webcams met livebeeld een witte rand
type Deel = keyof typeof PRIVE; // lagen met een eigen kleur en een knop 'alleen deze'
const DEEL_NAAM: Record<Deel, string> = { vliegtuigen: 'privé', schepen: 'jachten', webcams: 'verkeer', live: 'live' };
const SEV_R = { k: 9, w: 7, o: 4 } as const;
const DETAIL_ZOOM = 6;  // daaronder worden vliegtuigen en schepen samengevoegd tot bolletjes
const FRESH_MIN = 20;   // ouder dan dit: oranje lampje

// Detailpaneel: kop met icoon en soort, een raster met vakjes, meterbalkjes en knoppen
interface Detail {
  title: string; soort: string; icon: string; color: string; lat: number; lon: number;
  vakjes: [label: string, waarde: string, alarm?: boolean][];
  balken?: [label: string, waarde: number, max: number, tekst: string][];
  sub?: string; img?: string; speler?: string; stream?: string; uitleg?: string; video?: string; liveIn?: boolean; link?: [string, string];
  ringen?: Ring[];
  berichten?: [kop: string, url: string, bron: string][]; // nieuws dat bij dit punt hoort (conflicten)
}
const nl = (n: number) => n.toLocaleString('nl-NL');
const plane = (p: Plane): Detail => ({
  title: p.call, soort: isPrive(p.call) ? 'Vliegtuig · privé of klein verkeer' : 'Vliegtuig · lijnvlucht', icon: 'vliegtuigen', color: isPrive(p.call) ? PRIVE.vliegtuigen : COLOR.vliegtuigen, lat: p.lat, lon: p.lon, sub: landNl(p.country),
  vakjes: [['Hoogte', p.alt !== null ? `${nl(p.alt)} m` : '—'], ['Snelheid', p.kmh !== null ? `${p.kmh} km/u` : '—'], ['Koers', p.hdg != null ? `${p.hdg}°` : '—'], ['Transponder', p.id.toUpperCase()]],
  balken: [
    ...(p.alt !== null ? [['Hoogte', p.alt, 13000, `${nl(p.alt)} m van ~13.000 m kruishoogte`] as [string, number, number, string]] : []),
    ...(p.kmh !== null ? [['Snelheid', p.kmh, 1000, `${p.kmh} km/u`] as [string, number, number, string]] : []),
  ],
  link: [`https://globe.adsbexchange.com/?icao=${p.id}`, 'Bekijk vlucht'],
});
const ship = (s: Ship): Detail => ({
  title: s.name, soort: s.jacht ? 'Jacht of pleziervaartuig · AIS' : 'Schip · AIS', icon: 'schepen', color: s.jacht ? PRIVE.schepen : COLOR.schepen, lat: s.lat, lon: s.lon,
  vakjes: [['Snelheid', `${s.sog.toFixed(1).replace('.', ',')} kn`], ['Koers', `${Math.round(s.cog)}°`], ['MMSI', String(s.id)], ['Status', s.sog < 0.5 ? 'Stil' : 'Varend']],
  balken: [['Snelheid', s.sog, 30, `${s.sog.toFixed(1).replace('.', ',')} knopen (${Math.round(s.sog * 1.852)} km/u)`]],
  link: [`https://www.marinetraffic.com/nl/ais/details/ships/mmsi:${s.id}`, 'Bekijk op MarineTraffic'],
});
const cam = (c: Cam): Detail => c.id.startsWith('fi-') ? {
  title: c.title, soort: 'Wegcamera · Fintraffic', icon: 'webcams', color: PRIVE.webcams, lat: c.lat, lon: c.lon, sub: c.place,
  vakjes: [], img: c.img, link: [c.img, 'Open de foto'], uitleg: 'Foto van de weg, ongeveer elke tien minuten ververst. Bron: Fintraffic / digitraffic.fi (CC BY 4.0).',
} : c.id.startsWith('tfl-') ? {
  title: c.title, soort: 'Verkeerscamera · TfL Londen', icon: 'webcams', color: PRIVE.webcams, lat: c.lat, lon: c.lon, sub: c.place,
  vakjes: [], img: c.img, video: c.img.replace(/\.jpg$/, '.mp4'), link: [c.img, 'Open de foto'], uitleg: 'Filmpje van een paar seconden, om de paar minuten ververst. Powered by TfL Open Data.',
} : c.verkeer ? {
  // Verkeerscamera: het livebeeld speelt alleen op de site van Rijkswaterstaat zelf, dus hier een link in plaats van een speler
  title: c.title, soort: 'Verkeerscamera · Rijkswaterstaat', icon: 'webcams', color: PRIVE.webcams, lat: c.lat, lon: c.lon, sub: c.place,
  vakjes: [], link: [c.url, 'Bekijk live bij Rijkswaterstaat'], uitleg: 'Het livebeeld van deze camera is alleen op de site van Rijkswaterstaat te zien. De knop opent de camera daar.',
} : ({
  title: c.title, soort: 'Webcam · Windy', icon: 'webcams', color: COLOR.webcams, lat: c.lat, lon: c.lon, sub: c.place,
  vakjes: [], img: c.img || undefined, link: [c.url, 'Bekijk op Windy'],
  // In het kaartje altijd de speler met de beelden van vandaag: die speelt daar af. De livestream is van de eigenaar van de webcam,
  // laat zich niet insluiten en opent bij Windy op een eigen pagina; daarom een aparte knop.
  speler: c.speler, stream: c.live ? `https://webcams.windy.com/webcams/stream/${encodeURIComponent(c.id)}` : undefined, liveIn: c.liveIn,
});
const kabel = (k: Kabel, lat: number, lon: number): Detail => ({
  title: k.naam, soort: `Zeekabel · ${k.soort}`, icon: 'kabels', color: COLOR.kabels, lat, lon, sub: k.beheerder || undefined,
  vakjes: [['Soort', k.soort === 'stroom' ? 'Stroomkabel' : 'Internetkabel'], ['Beheerder', k.beheerder || '—']],
  link: [`https://www.openstreetmap.org/#map=8/${lat.toFixed(3)}/${lon.toFixed(3)}`, 'Bekijk op OpenStreetMap'],
});
const STATUS_NL: Record<string, string> = { production: 'In bedrijf', construction: 'In aanbouw', approved: 'Goedgekeurd', planned: 'Gepland', 'concept/early planning': 'Gepland', dismantled: 'Ontmanteld' };
const windpark = (w: Windpark): Detail => ({
  title: w.naam, soort: `Windpark op zee · ${STATUS_NL[w.status.toLowerCase()] ?? (w.status || 'onbekend')}`, icon: 'windparken', color: COLOR.windparken, lat: w.lat, lon: w.lon, sub: w.land || undefined,
  vakjes: [['Turbines', w.turbines !== null ? nl(w.turbines) : '—'], ['Vermogen', w.mw !== null ? `${nl(w.mw)} MW` : '—'], ['Status', STATUS_NL[w.status.toLowerCase()] ?? (w.status || '—')], ['Land', w.land || '—']],
  balken: w.mw !== null ? [['Vermogen', w.mw, 1500, `${nl(w.mw)} MW (grootste parken ~1.500 MW)`]] : undefined,
  link: [`https://www.openstreetmap.org/#map=11/${w.lat}/${w.lon}`, 'Bekijk op OpenStreetMap'],
});
const sat = (s: SatEl, p: ReturnType<typeof satPos>): Detail => ({
  title: s[0], soort: `Satelliet · ${p.alt > 30000 ? 'geostationair' : p.alt > 2000 ? 'middelhoge baan' : 'lage baan'}`, icon: 'satellieten', color: COLOR.satellieten, lat: p.lat, lon: p.lon,
  vakjes: [['Hoogte', `${nl(Math.round(p.alt))} km`], ['Snelheid', `${nl(Math.round(p.kmh))} km/u`], ['Omlooptijd', `${nl(Math.round(1440 / s[8]))} min`], ['Helling', `${s[3].toFixed(1).replace('.', ',')}°`], ['NORAD-nr.', String(s[1])]],
  balken: [['Hoogte', Math.min(p.alt, 36000), 36000, `${nl(Math.round(p.alt))} km (geostationair is ~35.786 km)`]],
  link: [`https://www.n2yo.com/satellite/?s=${s[1]}`, 'Volg op N2YO'],
});
const SEV_NUM = { k: 3, w: 2, o: 1 } as const;
const ERNST: Record<FeedItem['sev'], string> = { k: 'kritiek', w: 'waarschuwing', o: 'laag' }; // bij een ramp zegt "overig" niets: groen alarm is een laag niveau
const ramp = (i: FeedItem): Detail => {
  const f = rampFeiten(i.details, i.summary);
  return {
    title: headline(i), soort: `${kindLabel(i.kind)} · ${ERNST[i.sev]}`, icon: 'rampen', color: kindColor(i.kind), lat: i.lat!, lon: i.lon!,
    sub: i.place && !headline(i).includes(i.place) ? i.place : undefined, // staat de plaats al in de kop, dan niet nog eens
    uitleg: f.verloop ?? (i.summary || undefined),
    // Zonder waarde geen leeg vakje; de feiten van de bron (gebied, oppervlak, getroffen mensen) komen ervoor in de plaats
    vakjes: [['Soort', kindLabel(i.kind)], ['Ernst', ERNST[i.sev], i.sev === 'k'], ...(i.value ? [['Waarde', i.value] as [string, string]] : []), ...f.vakjes, ['Bron', i.source], ['Gemeld', ago(i.time, Date.now())]],
    balken: [['Ernst', SEV_NUM[i.sev], 3, ERNST[i.sev]]],
    link: [i.url, 'Lees meer'],
    ringen: ringenVoor(i),
  };
};

/** Kaartje van een conflict: wat het is, en het nieuws erover uit de eigen bronnen van dit moment. */
const conflict = (c: Conflict, nieuws: FeedItem[]): Detail => {
  const b = nieuws.filter((i) => conflictVan(`${i.title} ${i.summary}`)?.id === c.id).sort((x, y) => Date.parse(y.time) - Date.parse(x.time));
  return {
    title: c.naam, soort: `Conflict · ${c.regio}`, icon: 'conflicten', color: COLOR.conflicten, lat: c.lat, lon: c.lon,
    vakjes: [['Regio', c.regio], ['Berichten, 24 uur', String(b.length)]],
    uitleg: b.length ? 'Laatste berichten uit je eigen nieuwsbronnen:' : 'Geen berichten over dit conflict in de laatste 24 uur. De plek op de kaart is een aanduiding van het gebied, geen frontlijn.',
    berichten: b.slice(0, 5).map((i) => [headline(i), i.url, i.source]),
    link: [CFR_URL, 'Achtergrond bij de Global Conflict Tracker'],
  };
};

type Hit = [number, number, Detail];

// Eenvoudige lijn-iconen (24×24), kleur via currentColor
const PATHS: Record<string, string> = {
  rampen: 'M12 3 2 20h20L12 3Zm0 6v5m0 3v.5',
  vliegtuigen: 'M12 2v20m0-12-9 5v2l9-3 9 3v-2l-9-5Zm-3 11h6',
  schepen: 'M4 15h16l-2 5H6l-2-5Zm2 0V9h12v6M12 9V4m-3 2h6',
  webcams: 'M3 7h12v10H3zM15 11l6-3v8l-6-3',
  satellieten: 'm8 8 8 8M5 11l6-6 3 3-6 6-3-3Zm8 8 6-6-3-3M4 20a6 6 0 0 0 5-2',
  kabels: 'M3 17c4 0 4-10 9-10s5 10 9 10M3 17h2m14 0h2',
  conflicten: 'M5 21V4m0 1h11l-2 3.5 2 3.5H5',
  onrust: 'M5 20V11m5 9V5m5 15v-7m5 7v-4',
  gps: 'M12 3v4m0 10v4M3 12h4m10 0h4m-9-3a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z',
  windparken: 'M12 12v10m0-10-6-6m6 6 8-3m-8 3-1 8M12 12a1.5 1.5 0 1 0 0-.01',
  lagen: 'm12 3 9 5-9 5-9-5 9-5Zm-9 9 9 5 9-5M3 16l9 5 9-5',
  punt: 'M12 21s-7-6.2-7-12a7 7 0 0 1 14 0c0 5.8-7 12-7 12Zm0-9.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z',
  wereld: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm-9 9h18M12 3c3 3.5 3 14.5 0 18M12 3c-3 3.5-3 14.5 0 18',
  locatie: 'M12 2v4m0 12v4M2 12h4m12 0h4M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z',
  zoek: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14Zm9 16-4-4',
  oog: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Zm10-3a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z',
  oogdicht: 'M3 3l18 18M10.6 5.1A10 10 0 0 1 12 5c6 0 10 7 10 7a17 17 0 0 1-3 3.8M6.6 6.6A17 17 0 0 0 2 12s4 7 10 7a10 10 0 0 0 4-.8',
};
const Icon = ({ name }: { name: string }) => (
  <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={PATHS[name]} /></svg>
);

export default function LiveMap() {
  preload(LIVE_URL, { as: 'fetch', crossOrigin: 'anonymous' }); // begint al met ophalen voordat de kaartcode geladen is
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<LMap | null>(null);
  const groups = useRef<Partial<Record<LayerId, LayerGroup>>>({});
  const data = useRef<{ planes: Plane[]; ships: Ship[]; cams: Cam[]; rampen: FeedItem[]; sats: SatEl[] }>({ planes: [], ships: [], cams: [], rampen: [], sats: [] });
  const nieuwsRef = useRef<FeedItem[]>([]); // dezelfde berichten, voor het kaartje van een conflict
  const [nieuws, setNieuws] = useState<FeedItem[]>([]); // voor het nieuwsblok in het overzicht
  const [update, setUpdate] = useState<Nieuwsupdate | null>(null); // het uuroverzicht van de geplande taak
  const [on, setOn] = useState<Record<LayerId, boolean>>({ rampen: true, conflicten: true, vliegtuigen: true, schepen: true, webcams: true, kabels: true, windparken: true, satellieten: true, onrust: false, gps: false });
  const [count, setCount] = useState<Partial<Record<LayerId, number>>>({});
  const [lijsten, setLijsten] = useState<Partial<Record<'onrust' | 'gps', { t: string; d: Detail }[]>>>({}); // de zwaarst getroffen landen en vakken, als knoppen (de kaart zelf is alleen met muis of tik te bedienen)
  const [notes, setNotes] = useState<Partial<Record<LayerId, string>>>({});
  const [stamp, setStamp] = useState('');
  const [sel, setSel] = useState<Detail | null>(null);
  const [camDag, setCamDag] = useState(false); // webcam met livestream: live of de beelden van vandaag
  useEffect(() => setCamDag(false), [sel]);
  const [zoekOpen, setZoekOpen] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [base, setBase] = useState<Base>('satelliet');
  const [panel, setPanel] = useState(false); // lagenpaneel op de telefoon
  const [hist, setHist] = useState<Meting[]>([]);
  const [routes, setRoutes] = useState<Record<string, Route>>({});
  const [toets, setToets] = useState('⌘K'); // pas in de browser bepalen, anders verschilt de pagina van de gebouwde versie
  useEffect(() => { if (!/Mac|iPhone|iPad/.test(navigator.platform)) setToets('Ctrl K'); }, []);
  const [prive, setPrive] = useState({ vliegtuigen: 0, schepen: 0, webcams: 0, live: 0 });
  const [alleen, setAlleen] = useState({ vliegtuigen: false, schepen: false, webcams: false, live: false }); // alleen privévluchten, jachten of verkeerscamera's tonen
  const alleenRef = useRef(alleen), hertekenRef = useRef<() => void>(() => {});
  const wisselAlleen = (id: Deel) => {
    alleenRef.current = { ...alleenRef.current, [id]: !alleenRef.current[id] };
    setAlleen(alleenRef.current);
    hertekenRef.current();
  };
  // Gezocht of aangeklikt wat het filter nu verbergt: dan gaat het filter uit, anders opent het kaartje zonder dat je iets op de kaart ziet
  const toonOndanksFilter = (id: Deel, hoortErbij: boolean) => { if (alleenRef.current[id] && !hoortErbij) wisselAlleen(id); };
  const [beeld, setBeeld] = useState<Beeld>('overzicht'); // je begint op het overzicht; zoeken en klikken op de bol brengen je naar de kaart
  const [nieuwsOpen, setNieuwsOpen] = useState(false); // het nieuws laadt pas als je het opent en blijft daarna staan (zoekterm en filter blijven bewaard)
  // Het adres onthoudt de weergave (#kaart, #nieuws), zodat een link of herladen op dezelfde plek uitkomt
  useEffect(() => {
    // Ook als alleen het adres verandert (een link naar #nieuws terwijl de pagina al open staat)
    const lees = () => { const h = location.hash.slice(1); setBeeld(h === 'kaart' || h === 'nieuws' ? h : 'overzicht'); };
    lees();
    addEventListener('hashchange', lees);
    return () => removeEventListener('hashchange', lees);
  }, []);
  useEffect(() => {
    if (beeld === 'nieuws') setNieuwsOpen(true);
    const doel = beeld === 'overzicht' ? location.pathname + location.search : `#${beeld}`;
    if ((location.hash || '') !== (beeld === 'overzicht' ? '' : `#${beeld}`)) history.replaceState(null, '', doel);
  }, [beeld]);
  const [center, setCenter] = useState({ lat: 30, lon: 10 });
  const [globePts, setGlobePts] = useState<GlobePoint[]>([]);
  const setBaseRef = useRef<(b: Base) => void>(() => {});
  const drawSatsRef = useRef(() => {});
  const drawOnrustRef = useRef(() => {});
  const drawGpsRef = useRef(() => {});
  const ringenRef = useRef<(d: Detail | null, zoom?: boolean) => void>(() => {});

  useEffect(() => {
    let dead = false, night: Polygon | undefined, nightTimer: ReturnType<typeof setInterval> | undefined, satTimer: ReturnType<typeof setInterval> | undefined, liveTimer: ReturnType<typeof setInterval> | undefined, feedTimer: ReturnType<typeof setInterval> | undefined, stopLive = () => {}, stopFeeds = () => {};
    const tick = setInterval(() => setNow(Date.now()), 60_000);
    const esc = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setZoekOpen(true); return; }
      if (e.key === '/' && !(e.target instanceof HTMLInputElement)) { e.preventDefault(); setZoekOpen(true); return; }
      if (e.key === 'Escape') { setSel(null); setPanel(false); }
    };
    document.addEventListener('keydown', esc);
    (async () => {
      const L = (await import('leaflet')).default;
      if (dead || !box.current) return;
      const base = savedBase();
      setBase(base);
      // tolerance: een stip van 4 px is met een vinger niet te raken, dus 10 px speling eromheen
      const m = L.map(box.current, { preferCanvas: true, renderer: L.canvas({ tolerance: 10 }), minZoom: 2, maxBounds: [[-85, -200], [85, 200]], maxBoundsViscosity: 1 })
        .setView(box.current.clientWidth > 2800 ? [42, 10] : [30, 10], box.current.clientWidth > 2800 ? 4 : 3); // één wereld (tegels met noWrap): op een heel breed scherm een stap verder ingezoomd, anders blijft de helft leeg
      map.current = m;
      // Twee achtergronden: satelliet (EOX Sentinel-2, gratis niet-commercieel met bronvermelding) en kaart (OSM, donker gemaakt)
      const eox = 'https://tiles.maps.eox.at/wmts/1.0.0';
      // Bij een browserzoom als 80% of 110% vallen tegels niet op hele schermpixels en schijnt de achtergrond als haarlijn door de naden.
      // Elke tegel één pixel groter tekenen dicht de naad; samen met gewoon mengen in de opmaak (anders tellen overlappende randen op tot een lichte lijn).
      // shortcut: gebruikt de interne functie _initTile van Leaflet 1.9; bij een nieuwe hoofdversie van Leaflet opnieuw nalopen met de naadmeting.
      const dicht = <T extends import('leaflet').GridLayer>(laag: T): T => {
        const l = laag as T & { _initTile: (t: HTMLElement) => void }, init = l._initTile;
        l._initTile = function (this: T, t: HTMLElement) { init.call(this, t); const g = this.getTileSize(); t.style.width = `${g.x + 1}px`; t.style.height = `${g.y + 1}px`; };
        return laag;
      };
      const bases: Record<Exclude<Base, 'gloed'>, Layer> = {
        satelliet: L.layerGroup([
          dicht(L.tileLayer(`${eox}/s2cloudless-2024_3857/default/g/{z}/{y}/{x}.jpg`, { noWrap: true,
            maxZoom: 19, maxNativeZoom: 14, className: 'tegels-satelliet',
            attribution: '<a href="https://s2maps.eu">Sentinel-2 cloudless</a> door <a href="https://eox.at">EOX IT Services GmbH</a> (bevat aangepaste Copernicus Sentinel-gegevens 2024)',
          })),
          L.tileLayer(`${eox}/overlay_bright_3857/default/g/{z}/{y}/{x}.png`, { noWrap: true, maxZoom: 19, maxNativeZoom: 16, attribution: 'Grenzen en namen &copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>-bijdragers, weergave &copy; EOX' }),
        ]),
        kaart: dicht(L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { noWrap: true,
          maxZoom: 19, className: 'tegels-donker',
          attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>-bijdragers',
        })),
      };
      m.createPane('nacht').style.zIndex = '350'; // nachtschaduw, en bij Gloed ook het land
      // Gloed: landen als vlakken (Natural Earth) met een oranje gloed; ver ingezoomd neemt de satelliet het over
      // Eigen landnamen in het Nederlands: de namen van de satellietkaart zijn donker en vielen hier weg
      const namen = L.layerGroup([], { attribution: 'Landsgrenzen: <a href="https://www.naturalearthdata.com">Natural Earth</a>' });
      let landnamen: [string, number, number, number][] = [];
      const toonNamen = () => {
        namen.clearLayers();
        const z = m.getZoom();
        for (const [naam, lat, lon, vanaf] of landnamen) {
          if (vanaf > z) continue;
          const el = document.createElement('span');
          el.textContent = naam;
          L.marker([lat, lon], { pane: 'nacht', interactive: false, keyboard: false, icon: L.divIcon({ className: 'landnaam', html: el, iconSize: [0, 0] }) }).addTo(namen);
        }
      };
      const land = L.layerGroup();
      let landState: 'leeg' | 'laden' | 'klaar' = 'leeg', cur: Base = base, shown = '';
      const showBase = (b: Base) => {
        cur = b;
        const want = b === 'gloed' ? (m.getZoom() > GLOED_MAX ? 'satelliet' : 'gloed') : b;
        if (want === shown) return;
        shown = want;
        for (const l of [...Object.values(bases), land, namen]) l.remove();
        if (want !== 'gloed') { bases[want].addTo(m); return; }
        land.addTo(m); namen.addTo(m);
        if (landState !== 'leeg') return;
        landState = 'laden';
        fetch(`${BASE}/kaart/landen.json`).then((r) => r.json() as Promise<[number, number][][][]>).then((landen) => {
          // één vlak met alle landen: één tekenopdracht in plaats van 226
          const vlak = landen.flat().map((ring) => [ring]);
          // Gloed als twee brede, doorzichtige randen: een CSS-vervaging over het hele canvas kostte te veel bij het slepen
          // In de laag van de nachtschaduw (scheelt een extra canvas), eronder: bringToBack
          L.polygon(vlak, { pane: 'nacht', interactive: false, color: '#FF8A3D', weight: 0.8, fillColor: '#141C28', fillOpacity: 1 }).addTo(land).bringToBack();
          for (const [weight, opacity] of [[5, 0.2], [9, 0.1]]) L.polygon(vlak, { pane: 'nacht', interactive: false, fill: false, color: '#FF6A1A', weight, opacity }).addTo(land).bringToBack();
          landState = 'klaar';
          // Namen zijn een extra: zonder dit bestand blijft de kaart gewoon werken
          fetch(`${BASE}/kaart/landnamen.json`).then((r) => r.json()).then((n) => { if (Array.isArray(n)) { landnamen = n.filter((x) => Array.isArray(x) && typeof x[0] === 'string' && x.slice(1, 4).every(Number.isFinite)); toonNamen(); } }).catch(() => {});
        }).catch(() => { landState = 'leeg'; setBase('satelliet'); showBase('satelliet'); }); // zonder landen geen kaart: terug naar satelliet
      };
      showBase(base);
      m.on('zoomend', () => { if (cur === 'gloed') { showBase('gloed'); toonNamen(); } });
      setBaseRef.current = showBase;
      m.attributionControl.addAttribution('Satellieten: <a href="https://celestrak.org">CelesTrak</a>, GPS-storing: <a href="https://adsb.lol">adsb.lol</a> (ODbL), windparken: <a href="https://emodnet.ec.europa.eu">EMODnet</a>, zeekabels: OpenStreetMap, vliegtuigen: <a href="https://opensky-network.org">OpenSky</a>, schepen: <a href="https://openwaters.io/ais/">Open Waters AIS</a> (met gegevens van AISHub, aisstream.io en BarentsWatch; bevat gegevens onder de Noorse licentie voor open overheidsgegevens, NLOD, verspreid door Kystverket), <a href="https://www.digitraffic.fi/en/marine-traffic/">Fintraffic / digitraffic.fi</a> (CC BY 4.0) en <a href="https://aisstream.io">aisstream.io</a>, webcams: <a href="https://www.windy.com/webcams">Windy.com</a>, verkeerscamera\'s: <a href="https://www.rwsverkeersinfo.nl">Rijkswaterstaat</a> / INMOVES, wegcamera\'s: Fintraffic / digitraffic.fi (CC BY 4.0) en Powered by TfL Open Data, zoeken: <a href="https://nominatim.org">Nominatim</a>');
      // Bronregel: ingeklapt tot één korte regel, een klik of Enter klapt de volledige lijst uit
      const bron = m.attributionControl.getContainer()!;
      bron.tabIndex = 0; bron.setAttribute('role', 'button'); bron.setAttribute('aria-expanded', 'false'); bron.setAttribute('aria-label', 'Bronnen van de kaart tonen of verbergen');
      const wissel = (e: Event) => { if ((e.target as HTMLElement).closest('a')) return; bron.setAttribute('aria-expanded', String(bron.classList.toggle('open'))); e.stopPropagation(); };
      bron.addEventListener('click', wissel);
      bron.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); wissel(e); } });
      m.on('click', () => setSel(null));
      // Wereldbol draait mee, hooguit 8 keer per seconde: elke update tekent de hele pagina opnieuw
      let lastCenter = 0;
      const center = (e: { type: string }) => {
        const t = performance.now();
        if (e.type === 'move' && t - lastCenter < 125) return;
        lastCenter = t;
        const c = m.getCenter().wrap(); setCenter({ lat: c.lat, lon: c.lng });
      };
      m.on('move moveend', center);

      // Dag- en nachtgrens, elke minuut bijgewerkt; onder de stippen
      const drawNight = () => {
        night?.remove();
        night = L.polygon(nightPolygon(new Date()), { pane: 'nacht', interactive: false, stroke: false, fillColor: '#000', fillOpacity: 0.35 }).addTo(m);
      };
      drawNight();
      nightTimer = setInterval(drawNight, 60_000);

      m.createPane('lijnen').style.zIndex = '380'; // kabels en windparken onder de stippen
      m.createPane('onrust').style.zIndex = '355'; // landkleuring boven het land en de nachtschaduw, onder de stippen
      for (const l of LAYERS) groups.current[l.id] = L.layerGroup().addTo(m);
      m.removeLayer(groups.current.gps!);
      m.removeLayer(groups.current.onrust!); // standaard uit: het landenbestand is 1 MB en wordt pas bij aanzetten geladen
      const g = groups.current as Record<LayerId, LayerGroup>;
      const note = (id: LayerId, t: string) => setNotes((n) => ({ ...n, [id]: t }));
      const pick = (d: Detail) => (e: { originalEvent?: Event }) => { if (e.originalEvent) L.DomEvent.stopPropagation(e as never); setSel(d); };
      const dot = (lat: number, lon: number, color: string, r: number, d: Detail) =>
        L.circleMarker([lat, lon], { radius: r, color, weight: 1, fillColor: color, fillOpacity: 0.8 }).on('click', pick(d));

      // Bolletje met aantal; klik zoomt in
      const bundel = (id: LayerId, c: { lat: number; lon: number; n: number }, z: number) => {
        const size = Math.round(20 + Math.min(20, Math.log10(c.n) * 8));
        return L.marker([c.lat, c.lon], {
          icon: L.divIcon({ className: `bundel bundel-${id}`, html: `<span>${c.n > 999 ? (c.n / 1000).toFixed(1).replace('.', ',') + 'k' : c.n}</span>`, iconSize: [size, size] }),
          keyboard: false, title: `${c.n} ${id}, klik om in te zoomen`,
        }).on('click', () => m.setView([c.lat, c.lon], Math.min(z + 2, DETAIL_ZOOM)));
      };

      // Vliegtuig-, schip- en satellietvorm op hetzelfde canvas als de stippen (10.000 DOM-elementen zou te traag zijn).
      // De vorm past binnen de straal van de marker, zodat aanklikken en opnieuw tekenen van Leaflet blijven kloppen.
      // shortcut: gebruikt Leaflets interne canvas-functies (_ctx, _fillStroke); controleren bij een Leaflet-update naar 2.x
      const VLIEGTUIG: [number, number][] = [[0, -2.2], [0.28, -1.4], [0.3, -0.5], [2.1, 0.55], [2.1, 0.95], [0.3, 0.35], [0.25, 1.3], [0.95, 1.95], [0.95, 2.25], [0, 2]]; // rechterhelft, neus omhoog
      const SCHIP: [number, number][] = [[0, -2.25], [0.55, -1.5], [0.85, -0.5], [0.85, 1.9], [0.55, 2.25], [0, 2.25]]; // rechterhelft van de romp, boeg omhoog
      const SATELLIET: [number, number, number, number][] = [[-0.6, -0.85, 1.2, 1.7], [-2.3, -0.5, 0.62, 1], [-1.58, -0.5, 0.62, 1], [0.96, -0.5, 0.62, 1], [1.68, -0.5, 0.62, 1], [-0.96, -0.1, 0.36, 0.2], [0.6, -0.1, 0.36, 0.2], [-0.08, -1.25, 0.16, 0.4]]; // kast, vier paneeldelen, twee armen, antennesteel
      const Vorm = L.CircleMarker.extend({
        _updatePath(this: any) {
          const r = this._renderer, ctx = r._ctx as CanvasRenderingContext2D, p = this._point, k = this._radius / 2.3;
          if (!r._drawing || this._empty()) return;
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.beginPath();
          if (this.options.vorm === 'satelliet') {
            ctx.rotate(-0.5); // schuin, zoals een satelliet meestal getekend wordt
            for (const [x, y, w, h] of SATELLIET) ctx.rect(x * k, y * k, w * k, h * k);
            ctx.moveTo(0.42 * k, -1.55 * k); ctx.arc(0, -1.55 * k, 0.42 * k, 0, Math.PI * 2); // schotel
          } else {
            const schip = this.options.vorm === 'schip', helft = schip ? SCHIP : VLIEGTUIG;
            ctx.rotate(((this.options.hdg ?? 0) * Math.PI) / 180);
            helft.forEach(([x, y], i) => (i ? ctx.lineTo(x * k, y * k) : ctx.moveTo(x * k, y * k)));
            for (let i = helft.length - 2; i > 0; i--) ctx.lineTo(-helft[i][0] * k, helft[i][1] * k); // linkerhelft gespiegeld
            ctx.closePath();
            if (schip) ctx.rect(-0.45 * k, 0.7 * k, 0.9 * k, 0.75 * k); // brug: Leaflet vult met 'evenodd', dus dit wordt een uitsparing
          }
          ctx.restore(); // het pad blijft staan; de lijndikte hoort niet mee te draaien of te schalen
          r._fillStroke(ctx, this);
        },
      });

      // Vliegtuigen en schepen: bolletjes met aantal bij uitzoomen, losse vliegtuigjes en scheepjes bij inzoomen
      let lastKey = '';
      const drawDense = (force = false) => {
        const z = m.getZoom(), key = z < DETAIL_ZOOM ? `c${z}` : 'los';
        if (key === lastKey && !force) return;
        lastKey = key;
        const kies = alleenRef.current;
        const planes = kies.vliegtuigen ? data.current.planes.filter((p) => isPrive(p.call)) : data.current.planes;
        const ships = kies.schepen ? data.current.ships.filter((s) => s.jacht) : data.current.ships;
        for (const [id, items] of [['vliegtuigen', planes], ['schepen', ships]] as const) {
          g[id].clearLayers();
          if (z < DETAIL_ZOOM) {
            const b = m.getBounds().pad(0.3); // alleen wat in beeld is: bij zoom 5 scheelt dat 1500 bolletjes
            for (const c of cluster<Plane | Ship>(items, 360 / 2 ** (z + 2))) if (b.contains([c.lat, c.lon])) bundel(id, c, z).addTo(g[id]);
          } else if (id === 'vliegtuigen') {
            const b = m.getBounds().pad(0.3); // alleen wat in beeld is: scheelt duizenden vliegtuigjes
            for (const p of planes) if (b.contains([p.lat, p.lon])) new (Vorm as any)([p.lat, p.lon], { radius: 9, hdg: p.hdg, color: '#08090B', weight: 0.8, fillColor: isPrive(p.call) ? PRIVE.vliegtuigen : COLOR.vliegtuigen, fillOpacity: 1 })
              .on('click', pick(plane(p))).addTo(g.vliegtuigen);
          } else {
            const b = m.getBounds().pad(0.3); // alleen wat in beeld is
            for (const s of ships) if (b.contains([s.lat, s.lon])) new (Vorm as any)([s.lat, s.lon], { radius: 8, vorm: 'schip', hdg: s.cog, color: '#08090B', weight: 0.8, fillColor: s.jacht ? PRIVE.schepen : COLOR.schepen, fillOpacity: 1 }).on('click', pick(ship(s))).addTo(g.schepen);
          }
        }
      };
      // Verkeerscamera's zijn er maar een paar tussen duizend webcams: eigen kleur, iets groter, en bovenop getekend
      const tekenCams = () => {
        g.webcams.clearLayers();
        // Twee knoppen op deze laag: 'verkeer' en 'live'. Staat er een aan, dan blijft alleen over wat bij een aangezette knop hoort
        const { webcams: verkeer, live } = alleenRef.current, alles = !verkeer && !live;
        for (const c of data.current.cams) if (alles && !c.verkeer && !c.liveIn) dot(c.lat, c.lon, COLOR.webcams, 4, cam(c)).addTo(g.webcams);
        // Uitgezoomd vormden de 811 Finse en 805 Londense verkeerscamera's één gele vlek: daar een bolletje met aantal, net als bij vliegtuigen
        const z = m.getZoom(), vk = alles || verkeer ? data.current.cams.filter((c) => c.verkeer) : [];
        if (z < DETAIL_ZOOM) for (const c of cluster<Cam>(vk, 360 / 2 ** (z + 2))) (c.n > 1 ? bundel('webcams', c, z) : dot(c.lat, c.lon, PRIVE.webcams, 6, cam(vk.find((v) => v.lat === c.lat && v.lon === c.lon) ?? vk[0]))).addTo(g.webcams);
        else for (const c of vk) dot(c.lat, c.lon, PRIVE.webcams, 6, cam(c)).addTo(g.webcams);
        // Livebeeld: groene stip met witte rand, bovenop, zodat je ze tussen de fotocamera's terugvindt
        for (const c of data.current.cams) if (c.liveIn && (alles || live)) L.circleMarker([c.lat, c.lon], { radius: 5, color: PRIVE.live, weight: 2, fillColor: COLOR.webcams, fillOpacity: 1 }).on('click', pick(cam(c))).addTo(g.webcams);
      };
      hertekenRef.current = () => { drawDense(true); tekenCams(); };
      m.on('zoomend', () => tekenCams()); // de bolletjes van de verkeerscamera's horen bij het zoomniveau
      m.on('moveend', () => drawDense(true)); // alleen wat in beeld is wordt getekend, dus na elke verschuiving opnieuw (moveend volgt ook op zoomen)

      // Conflicten: vaste lijst, als gestippelde ring zodat ze niet op een ramp lijken; het nieuws erbij wordt pas bij het aantikken gezocht
      for (const c of CONFLICTEN) L.circleMarker([c.lat, c.lon], { radius: 10, color: COLOR.conflicten, weight: 2, dashArray: '3 4', fillColor: COLOR.conflicten, fillOpacity: 0.18 })
        .on('click', (e) => { L.DomEvent.stopPropagation(e); setSel(conflict(c, nieuwsRef.current)); }).addTo(g.conflicten);
      setCount((n) => ({ ...n, conflicten: CONFLICTEN.length }));

      // Rampen: dezelfde feeds.json als het dashboard; kritieke rampen pulseren
      // Elke minuut opnieuw: het bestand is klein, en belangrijk nieuws en nieuwe rampen moeten er zonder herladen staan
      let feedStamp = '', feedEtag = '';
      const loadFeeds = () => { if (document.hidden && feedStamp) return; // de eerste keer altijd, ook als het tabblad op de achtergrond opent
        // Ouder dan een dag is geen nieuws meer: dan liever niets tonen
        fetch(`${BASE}/data/nieuwsupdate.json?t=${Date.now()}`, { cache: 'no-store' }).then((r) => r.json() as Promise<Nieuwsupdate | null>)
          .then((u) => { if (!dead) setUpdate(u && Date.now() - Date.parse(u.tijd) < 24 * 3600_000 ? u : null); }).catch(() => {});
        // Elke minuut vragen is alleen goedkoop als er bij 'niet gewijzigd' niets binnenkomt (ETag), net als bij de vliegtuigen
        fetch(`${BASE}/data/feeds.json?t=${Date.now()}`, { cache: 'no-store', headers: feedEtag ? { 'If-None-Match': feedEtag } : {} }).then((r) => {
          if (r.status === 304) return null;
          feedEtag = r.headers.get('ETag') ?? '';
          return r.json() as Promise<FeedResponse>;
        }).then((d) => {
        if (dead || !d || d.generatedAt === feedStamp) return;
        feedStamp = d.generatedAt;
        g.rampen.clearLayers();
        const pins = d.items.filter((i) => i.section === 'rampen' && Number.isFinite(i.lat) && Number.isFinite(i.lon));
        data.current.rampen = pins;
        nieuwsRef.current = d.items.filter((i) => i.section !== 'rampen');
        setNieuws(nieuwsRef.current);
        for (const i of pins) {
          if (i.sev === 'k') L.marker([i.lat!, i.lon!], { icon: L.divIcon({ className: 'puls', html: `<i style="--c:${kindColor(i.kind)}"></i>`, iconSize: [44, 44] }), interactive: false, keyboard: false }).addTo(g.rampen);
          dot(i.lat!, i.lon!, kindColor(i.kind), SEV_R[i.sev], ramp(i)).addTo(g.rampen);
        }
        setCount((c) => ({ ...c, rampen: pins.length }));
        drawOnrustRef.current();
      }).catch(() => { if (!feedStamp) note('rampen', 'Rampen konden niet worden geladen'); }); };
      loadFeeds();
      feedTimer = setInterval(loadFeeds, 60_000);
      document.addEventListener('visibilitychange', loadFeeds); // terug op het tabblad: meteen verversen
      stopFeeds = () => document.removeEventListener('visibilitychange', loadFeeds);

      // Satellieten: baangegevens per dag opgehaald, positie elke 10 s hier uitgerekend
      let sats: SatEl[] = [], satPts: ({ s: SatEl } & ReturnType<typeof satPos>)[] = [], satAt = 0;
      // Uitgezoomd: alle satellieten als stipjes op één eigen canvas (17.000 losse markers zou te traag zijn)
      // Het canvas zit in een eigen kaartlaag en schuift tijdens het slepen vanzelf mee; pas na het loslaten wordt opnieuw getekend
      const satPane = m.createPane('satdots'); satPane.style.zIndex = '390'; satPane.style.pointerEvents = 'none';
      const cv = L.DomUtil.create('canvas', '', satPane), ctx = cv.getContext('2d')!, PAD = 0.3;
      const paintSats = () => {
        const size = m.getSize(), dpr = window.devicePixelRatio || 1, z = m.getZoom();
        const w = Math.round(size.x * (1 + 2 * PAD)), h = Math.round(size.y * (1 + 2 * PAD)), ox = size.x * PAD, oy = size.y * PAD;
        const show = satPts.length > 0 && m.hasLayer(g.satellieten) && z < DETAIL_ZOOM;
        cv.style.display = show ? '' : 'none'; // geen onzichtbare extra laag meeslepen
        if (!show) return;
        if (cv.width !== w * dpr || cv.height !== h * dpr) { cv.width = w * dpr; cv.height = h * dpr; cv.style.width = `${w}px`; cv.style.height = `${h}px`; }
        L.DomUtil.setPosition(cv, m.containerPointToLayerPoint([-ox, -oy]));
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, w, h);
        ctx.fillStyle = COLOR.satellieten; ctx.globalAlpha = 0.5; // doorzichtig: 17.000 stipjes bedekken anders de kaart
        const W = 256 * 2 ** z; // breedte van één wereld in pixels: de kaart herhaalt zich
        for (const p of satPts) {
          const pt = m.latLngToContainerPoint([p.lat, p.lon]);
          for (let x = (((pt.x + ox) % W) + W) % W; x < w; x += W) ctx.fillRect(x - 1, pt.y + oy - 1, 2, 2);
        }
      };
      const drawSats = () => {
        if (!sats.length || document.hidden) return;
        g.satellieten.clearLayers();
        if (m.hasLayer(g.satellieten)) {
          const t = Date.now();
          if (t - satAt > 9000) { satPts = sats.map((s) => ({ s, ...satPos(s, t) })); satAt = t; }
          if (m.getZoom() >= DETAIL_ZOOM) { // ingezoomd: aanklikbare stippen, alleen wat in beeld is
            const b = m.getBounds().pad(0.2);
            for (const p of satPts) if (b.contains([p.lat, p.lon])) new (Vorm as any)([p.lat, p.lon], { radius: 12, vorm: 'satelliet', color: '#08090B', weight: 0.8, fillColor: COLOR.satellieten, fillOpacity: 1 }).on('click', pick(sat(p.s, p))).addTo(g.satellieten);
          }
        }
        paintSats();
      };
      drawSatsRef.current = drawSats;

      // Onrust per land: landen kleuren naar conflicten (4 punten) en kritieke (3) of waarschuwende (2) rampen; klik op een gekleurd land geeft de uitleg
      let landen: Land[] | null = null, landNamen: [string, number, number, number][] = [], onrust: Onrust[] = [], onrustLaden = false;
      const labelVan = (i: number) => landNamen.find(([, la, lo]) => landen![i].some((r) => inRing(la, lo, r)));
      const naamVan = (i: number) => labelVan(i)?.[0] ?? 'Onbekend land';
      const tekenOnrust = () => {
        g.onrust.clearLayers();
        if (!landen || !m.hasLayer(g.onrust)) return;
        const punten: Punt[] = [
          ...CONFLICTEN.map((c) => ({ lat: c.lat, lon: c.lon, punten: 4, tekst: `Conflict: ${c.naam}` })),
          ...data.current.rampen.filter((i) => i.sev !== 'o').map((i) => ({ lat: i.lat!, lon: i.lon!, punten: SEV_NUM[i.sev], tekst: `${kindLabel(i.kind)} (${SEV_LABEL[i.sev]})` })),
        ];
        onrust = onrustPerLand(landen, punten);
        onrust.forEach((o, i) => { if (o.score) L.polygon(landen![i].map((r) => [r]), { pane: 'onrust', interactive: false, color: onrustKleur(o.score), weight: 1, fillColor: onrustKleur(o.score), fillOpacity: 0.35 }).addTo(g.onrust); });
        setCount((c) => ({ ...c, onrust: onrust.filter((o) => o.score).length }));
        setLijsten((l) => ({ ...l, onrust: onrust.map((o, i) => ({ o, i })).filter((x) => x.o.score).sort((a, b) => b.o.score - a.o.score).slice(0, 5)
          .map(({ o, i }) => { const [, la, lo] = labelVan(i) ?? ['', landen![i][0][0][0], landen![i][0][0][1]]; return { t: `${naamVan(i)}: ${o.score} punten`, d: onrustDetail(i, la, lo) }; }) }));
      };
      drawOnrustRef.current = () => {
        if (landen || onrustLaden || !m.hasLayer(g.onrust)) { tekenOnrust(); return; }
        onrustLaden = true;
        Promise.all([fetch(`${BASE}/kaart/landen.json`).then((r) => r.json()), fetch(`${BASE}/kaart/landnamen.json`).then((r) => r.json()).catch(() => [])])
          .then(([l, n]) => { landen = l as Land[]; landNamen = Array.isArray(n) ? n : []; tekenOnrust(); })
          .catch(() => { note('onrust', 'Landen konden niet worden geladen'); }).finally(() => { onrustLaden = false; });
      };
      const onrustDetail = (i: number, lat: number, lon: number): Detail => {
        const o = onrust[i], tel = (w: string) => o.redenen.filter((r) => r.startsWith(w)).length;
        return {
          title: naamVan(i), soort: 'Onrust per land', icon: 'onrust', color: onrustKleur(o.score), lat, lon, sub: undefined,
          uitleg: `Dit telt mee: ${o.redenen.join(', ')}. Eigen telling van World Guard: een conflict is 4 punten, een kritieke ramp 3 en een waarschuwing 2. Rampen op zee tellen niet mee.`,
          vakjes: [['Onrustpunten', String(o.score)], ['Conflicten', String(tel('Conflict'))], ['Rampen', String(o.redenen.length - tel('Conflict'))]],
        };
      };
      const onrustKaart = (lat: number, lon: number): Detail | null => {
        if (!landen || !m.hasLayer(g.onrust)) return null;
        const i = landVan(landen, lat, lon);
        return i < 0 || !onrust[i]?.score ? null : onrustDetail(i, lat, lon);
      };
      m.on('click', (e) => setSel(gpsKaart(e.latlng.lat, e.latlng.lng) ?? onrustKaart(e.latlng.lat, e.latlng.lng))); // klik op het land: uitleg; elders sluit het kaartje

      // GPS-storing: vakken van 1° waar vliegtuigen een slechte navigatienauwkeurigheid melden (gegevens per uur, pas geladen als de laag aan gaat)
      let gps: GpsCel[] | null = null, gpsLaden = false;
      const ernst = (c: GpsCel) => c.slecht / c.n;
      const gpsKleur = (c: GpsCel) => (ernst(c) > GPS_HOOG ? '#FF3B2F' : '#FFB020');
      const tekenGps = () => {
        g.gps.clearLayers();
        if (!gps || !m.hasLayer(g.gps)) return;
        const hier = gps.filter((c) => ernst(c) > GPS_DREMPEL);
        for (const c of hier) L.rectangle([[c.lat - 0.5, c.lon - 0.5], [c.lat + 0.5, c.lon + 0.5]], { pane: 'onrust', interactive: false, color: gpsKleur(c), weight: 1, fillColor: gpsKleur(c), fillOpacity: 0.35 }).addTo(g.gps);
        setCount((n) => ({ ...n, gps: hier.length }));
        setLijsten((l) => ({ ...l, gps: [...hier].sort((a, b) => ernst(b) - ernst(a) || b.n - a.n).slice(0, 5).map((c) => ({ t: `${gebiedVan(c.lat, c.lon) ?? 'Vak ' + plek(c)}: ${Math.round(ernst(c) * 100)}% slecht, ${c.slecht} van ${c.n} metingen`, d: gpsDetail(c) })) }));
      };
      drawGpsRef.current = () => {
        if (gps || gpsLaden || !m.hasLayer(g.gps)) { tekenGps(); return; }
        gpsLaden = true;
        fetch(`${BASE}/data/gps.json?t=${Date.now()}`, { cache: 'no-store' }).then((r) => r.json() as Promise<GpsData>)
          .then((d) => { gps = d.cellen; for (const e of d.errors) note('gps', e); tekenGps(); })
          .catch(() => note('gps', 'Nog geen gegevens')).finally(() => { gpsLaden = false; });
      };
      const plek = (c: GpsCel) => `${String(Math.abs(c.lat)).replace('.', ',')}°${c.lat >= 0 ? 'N' : 'Z'} ${String(Math.abs(c.lon)).replace('.', ',')}°${c.lon >= 0 ? 'O' : 'W'}`;
      const gpsDetail = (c: GpsCel): Detail => ({
        title: 'Mogelijke GPS-storing', soort: `${gebiedVan(c.lat, c.lon) ?? 'Vak van 1°'} · ${ernst(c) > GPS_HOOG ? 'veel' : 'enkele'} slechte meldingen`, icon: 'gps', color: gpsKleur(c), lat: c.lat, lon: c.lon,
        uitleg: 'Vliegtuigen melden hoe nauwkeurig hun navigatie is. Veel slechte meldingen in één vak wijzen op storing van satellietnavigatie, maar kunnen ook een andere oorzaak hebben. Eigen telling naar het voorbeeld van GPSJAM, gegevens van de afgelopen ' + VENSTER_UREN + ' uur (een vliegtuig kan meer dan één keer meetellen).' + (c.n < WEINIG ? ` Let op: dit gaat om maar ${c.n} metingen, dus de uitkomst is onzeker.` : ''),
        vakjes: [['Metingen', String(c.n)], ['Slechte meldingen', `${c.slecht} (${Math.round(ernst(c) * 100)}%)`, ernst(c) > GPS_HOOG]], link: ['https://gpsjam.org', 'Vergelijk met GPSJAM'],
      });
      const gpsKaart = (lat: number, lon: number): Detail | null => {
        if (!gps || !m.hasLayer(g.gps)) return null;
        const c = gps.find((x) => Math.floor(x.lat) === Math.floor(lat) && Math.floor(x.lon) === Math.floor(lon));
        return !c || ernst(c) <= GPS_DREMPEL ? null : gpsDetail(c);
      };
      // Ringen rond een gekozen aardbeving: hoe ver de trilling naar schatting reikt, en bij een tsunamimelding de geschatte aankomst
      const ringLaag = L.layerGroup().addTo(m);
      let ringDetail: Detail | null = null;
      const tekenRingen = () => {
        ringLaag.clearLayers();
        const d = ringDetail;
        if (!d?.ringen?.length) return;
        const midden = m.latLngToLayerPoint([d.lat, d.lon]);
        const trilling = d.ringen.filter((r) => r.soort === 'trilling');
        let vorige = 0;
        for (const r of d.ringen) {
          const tsu = r.soort === 'tsunami', kleur = tsu ? '#5FD4E4' : d.color, i = tsu ? d.ringen.indexOf(r) - trilling.length : trilling.indexOf(r);
          L.circle([d.lat, d.lon], { radius: r.km * 1000, interactive: false, color: kleur, weight: 1.6, opacity: 1 - i * 0.12, fillColor: kleur, fillOpacity: tsu ? 0.04 : 0.07 }).addTo(ringLaag);
          // Label alleen als er op het scherm ruimte voor is; uitgezoomd vallen ze anders over elkaar
          const onder: [number, number] = [Math.max(-85, d.lat - r.km / 111.2), d.lon], px = m.latLngToLayerPoint(onder).y - midden.y;
          if (px - vorige < 22) continue;
          vorige = px;
          const el = document.createElement('span'); el.textContent = r.label;
          L.marker(onder, { interactive: false, keyboard: false, icon: L.divIcon({ className: `ringlabel${tsu ? ' tsu' : ''}`, html: el, iconSize: [0, 0] }) }).addTo(ringLaag);
        }
        const ep = document.createElement('span'); ep.textContent = 'Epicentrum';
        L.marker([d.lat, d.lon], { interactive: false, keyboard: false, icon: L.divIcon({ className: 'epicentrum', html: ep, iconSize: [0, 0] }) }).addTo(ringLaag);
      };
      m.on('zoomend', tekenRingen);
      ringenRef.current = (d, zoom) => {
        ringDetail = d;
        tekenRingen();
        const trilling = d?.ringen?.filter((r) => r.soort === 'trilling') ?? [];
        if (!d || !zoom || !trilling.length) return;
        const km = trilling[trilling.length - 1].km * 1.15, dLat = km / 111.2, dLon = dLat / Math.max(0.2, Math.cos(d.lat * Math.PI / 180));
        // Ruimte laten voor het detailpaneel: rechts op een breed scherm, onderaan op de telefoon
        const paneel = document.querySelector('.detail')?.getBoundingClientRect();
        m.fitBounds([[d.lat - dLat, d.lon - dLon], [d.lat + dLat, d.lon + dLon]], { maxZoom: 9, paddingBottomRight: paneel ? (m.getSize().x > 700 ? [paneel.width + 20, 0] : [0, paneel.height]) : [0, 0] });
      };
      m.on('zoomstart', () => { cv.style.display = 'none'; }); // tijdens de zoomanimatie kloppen de posities niet
      m.on('moveend resize', drawSats);
      satTimer = setInterval(drawSats, 10_000);
      // Satellieten, zeekabels en windparken laden pas na de eerste vliegtuigen: samen zijn ze groot en ze verdringen anders wat je het eerst wilt zien
      const laadRest = () => {
      fetch(`${BASE}/data/sat.json?t=${Date.now()}`, { cache: 'no-store' }).then((r) => r.json() as Promise<SatData>).then((d) => {
        sats = d.sats; data.current.sats = d.sats; drawSats();
        setCount((n) => ({ ...n, satellieten: d.sats.length }));
        for (const e of d.errors) note('satellieten', e);
      }).catch(() => note('satellieten', 'Nog geen gegevens'));

      // Zeekabels en windparken: één keer per week ververst door GitHub Actions
      fetch(`${BASE}/data/vast.json?t=${Date.now()}`, { cache: 'no-store' }).then((r) => r.json() as Promise<VastData>).then((d) => {
        for (const k of d.kabels) L.polyline(k.lijn, { pane: 'lijnen', color: COLOR.kabels, weight: 1.2, opacity: 0.35, dashArray: k.soort === 'stroom' ? '6 4' : undefined })
          // rustig op de achtergrond (ze overstemden Europa); onder de muis licht de kabel op
          .on('mouseover', (e) => e.target.setStyle({ weight: 2.2, opacity: 0.95 })).on('mouseout', (e) => e.target.setStyle({ weight: 1.2, opacity: 0.35 }))
          .on('click', (e) => { L.DomEvent.stopPropagation(e); setSel(kabel(k, e.latlng.lat, e.latlng.lng)); }).addTo(g.kabels);
        for (const w of d.windparken) {
          const layer = w.vlak
            ? L.polygon(w.vlak, { pane: 'lijnen', color: COLOR.windparken, weight: 1.5, fillColor: COLOR.windparken, fillOpacity: 0.15 })
            : L.circleMarker([w.lat, w.lon], { pane: 'lijnen', radius: 4, color: COLOR.windparken, weight: 1, fillColor: COLOR.windparken, fillOpacity: 0.6 });
          layer.on('click', (e) => { L.DomEvent.stopPropagation(e); setSel(windpark(w)); }).addTo(g.windparken);
        }
        setCount((n) => ({ ...n, kabels: d.kabels.length, windparken: d.windparken.length }));
        for (const e of d.errors) note(e.startsWith('Windparken') ? 'windparken' : 'kabels', e);
      }).catch(() => { note('kabels', 'Nog geen gegevens'); note('windparken', 'Nog geen gegevens'); });
      };

      // Vliegtuigen, schepen en webcams: momentopname van GitHub Actions (elke ~10 min); de pagina haalt zelf elke 3 min op
      let lastStamp = '';
      let liveEtag = '';
      const loadLive = (eerste = false) => {
        if (document.hidden && !eerste) return;
        // De eerste keer het adres zonder toevoeging: dat is al opgevraagd terwijl de pagina nog laadde (preload in de kop), dus de bol vult zich meteen.
        // Daarna: het bestand is groot, vraag eerst of het veranderd is (ETag); bij 'niet gewijzigd' komt er niets binnen
        return (eerste ? fetch(LIVE_URL) : fetch(`${LIVE_URL}?t=${Date.now()}`, { cache: 'no-store', headers: liveEtag ? { 'If-None-Match': liveEtag } : {} })).then((r) => {
          if (r.status === 304) return null;
          liveEtag = r.headers.get('ETag') ?? '';
          return r.json() as Promise<LiveData>;
        }).then((d) => {
          if (dead || !d || d.generatedAt === lastStamp) return;
          lastStamp = d.generatedAt;
          data.current = { ...data.current, planes: d.planes ?? [], ships: d.ships, cams: d.cams };
          drawDense(true);
          tekenCams();
          setCount((n) => ({ ...n, vliegtuigen: d.planes?.length ?? 0, schepen: d.ships.length, webcams: d.cams.length }));
          setPrive({ vliegtuigen: (d.planes ?? []).filter((x) => isPrive(x.call)).length, schepen: d.ships.filter((x) => x.jacht).length, webcams: d.cams.filter((x) => x.verkeer).length, live: d.cams.filter((x) => x.liveIn).length });
          setStamp(d.generatedAt);
          setRoutes(d.routes && typeof d.routes === 'object' ? d.routes : {});
          fetch(`${BASE}/data/geschiedenis.json?t=${Date.now()}`, { cache: 'no-store' }).then((r) => r.json()).then((j) => { if (!dead) setHist(parseGeschiedenis(j)); }).catch(() => {}); // grafieken over tijd zijn een extra
          const step = Math.max(1, Math.ceil((d.planes?.length ?? 0) / 4000)); // genoeg punten voor de wereldbol, niet meer
          setGlobePts([
            ...(d.planes ?? []).filter((_, i) => i % step === 0).map((p): GlobePoint => [p.lat, p.lon, COLOR.vliegtuigen]),
            ...d.ships.filter((_, i) => i % Math.max(1, Math.ceil(d.ships.length / 3000)) === 0).map((x): GlobePoint => [x.lat, x.lon, COLOR.schepen]),
            ...d.cams.map((x): GlobePoint => [x.lat, x.lon, COLOR.webcams]),
          ]);
          setNotes((n) => ({ ...n, vliegtuigen: '', schepen: '', webcams: '' }));
          for (const e of d.errors) note(e.startsWith('Webcams') ? 'webcams' : e.startsWith('Vliegtuigen') ? 'vliegtuigen' : 'schepen', e);
        }).catch(() => { if (!lastStamp) for (const id of ['vliegtuigen', 'schepen', 'webcams'] as const) note(id, 'Nog geen gegevens'); });
      };
      loadLive(true)!.finally(laadRest);
      const ververs = () => { loadLive(); };
      liveTimer = setInterval(ververs, 180_000);
      document.addEventListener('visibilitychange', ververs); // terug op het tabblad: meteen verversen
      stopLive = () => document.removeEventListener('visibilitychange', ververs);
    })();
    return () => {
      dead = true; clearInterval(tick); clearInterval(nightTimer); clearInterval(satTimer); clearInterval(liveTimer); clearInterval(feedTimer); stopLive(); stopFeeds();
      document.removeEventListener('keydown', esc);
      map.current?.remove(); map.current = null;
    };
  }, []);

  const chooseBase = (b: Base) => {
    setBase(b); setBaseRef.current(b);
    try { localStorage.setItem(BASE_KEY, b); } catch { /* privémodus: keuze geldt alleen nu */ }
  };

  const toggle = (id: LayerId) => {
    const m = map.current, g = groups.current[id];
    setOn((o) => ({ ...o, [id]: !o[id] }));
    if (!m || !g) return;
    if (m.hasLayer(g)) m.removeLayer(g); else m.addLayer(g);
    if (id === 'satellieten') drawSatsRef.current();
    if (id === 'onrust') drawOnrustRef.current();
    if (id === 'gps') drawGpsRef.current();
  };

  // Zoekvenster: eigen gegevens, coördinaten, plaatsen (Nominatim) en snelkoppelingen
  const zoek = useCallback((q: string) => {
    const d = data.current;
    return zoekLokaal(q, { ...d, rampen: d.rampen.map((i) => ({ title: headline(i), place: i.place, lat: i.lat, lon: i.lon })), conflicten: CONFLICTEN });
  }, []);
  const kiesTreffer = useCallback((t: Treffer) => {
    const d = data.current;
    if (t.soort === 'satellieten' || t.soort === 'conflicten') { // laag aanzetten, anders zie je de gevonden satelliet of ring niet
      const m = map.current, g = groups.current[t.soort];
      if (m && g && !m.hasLayer(g)) { m.addLayer(g); setOn((o) => ({ ...o, [t.soort]: true })); }
    }
    if (t.soort === 'vliegtuigen') toonOndanksFilter('vliegtuigen', isPrive(d.planes[t.index].call));
    if (t.soort === 'schepen') toonOndanksFilter('schepen', !!d.ships[t.index].jacht);
    if (t.soort === 'webcams') { // gezochte camera valt buiten de aangezette knoppen: dan gaan die uit
      const c = d.cams[t.index], a = alleenRef.current;
      if ((a.webcams || a.live) && !((a.webcams && c.verkeer) || (a.live && c.liveIn))) { toonOndanksFilter('webcams', false); toonOndanksFilter('live', false); }
    }
    const det = t.soort === 'satellieten' ? sat(d.sats[t.index], satPos(d.sats[t.index], Date.now())) : t.soort === 'vliegtuigen' ? plane(d.planes[t.index]) : t.soort === 'schepen' ? ship(d.ships[t.index]) : t.soort === 'rampen' ? ramp(d.rampen[t.index]) : t.soort === 'conflicten' ? conflict(CONFLICTEN[t.index], nieuwsRef.current) : cam(d.cams[t.index]);
    map.current?.setView([t.lat, t.lon], Math.max(map.current.getZoom(), 8));
    setBeeld('kaart');
    setSel(det);
    drawSatsRef.current();
  }, []);
  const kiesDetail = useCallback((d: Detail) => { map.current?.setView([d.lat, d.lon], Math.max(map.current.getZoom(), 5)); setSel(d); }, []);
  const gaNaar = useCallback((lat: number, lon: number) => { setBeeld('kaart'); map.current?.setView([lat, lon], 9); }, []);
  const zoekPlaats = useCallback(async (q: string) => {
    try {
      const res = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=1&accept-language=nl&q=${encodeURIComponent(q)}`);
      const [place] = (await res.json()) as { boundingbox: [string, string, string, string] }[];
      if (!place) return `Niets gevonden voor "${q}"`;
      const [south, north, west, east] = place.boundingbox.map(Number);
      setBeeld('kaart');
      map.current?.fitBounds([[south, west], [north, east]], { maxZoom: 10 });
      return null;
    } catch { return 'Zoeken lukt nu niet, probeer het later opnieuw'; }
  }, []);
  const sluitZoek = useCallback(() => setZoekOpen(false), []);
  const icoon = useCallback((soort: string) => <span style={{ color: COLOR[soort as LayerId] ?? 'var(--ink-2)' }}><Icon name={soort} /></span>, []);
  const acties = useMemo<Actie[]>(() => [
    ...LAYERS.map((l) => ({ id: `laag-${l.id}`, label: `${l.label} ${on[l.id] ? 'verbergen' : 'tonen'}`, icon: icoon(l.id), doe: () => toggle(l.id) })),
    ...BASES.filter((b) => b.id !== base).map((b) => ({ id: `achtergrond-${b.id}`, label: `Achtergrond: ${b.label}`, icon: icoon('lagen'), doe: () => chooseBase(b.id) })),
    { id: 'wereld', label: 'Hele wereld tonen', icon: icoon('wereld'), doe: () => { setBeeld('kaart'); map.current?.setView([30, 10], 3); } },
    { id: 'locatie', label: 'Ga naar mijn locatie', icon: icoon('locatie'), doe: () => navigator.geolocation?.getCurrentPosition((p) => gaNaar(p.coords.latitude, p.coords.longitude)) },
  ], [on, base, icoon, gaNaar]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => ringenRef.current(sel), [sel]);
  const ageMin = stamp ? (now - Date.parse(stamp)) / 60_000 : Infinity;
  const status = stamp ? `Bijgewerkt ${ago(stamp, now)}${ageMin < FRESH_MIN ? '' : ' (niet vers)'}` : '';
  const toonVlucht = useCallback((p: Plane) => { toonOndanksFilter('vliegtuigen', isPrive(p.call)); setBeeld('kaart'); map.current?.setView([p.lat, p.lon], Math.max(map.current.getZoom(), 6)); setSel(plane(p)); }, []);
  const naarKaart = useCallback((lat?: number, lon?: number) => { setBeeld('kaart'); if (lat !== undefined && lon !== undefined) map.current?.setView([lat, lon], 6); }, []);

  return (
    <div className="livepage">
      <header className="top">
        <h1>World Guard</h1>
        <button className="zoekknop" onClick={() => setZoekOpen(true)} aria-haspopup="dialog" aria-label="Zoek vlucht, schip of plaats">
          <Icon name="zoek" /><span>Zoek vlucht, schip, plaats…</span><kbd>{toets}</kbd>
        </button>
        <nav className="beelden" aria-label="Weergave">
          {BEELDEN.map(([id, label]) => <button key={id} className="btn" aria-pressed={beeld === id} onClick={() => setBeeld(id)}>{label}</button>)}
        </nav>
      </header>
      <main className="livewrap">
        <div className="kaartvak" inert={beeld !== 'kaart'}>
          <div ref={box} className="livemap" aria-label="Live wereldkaart met rampen, vliegtuigen, schepen en webcams" />
          <div className="achtergrond" role="group" aria-label="Achtergrond">
            {BASES.map((b) => (
              <button key={b.id} aria-pressed={base === b.id} onClick={() => chooseBase(b.id)}>{b.label}</button>
            ))}
          </div>
          <MiniGlobe lat={center.lat} lon={center.lon} points={globePts} onPick={(la, lo) => map.current?.panTo([la, lo])} />
          <button className="lagenknop" aria-expanded={panel} aria-controls="lagen" onClick={() => setPanel(true)}>
            <Icon name="lagen" /> Lagen
          </button>
          {sel && (
            <aside className="detail" aria-label="Details" style={{ '--c': sel.color } as React.CSSProperties}>
              <button className="sluit" onClick={() => setSel(null)} aria-label="Sluiten">×</button>
              <div className="detailkop">
                <span className="detailicoon"><Icon name={sel.icon} /></span>
                <div>
                  <strong>{sel.title}</strong>
                  <span className="soort">{sel.soort}</span>
                </div>
              </div>
              {sel.sub && <p className="detailsub">{sel.sub}</p>}
              {sel.ringen && !sel.ringen.some((r) => r.soort === 'trilling') && (
                <p className="ringuitleg">Geen ringen: deze beving is te zwak of ligt te diep om aan de oppervlakte duidelijk gevoeld te worden.</p>
              )}
              {sel.ringen && sel.ringen.length > 0 && (
                <p className="ringuitleg">
                  Ringen: tot waar de beving naar schatting gevoeld wordt (schaal van Mercalli), berekend uit magnitude en diepte. Het is geen meting.
                  {sel.ringen.some((r) => r.soort === 'tsunami') && ' Blauwe ringen: geschatte aankomst van een golf op open oceaan. Volg altijd de lokale instanties.'}
                </p>
              )}
              {sel.speler && sel.liveIn && (
                <div className="camkeuze" role="group" aria-label="Welk beeld">
                  <button className="btn" aria-pressed={!camDag} onClick={() => setCamDag(false)}>Live</button>
                  <button className="btn" aria-pressed={camDag} onClick={() => setCamDag(true)}>Vandaag</button>
                </div>
              )}
              {sel.speler && sel.stream && sel.liveIn && !camDag ? (
                <>
                  {/* De livestream is van de eigenaar van de webcam; Windy toont hem op een eigen pagina en die past in dit kader */}
                  <iframe className="camspeler camlive" key={sel.stream} src={sel.stream} title={`Livestream: ${sel.title}`} allow="autoplay; fullscreen" sandbox="allow-scripts allow-same-origin allow-popups" referrerPolicy="strict-origin-when-cross-origin" />
                  <p className="camuitleg">Livestream van de eigenaar van de webcam, via Windy. Blijft het beeld leeg of staat er een melding, kies dan Vandaag.</p>
                </>
              ) : sel.speler ? (
                <>
                  <iframe className="camspeler" key={sel.speler} src={sel.speler} title={`Webcambeelden van vandaag: ${sel.title}`} allow="autoplay; fullscreen" sandbox="allow-scripts allow-same-origin allow-popups" referrerPolicy="strict-origin-when-cross-origin" />
                  <p className="camuitleg">{sel.stream ? 'Beelden van vandaag; druk op afspelen. De livestream van deze webcam opent met de knop hieronder.' : 'Beelden van vandaag; druk op afspelen. Deze webcam maakt foto\'s, geen video.'}</p>
                </>
              ) : sel.video ? (
                // Het filmpje is kort en zonder geluid; lukt het niet, dan blijft de foto staan
                <video className="camspeler" key={sel.video} src={sel.video} poster={sel.img} controls muted loop playsInline autoPlay aria-label={`Camerabeeld: ${sel.title}`} />
              ) : sel.img && <img src={sel.img} alt={`Webcambeeld: ${sel.title}`} width={400} height={225} />}
              {sel.uitleg && <p className="camuitleg">{sel.uitleg}</p>}
              {sel.berichten && sel.berichten.length > 0 && (
                <ul className="berichten">
                  {sel.berichten.map(([kop, url, bron]) => <li key={url}><a href={url} target="_blank" rel="noopener noreferrer">{kop}</a><small>{bron}</small></li>)}
                </ul>
              )}
              {sel.stream && <a className="btn camstream" href={sel.stream} target="_blank" rel="noopener noreferrer">Open de livestream ↗</a>}
              {sel.vakjes.length > 0 && (
                <dl className="vakjes">
                  {sel.vakjes.map(([k, v, alarm]) => <div key={k}><dt>{k}</dt><dd className={alarm ? 'alarm' : ''}>{v}</dd></div>)}
                </dl>
              )}
              {sel.balken?.map(([k, v, max, t]) => (
                <div className="balk" key={k}>
                  <span>{k}</span>
                  <meter min={0} max={max} value={Math.min(v, max)} aria-label={`${k}: ${t}`} />
                  <small>{t}</small>
                </div>
              ))}
              <p className="detailcoord">{coordTekst(sel.lat, sel.lon)}</p>
              <div className="detailknoppen">
                <button className="btn" onClick={() => (sel.ringen?.some((r) => r.soort === 'trilling') ? ringenRef.current(sel, true) : map.current?.setView([sel.lat, sel.lon], Math.max(map.current.getZoom(), 9)))}>Centreer</button>
                {sel.link && <a className="btn" href={sel.link[0]} target="_blank" rel="noopener noreferrer">{sel.link[1]} ↗</a>}
              </div>
            </aside>
          )}
        </div>
        <aside id="lagen" className={`lagen${panel ? ' open' : ''}`} aria-label="Lagen en filters" inert={beeld !== 'kaart'}>
          <div className="lagenkop">
            <Icon name="lagen" /><h2>Lagen</h2>
            <button className="sluit" onClick={() => setPanel(false)} aria-label="Lagen sluiten">×</button>
          </div>
          <ul>
            {LAYERS.map((l) => (
              <li key={l.id} className={`${on[l.id] ? '' : 'uit'}${on[l.id] && (l.id === 'onrust' || l.id === 'gps') && lijsten[l.id]?.length ? ' metlijst' : ''}`}>
                <span className="laagicoon" style={{ color: l.color }}><Icon name={l.id} /></span>
                <span className="laagtekst">
                  <b>{count[l.id] !== undefined ? count[l.id]!.toLocaleString('nl-NL') : '…'}</b>
                  <small>{l.label.toLowerCase()}{on[l.id] ? '' : ' · uit'}</small>
                  {((l.id in PRIVE ? [l.id] : []) as Deel[]).concat(l.id === 'webcams' ? ['live'] : []).filter((d) => prive[d] > 0 || alleen[d]).map((d) => (
                    <button key={d} className="waarvan" aria-pressed={alleen[d]} onClick={() => wisselAlleen(d)} title={alleen[d] ? 'Alles weer tonen' : 'Alleen deze tonen'}>
                      <i style={d === 'live' ? { background: COLOR.webcams, outline: `2px solid ${PRIVE.live}` } : { background: PRIVE[d] }} />{prive[d].toLocaleString('nl-NL')} {DEEL_NAAM[d]}
                    </button>
                  ))}
                  {on[l.id] && notes[l.id] && <em>{notes[l.id]!.replace(/^[A-Za-z]+: /, '')}</em>}
                </span>
                <button className="oog" aria-pressed={on[l.id]} onClick={() => toggle(l.id)} aria-label={l.label} title={on[l.id] ? 'Verbergen' : 'Tonen'}>
                  <Icon name={on[l.id] ? 'oog' : 'oogdicht'} />
                </button>
                {on[l.id] && (l.id === 'onrust' || l.id === 'gps') && lijsten[l.id]?.length ? (
                  <div className="laaglijst">
                    <p className="legenda">{LEGENDA[l.id].map(([kleur, tekst]) => <span key={tekst}><i style={{ background: kleur }} aria-hidden="true" />{tekst}</span>)}</p>
                    {l.id === 'gps' && <p className="legendanoot">Een vak dat ontbreekt, heeft te weinig metingen: dat betekent niet dat er geen storing is (boven conflictgebieden vliegt weinig).</p>}
                    <ul aria-label={`Zwaarst getroffen, ${l.label.toLowerCase()}`}>{lijsten[l.id]!.map(({ t, d }) => <li key={t}><button onClick={() => kiesDetail(d)}>{t}</button></li>)}</ul>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
          <p className="lagenstatus" role="status">
            {stamp && <i className={`vers ${ageMin < FRESH_MIN ? 'ok' : 'oud'}`} aria-hidden="true" />}
            {status}
          </p>
        </aside>
        {beeld === 'overzicht' && (
          <Overzicht
            planes={data.current.planes} rampen={data.current.rampen} nieuws={nieuws} update={update} sats={data.current.sats} hist={hist} routes={routes} nu={now} onVlucht={toonVlucht} status={status} vers={ageMin < FRESH_MIN} onKaart={naarKaart} onNieuws={() => setBeeld('nieuws')}
            tellers={[['Satellieten', count.satellieten, COLOR.satellieten], ['Rampen', count.rampen, COLOR.rampen], ['Webcams', count.webcams, COLOR.webcams], ['Zeekabels', count.kabels, COLOR.kabels], ['Windparken', count.windparken, COLOR.windparken]]}
          />
        )}
        {nieuwsOpen && <div className="nieuwsbeeld" hidden={beeld !== 'nieuws'}><Dashboard ingebed update={update} /></div>}
      </main>
      {zoekOpen && <Zoekvenster onClose={sluitZoek} zoek={zoek} kiesTreffer={kiesTreffer} gaNaar={gaNaar} zoekPlaats={zoekPlaats} acties={acties} icoon={icoon} />}
    </div>
  );
}
