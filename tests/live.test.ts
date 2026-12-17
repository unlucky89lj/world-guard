import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cluster, coordTekst, parseSats, satPos, parseCoord, parseKabels, parseWindparken, zoekLokaal, nightPolygon, parseAis, parseOpenSky, parseWindy, project, subsolar, unproject, weerWoord, telPer, verdeling, landNl, parseGeschiedenis, metingErbij, perDag, topVluchten, parseRoute, bevingRingen, tsunamiRingen, ringenVoor, parseDigitraffic, parseOpenWaters, isPrive, kiesNieuws, belangrijkNieuws } from '../lib/live.ts';
import { parseUsgs } from '../lib/parse.ts';

test('aisstream: geldige positie, onbekende snelheid en rommel', () => {
  const ok = parseAis({ MessageType: 'PositionReport', MetaData: { MMSI: 244123456, ShipName: ' ROTTERDAM   ', latitude: 51.9, longitude: 4.1, time_utc: 'x' },
    Message: { PositionReport: { Latitude: 51.9, Longitude: 4.1, Sog: 102.3, Cog: 90 } } });
  assert.equal(ok?.name, 'ROTTERDAM');
  assert.equal(ok?.sog, 0, '102.3 betekent onbekend');
  assert.equal(parseAis({ MessageType: 'PositionReport', MetaData: { MMSI: 1 }, Message: { PositionReport: { Latitude: 91, Longitude: 0 } } }), null);
  assert.equal(parseAis({ MessageType: 'ShipStaticData' }), null);
});

test('Windy: javascript-links en posities zonder locatie vallen weg', () => {
  const cams = parseWindy({ webcams: [
    { webcamId: 1, title: 'Haven', location: { latitude: 52, longitude: 4, city: 'IJmuiden', country: 'Nederland' }, urls: { detail: 'https://www.windy.com/webcams/1' }, images: { current: { preview: 'https://img/1.jpg' } } },
    { webcamId: 2, title: 'Slecht', location: { latitude: 52, longitude: 4 }, urls: { detail: 'javascript:alert(1)' } },
    { webcamId: 3, title: 'Geen plek', urls: { detail: 'https://www.windy.com/webcams/3' } },
  ] });
  assert.equal(cams.length, 1);
  assert.equal(cams[0].place, 'IJmuiden, Nederland');
});

test('OpenSky: vliegtuigen aan de grond en zonder positie vallen weg', () => {
  const planes = parseOpenSky({ states: [
    ['4840d6', 'KLM1234 ', 'Kingdom of the Netherlands', 0, 0, 4.76, 52.31, 10000, false, 230, 270],
    ['4840d7', 'KLM9 ', 'Kingdom of the Netherlands', 0, 0, 4.76, 52.31, null, true, 0, 0],
    ['4840d8', '', 'X', 0, 0, null, null, 1000, false, 100, 10],
  ] });
  assert.equal(planes.length, 1);
  assert.equal(planes[0].call, 'KLM1234');
  assert.equal(planes[0].kmh, 828);
});

test('zon: midzomer 12:00 UTC staat boven de Kreeftskeerkring bij Greenwich', () => {
  const s = subsolar(new Date(Date.UTC(2026, 5, 21, 12)));
  assert.ok(Math.abs(s.lat - 23.44) < 0.5, `lat ${s.lat}`);
  assert.ok(Math.abs(s.lon) < 1, `lon ${s.lon}`);
  assert.ok(Math.abs(subsolar(new Date(Date.UTC(2026, 5, 21, 0))).lon) > 179, 'middernacht UTC: zon boven de datumgrens');
});

test('nacht: in juni is de zuidpool donker, bij middag UTC is Greenwich licht', () => {
  const poly = nightPolygon(new Date(Date.UTC(2026, 5, 21, 12)));
  assert.equal(poly.at(-1)![0], -90);
  const atGreenwich = poly.find(([, lon]) => lon === 0)!;
  assert.ok(atGreenwich[0] < -60, `grens bij Greenwich op ${atGreenwich[0]}`);
});

test('cluster: punten in hetzelfde vakje worden één bolletje met het aantal', () => {
  const c = cluster([{ lat: 52.1, lon: 4.1 }, { lat: 52.9, lon: 4.9 }, { lat: -10, lon: 100 }], 5);
  assert.equal(c.length, 2);
  assert.equal(c.find((x) => x.n === 2)!.lat, 52.5);
});

test('wereldbol: projecteren en terugrekenen geeft hetzelfde punt; achterkant is onzichtbaar', () => {
  const xy = project(40.7, -74, 52, 5, 100)!;
  const [lat, lon] = unproject(xy[0], xy[1], 52, 5, 100)!;
  assert.ok(Math.abs(lat - 40.7) < 1e-6 && Math.abs(lon + 74) < 1e-6, `${lat}, ${lon}`);
  assert.deepEqual(project(52, 5, 52, 5, 100)!.map((v) => Math.round(v) + 0), [0, 0]);
  assert.equal(project(-52, -175, 52, 5, 100), null, 'tegenoverliggende kant');
  assert.equal(unproject(200, 0, 52, 5, 100), null);
});

test('weer en coördinaten in het Nederlands', () => {
  assert.equal(weerWoord(3), 'Bewolkt');
  assert.equal(weerWoord(95), 'Onweer');
  assert.equal(coordTekst(52.21, 6.19), '52,2°N · 6,2°O');
  assert.equal(coordTekst(-33.9, -70.6), '33,9°Z · 70,6°W');
});

test('coördinaten herkennen in het zoekvak', () => {
  assert.deepEqual(parseCoord('52.1, 4.3'), [52.1, 4.3]);
  assert.deepEqual(parseCoord('52,1 4,3'), [52.1, 4.3]);
  assert.deepEqual(parseCoord('33.9S 70.6W'), [-33.9, -70.6]);
  assert.equal(parseCoord('Amsterdam'), null);
  assert.equal(parseCoord('95, 10'), null);
});

test('lokaal zoeken: vluchtnummer zonder spatie, schip op naamdeel, maximum', () => {
  const planes = Array.from({ length: 20 }, (_, i) => ({ id: 'x', call: `KLM${i}`, country: 'NL', lat: 1, lon: 1, alt: null, kmh: null, hdg: null }));
  const d = { planes, ships: [{ id: 1, name: 'ROTTERDAM EXPRESS', lat: 2, lon: 2, sog: 0, cog: 0, time: '' }], cams: [], rampen: [] };
  assert.equal(zoekLokaal('kl m1', d).length, 8);
  assert.equal(zoekLokaal('express', d)[0].soort, 'schepen');
  assert.deepEqual(zoekLokaal('k', d), [], 'minimaal twee tekens');
  const c = zoekLokaal('oekra', { ...d, conflicten: [{ naam: 'Oorlog in Oekraïne', regio: 'Europa', lat: 49, lon: 32 }] });
  assert.deepEqual(c.map((x) => [x.soort, x.titel]), [['conflicten', 'Oorlog in Oekraïne']]);
});

test('kabels: dunt punten uit, houdt het eindpunt, slaat te korte lijnen over', () => {
  const k = parseKabels({ elements: [
    { tags: { name: 'NorNed', power: 'cable', operator: 'TenneT' }, geometry: [{ lat: 53.4, lon: 6.8 }, { lat: 53.405, lon: 6.805 }, { lat: 58.27, lon: 6.88 }, { lat: 58.271, lon: 6.881 }] },
    { tags: { communication: 'line' }, geometry: [{ lat: 1, lon: 1 }] },
  ] });
  assert.equal(k.length, 1);
  assert.equal(k[0].soort, 'stroom');
  assert.deepEqual(k[0].lijn, [[53.4, 6.8], [58.271, 6.881]]);
});

test('windparken: vlak geeft middelpunt, punt blijft punt, cijfers als getal', () => {
  const w = parseWindparken({ features: [
    { properties: { name: 'Borssele', n_turbines: '94', power_mw: 752, status: 'Production', country: 'Netherlands' },
      geometry: { type: 'Polygon', coordinates: [[[3, 51.6], [3.2, 51.6], [3.2, 51.8], [3, 51.8], [3, 51.6]]] } },
    { properties: { name: 'Klein', n_turbines: null }, geometry: { type: 'Point', coordinates: [4, 52] } },
  ] });
  assert.equal(w[0].turbines, 94);
  assert.ok(Math.abs(w[0].lat - 51.68) < 0.01);
  assert.equal(w[1].vlak, null);
  assert.equal(w[1].turbines, null);
});

test('satellieten: geostationair blijft boven dezelfde plek op ~35.786 km; ISS-achtige baan klopt', () => {
  const t0 = Date.UTC(2026, 11, 13, 12);
  const [geo] = parseSats([{ OBJECT_NAME: 'GEO', NORAD_CAT_ID: 1, EPOCH: '2026-12-13T12:00:00.000000', MEAN_MOTION: 1.00273791, ECCENTRICITY: 0, INCLINATION: 0, RA_OF_ASC_NODE: 0, ARG_OF_PERICENTER: 0, MEAN_ANOMALY: 0 }, { OBJECT_NAME: 'kapot' }]);
  const a = satPos(geo, t0), b = satPos(geo, t0 + 6 * 3600e3);
  assert.ok(Math.abs(a.alt - 35786) < 20, `hoogte ${a.alt}`);
  assert.ok(Math.abs(a.lat) < 0.01 && Math.abs(a.lon - b.lon) < 0.5, `lon ${a.lon} → ${b.lon}`);
  const iss = satPos(['ISS', 25544, t0, 51.64, 100, 0.0005, 50, 10, 15.5], t0 + 3600e3);
  assert.ok(iss.alt > 380 && iss.alt < 440 && Math.abs(iss.lat) <= 51.7 && Math.abs(iss.kmh - 27600) < 300, JSON.stringify(iss));
});

test('zoeken op satellietnaam: begin van de naam gaat voor', () => {
  const t0 = Date.UTC(2026, 11, 13, 12);
  const sats = [['MISSION-1', 1, t0, 50, 0, 0, 0, 0, 15], ['ISS (ZARYA)', 25544, t0, 51.64, 100, 0.0005, 50, 10, 15.5]] as any;
  const r = zoekLokaal('iss', { planes: [], ships: [], cams: [], rampen: [], sats }, 8, t0);
  assert.deepEqual(r.map((x) => x.titel), ['ISS (ZARYA)', 'MISSION-1']);
  assert.equal(r[0].soort, 'satellieten');
  assert.equal(r[0].index, 1);
});

test('verdeling: vakken, randen en lege waarden', () => {
  assert.deepEqual(verdeling([0, 999, 1000, 5000, 12999, 13000, 20000, -5, null, NaN], 0, 13000, 13), [3, 1, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 3]);
});

test('telPer: meest voorkomende eerst, gelijke op naam', () => {
  assert.deepEqual(telPer(['storm', 'aardbeving', 'storm', 'bosbrand']), [['storm', 2], ['aardbeving', 1], ['bosbrand', 1]]);
});

test('landNl: gewone naam, afwijkende naam van OpenSky en onbekende naam', () => {
  assert.equal(landNl('Germany'), 'Duitsland');
  assert.equal(landNl('United States'), 'Verenigde Staten');
  assert.equal(landNl('Kingdom of the Netherlands'), 'Nederland');
  assert.equal(landNl('Russian Federation'), 'Rusland');
  assert.equal(landNl('Atlantis'), 'Atlantis');
});

test('geschiedenis: ongeldige regels vallen weg, ouder dan een week ook, per dag het hoogste aantal', () => {
  const dag = 86_400_000, nu = new Date(2026, 11, 14, 12).getTime();
  assert.deepEqual(parseGeschiedenis([[1, 2, 3, 4], [1, 2, 3], 'x', [1, 2, NaN, 4]]), [[1, 2, 3, 4]]);
  assert.deepEqual(parseGeschiedenis({ kapot: true }), []);
  const hist = metingErbij([[nu - 8 * dag, 1, 1, 0], [nu - 2 * dag, 9000, 30, 2], [nu - 2 * dag + 600_000, 9100, 34, 3], [nu + 5, 1, 1, 1]], [nu, 10_000, 28, 1]);
  assert.deepEqual(hist.map((m) => m[1]), [9000, 9100, 10_000]);
  const d = perDag(hist, nu);
  assert.equal(d.length, 7);
  assert.deepEqual(d.map((x) => x.n), [null, null, null, null, 34, null, 28]);
  assert.equal(d[6].dag, 'ma');
});

test('vluchtkaartjes: alleen lijnvluchten, hoogste eerst; route alleen met twee geldige luchthavens', () => {
  const p = (call: string, alt: number | null, kmh: number | null) => ({ id: call, call, country: '', lat: 0, lon: 0, alt, kmh, hdg: null });
  const planes = [p('KLM1023', 10_000, 900), p('N123AB', 15_000, 400), p('UAE148', 12_000, 950), p('DLH400', null, 800), p('', 13_000, 990), p('RYR5N', 10_973, 4912), p('TST1', 30_000, 800)];
  assert.deepEqual(topVluchten(planes, 'alt').map((x) => x.call), ['UAE148', 'KLM1023']);
  assert.deepEqual(topVluchten(planes, 'kmh', 2).map((x) => x.call), ['UAE148', 'KLM1023']);
  const antwoord = { response: { flightroute: { origin: { iata_code: 'AMS', municipality: 'Amsterdam', name: 'Schiphol' }, destination: { iata_code: 'JFK', name: 'John F Kennedy' } } } };
  assert.deepEqual(parseRoute(antwoord), { van: 'AMS', vanPlaats: 'Amsterdam', naar: 'JFK', naarPlaats: 'John F Kennedy' });
  assert.equal(parseRoute({ response: 'unknown callsign' }), null);
  assert.equal(parseRoute({ response: { flightroute: { origin: { iata_code: '<b>' }, destination: { iata_code: 'JFK' } } } }), null);
});

test('ringen: sterker dichtbij, grotere beving reikt verder, diepe beving minder, onzin geeft niets', () => {
  const m6 = bevingRingen(6, 10), m7 = bevingRingen(7, 10);
  assert.deepEqual(m6.map((r) => r.label.split(' ')[0]), ['VI', 'V', 'IV', 'III']);
  assert.ok(m6.every((r, i) => i === 0 || r.km > m6[i - 1].km), JSON.stringify(m6));
  assert.ok(Math.abs(m6.find((r) => r.label.startsWith('IV'))!.km - 135) < 3);
  assert.ok(m7.find((r) => r.label.startsWith('IV'))!.km > m6.find((r) => r.label.startsWith('IV'))!.km);
  assert.ok(bevingRingen(6, 150).length < m6.length);
  assert.deepEqual(bevingRingen(NaN, 10), []);
  assert.deepEqual(bevingRingen(2.5, 10), []);
  assert.deepEqual(tsunamiRingen().map((r) => r.km), [700, 1400, 2100]);
});

test('ringen uit echte meldingen: van de USGS-gegevens via de parser tot de ringen', () => {
  // Waarden uit de feed van 13 december 2026, plus een tsunamimelding en een melding zonder diepte
  const f = (mag: number, depth: number | undefined, tsunami = 0) => ({
    id: `t${mag}-${depth}`, properties: { mag, place: 'ergens', time: Date.UTC(2026, 11, 13), url: 'https://earthquake.usgs.gov/earthquakes/eventpage/x', tsunami },
    geometry: { coordinates: depth === undefined ? [150, -10] : [150, -10, depth] },
  });
  const items = parseUsgs({ features: [f(5.1, 10), f(5.3, 513.848), f(4.5, 115.297), f(4.6, 6.987), f(7.6, 25, 1), f(6.0, undefined), f(5.0, -1.2)] });
  assert.equal(items.length, 7);
  const r = items.map((i) => ringenVoor(i)!);
  assert.deepEqual(r[0].map((x) => x.label.split(' ')[0]), ['V', 'IV', 'III']);
  assert.deepEqual(r[1], [], 'op 514 km diepte komt er niets sterk boven');
  assert.deepEqual(r[2], []);
  assert.ok(r[3].length >= 1 && r[3].every((x) => x.soort === 'trilling'));
  assert.deepEqual(r[4].filter((x) => x.soort === 'tsunami').map((x) => x.label), ['+1 uur', '+2 uur', '+3 uur']);
  assert.ok(r[4].some((x) => x.label.startsWith('VIII')));
  assert.ok(r[5].length > 0, 'zonder diepte rekent hij met een ondiepe beving');
  assert.ok(r[6].length > 0, 'een negatieve diepte (boven zeeniveau) telt als nul');
  assert.equal(ringenVoor({ kind: 'storm', value: 'Rood' }), undefined);
});

test('schepen van Digitraffic: naam erbij, oude en kapotte posities eruit, onbekende snelheid en koers op nul', () => {
  const nu = 1797236960000;
  const f = (mmsi: unknown, lon: unknown, lat: unknown, props: object) => ({ mmsi, type: 'Feature', geometry: { type: 'Point', coordinates: [lon, lat] }, properties: { mmsi, ...props } });
  const posities = { type: 'FeatureCollection', features: [
    f(230291000, 24.971245, 60.169033, { sog: 10.7, cog: 333, timestampExternal: nu - 17_000 }),
    f(631010115, 28.599317, 59.91195, { sog: 102.3, cog: 360, timestampExternal: nu - 1000 }),
    f(111, 25, 60, { sog: 1, cog: 1, timestampExternal: nu - 2 * 3_600_000 }), // twee uur oud
    f(222, 250, 60, { sog: 1, cog: 1, timestampExternal: nu }),               // onmogelijke lengtegraad
    f('x', 25, 60, { sog: 1, cog: 1, timestampExternal: nu }),
    null,
  ] };
  const namen = [{ mmsi: 230291000, name: '  SILJA   SERENADE  ', shipType: 60 }, { mmsi: 'kapot' }, null];
  const s = parseDigitraffic(posities, namen, nu);
  assert.deepEqual(s.map((x) => x.id), [230291000, 631010115]);
  assert.equal(s[0].lat, 60.169033);
  assert.equal(s[0].sog, 10.7);
  assert.equal(s[0].name, 'SILJA SERENADE');
  assert.deepEqual([s[1].name, s[1].sog, s[1].cog], ['MMSI 631010115', 0, 0]);
  assert.deepEqual(parseDigitraffic({ kapot: true }, 'x', nu), []);
});

test('schepen van Open Waters: voorbeeld uit de documentatie, ontbrekende waarden op nul, kapotte regels eruit', () => {
  const s = parseOpenWaters({ type: 'FeatureCollection', attribution: {}, features: [
    { type: 'Feature', id: 368168720, geometry: { type: 'Point', coordinates: [-70.63165, 41.680075] }, properties: { mmsi: 368168720, name: 'CERULEAN', type: 36, cog: 237.4, sog: 0, heading: 237, seen: '2026-08-20T19:12:31Z' } },
    { type: 'Feature', id: 257090090, geometry: { type: 'Point', coordinates: [10.749376, 59.886933] }, properties: { mmsi: 257090090 } },
    { type: 'Feature', id: 'geen-nummer', geometry: { type: 'Point', coordinates: [10, 59] }, properties: {} },
    { type: 'Feature', id: 1, geometry: { type: 'Point', coordinates: [0, 0] }, properties: {} },
    null,
  ] });
  assert.deepEqual(s.map((x) => [x.id, x.name, x.sog, x.cog]), [[368168720, 'CERULEAN', 0, 237.4], [257090090, 'MMSI 257090090', 0, 0]]);
  assert.equal(s[0].lon, -70.63165);
  assert.deepEqual(parseOpenWaters('kapot'), []);
});

test('privé: vliegtuigen op roepnaam, jachten op scheepstype', () => {
  assert.deepEqual(['KLM1023', 'PHABC', 'N123AB', 'EJA165', 'DLH4', '', 'AB'].map(isPrive), [false, true, true, true, false, false, false]);
  const f = (id: number, type?: number) => ({ type: 'Feature', id, geometry: { type: 'Point', coordinates: [4, 52] }, properties: { mmsi: id, sog: 5, type } });
  assert.deepEqual(parseOpenWaters({ features: [f(1, 37), f(2, 36), f(3, 70), f(4)] }).map((x) => x.jacht ?? false), [true, true, false, false]);
  const nu = 1797236960000;
  const pos = (mmsi: number) => ({ mmsi, geometry: { coordinates: [25, 60] }, properties: { sog: 5, cog: 10, timestampExternal: nu } });
  const d = parseDigitraffic({ features: [pos(10), pos(11)] }, [{ mmsi: 10, name: 'ZEILJACHT', shipType: 36 }, { mmsi: 11, name: 'VRACHT', shipType: 70 }], nu);
  assert.deepEqual(d.map((x) => [x.name, x.jacht ?? false]), [['ZEILJACHT', true], ['VRACHT', false]]);
});

test('nieuwsblok: drie wereld en twee tech, nieuwste eerst; de ander vult aan; belangrijk nieuws bovenaan', () => {
  const b = (section: string, uur: number, title = '', source = 'Bron') => ({ id: `${section[0]}${uur}`, section, title, source, time: `2026-12-14T${String(uur).padStart(2, '0')}:00:00Z` });
  const wereld = [10, 11, 12, 13, 14, 15].map((u) => b('wereld', u)), tech = [1, 2, 3].map((u) => b('tech', u));
  assert.deepEqual(kiesNieuws([...wereld, ...tech]).map((x) => x.id), ['w15', 'w14', 'w13', 't3', 't2']);
  assert.equal(kiesNieuws([...wereld, tech[0]]).filter((x) => x.section === 'wereld').length, 4);
  assert.equal(kiesNieuws([wereld[0], ...tech]).length, 4);
  assert.deepEqual(kiesNieuws([]), []);

  const nu = Date.parse('2026-12-14T15:30:00Z');
  const groot = [
    b('wereld', 13, 'Powerful earthquake strikes northern Japan, tsunami warning issued', 'BBC'),
    b('wereld', 14, 'Tsunami warning issued after powerful earthquake strikes northern Japan', 'Reuters'),
    b('wereld', 15, 'Football club wins national championship final', 'Al Jazeera'),
    b('wereld', 9, 'Powerful earthquake strikes northern Japan again, tsunami warning', 'AFP'), // ouder dan drie uur: telt niet mee
  ];
  const bel = belangrijkNieuws(groot, nu);
  assert.deepEqual([...bel], [['w13', 2], ['w14', 0]]);
  assert.deepEqual(kiesNieuws([...groot, ...tech], bel).map((x) => x.id), ['w13', 'w15', 'w9', 't3', 't2'], 'belangrijk bovenaan, het tweede bericht over hetzelfde verhaal niet nog eens');
});

test('webcams: speler en livestream uit beide vormen van het Windy-antwoord; alleen Windy mag in een iframe', async () => {
  const { parseWindy, vanWindy } = await import('../lib/live.ts');
  const w = (id: number, player?: unknown) => ({ webcamId: id, title: 'Cam', location: { latitude: 1, longitude: 2, city: 'A', country: 'B' }, urls: { detail: 'https://www.windy.com/webcams/1' }, player });
  const cams = parseWindy({ webcams: [
    w(1, { day: 'https://webcams.windy.com/webcams/public/embed/player/1/day', live: '' }),
    w(2, { day: { available: true, embed: 'https://webcams.windy.com/webcams/public/embed/player/2/day' }, live: { available: true, embed: 'https://stream.example.org/2' } }),
    w(3, { day: 'https://evil.example.org/windy.com/', live: { available: false, embed: 'https://webcams.windy.com/x' } }),
    w(4, { day: 'javascript:alert(1)' }), w(5),
  ] });
  assert.deepEqual(cams.map((c) => [c.speler?.slice(-5), c.live]), [['1/day', undefined], ['2/day', 'https://stream.example.org/2'], [undefined, undefined], [undefined, undefined], [undefined, undefined]]);
  assert.deepEqual(['https://webcams.windy.com/a', 'https://windy.com/a', 'https://windy.com.evil.org/a', 'http://webcams.windy.com/a'].map(vanWindy), [true, true, false, false]);
});

test('nieuwsupdate: streng inlezen, onveilige adressen en lege items eruit, zonder geldige tijd niets', async () => {
  const { parseNieuwsupdate } = await import('../lib/live.ts');
  const item = (kop: string, url = 'https://www.reuters.com/a') => ({ kop, tekst: 'Twee zinnen. Nog een.', bron: 'Reuters', url, leeftijd: '2 uur geleden' });
  const u = parseNieuwsupdate({ tijd: '2026-12-14T14:48:00+01:00', rampen: [item('Beving'), { kop: '', tekst: 'x' }, item('Script', 'javascript:alert(1)')],
    wereld: Array.from({ length: 12 }, (_, i) => item(`W${i}`)), tech: 'geen lijst', conclusie: '  Rustig   uur. ', extra: '<script>' })!;
  assert.equal(u.tijd, '2026-12-14T13:48:00.000Z');
  assert.deepEqual(u.rampen.map((i) => [i.kop, i.url]), [['Beving', 'https://www.reuters.com/a'], ['Script', '']]);
  assert.deepEqual([u.wereld.length, u.tech.length, u.conclusie, Object.keys(u).length], [8, 0, 'Rustig uur.', 5]);
  assert.equal(parseNieuwsupdate({ tijd: 'gisteren', conclusie: 'x' }), null);
  assert.equal(parseNieuwsupdate({ tijd: '2026-12-14T14:48:00Z' }), null);
  assert.equal(parseNieuwsupdate(null), null);
});

test('verkeerscamera\'s: geldige plek en nummer, link naar de camerapagina van Rijkswaterstaat, geen speler', async () => {
  const { parseVerkeerscameras } = await import('../lib/live.ts');
  const c = (over: object = {}) => ({ id: 4, latitude: '52.185241', longitude: '5.41449', road: 'A1', near: 'Amersfoort', location_description: 'Langs de A1, net ten westen van knooppunt Hoevelaken.',
    stream_url: 'https://stream.inmoves.nl/62/embed', static_url: 'https://stream.inmoves.nl/62', ...over });
  const uit = parseVerkeerscameras([c(), c({ id: 6, latitude: null }), c({ id: 7, latitude: 'abc' }), c({ id: '8/../x' }), c({ id: 9, road: '', near: '' }), c({ id: 13, near: 'knooppunt Diemen <b>' })]);
  assert.deepEqual(uit.map((x) => x.url), ['https://www.rwsverkeersinfo.nl/cameras/4/a1-amersfoort', 'https://www.rwsverkeersinfo.nl/cameras/13/a1-knooppunt-diemen-b']);
  assert.deepEqual(uit[0], { id: 'rws-4', title: 'A1 Amersfoort', place: 'Langs de A1, net ten westen van knooppunt Hoevelaken.', lat: 52.185241, lon: 5.41449, img: '', url: 'https://www.rwsverkeersinfo.nl/cameras/4/a1-amersfoort', verkeer: true });
  assert.deepEqual(parseVerkeerscameras({ results: [c()] }), []);
});

test('wegcamera\'s Finland en Londen: alleen camera\'s in gebruik, met beeld van het eigen adres van de bron', async () => {
  const { parseFinseCameras, parseLondenseCameras } = await import('../lib/live.ts');
  const fi = (id: string, name: string, presets: object[], over: object = {}) => ({ type: 'Feature', id, geometry: { type: 'Point', coordinates: [23.99616, 60.05374, 0] }, properties: { id, name, collectionStatus: 'GATHERING', presets, ...over } });
  const f = parseFinseCameras({ features: [
    fi('C01503', 'kt51_Inkoo', [{ id: 'C0150301', inCollection: false }, { id: 'C0150302', inCollection: true }]),
    fi('C01504', 'vt4_Oulu_Kempele', [{ id: 'C0150401', inCollection: true }]),
    fi('C01505', 'vt1_Weg', [{ id: 'C0150501', inCollection: true }], { collectionStatus: 'REMOVED_TEMPORARILY' }),
    fi('C01506', 'vt2_Leeg', [{ id: 'C0150601', inCollection: false }]),
    fi('C01507', 'vt3_Raar', [{ id: '../../x', inCollection: true }]),
  ] });
  assert.deepEqual(f.map((c) => [c.id, c.title, c.img]), [['fi-C0150302', 'Inkoo · kt51', 'https://weathercam.digitraffic.fi/C0150302.jpg'], ['fi-C0150401', 'Oulu Kempele · vt4', 'https://weathercam.digitraffic.fi/C0150401.jpg']]);
  assert.deepEqual([f[0].lat, f[0].lon, f[0].verkeer], [60.05374, 23.99616, true]);

  const tfl = (id: string, eig: Record<string, string>, over: object = {}) => ({ id: `JamCams_${id}`, commonName: 'A406 Billet Upass E', lat: 51.60067, lon: -0.01594,
    additionalProperties: Object.entries({ available: 'true', imageUrl: `https://s3-eu-west-1.amazonaws.com/jamcams.tfl.gov.uk/${id}.jpg`, view: 'West', ...eig }).map(([key, value]) => ({ key, value })), ...over });
  const l = parseLondenseCameras([tfl('00002.00865', {}), tfl('00002.00866', { available: 'false' }), tfl('00002.00867', { imageUrl: 'https://evil.example.org/jamcams.tfl.gov.uk/x.jpg' }),
    tfl('00002.00868', { imageUrl: 'https://s3-eu-west-1.amazonaws.com/jamcams.tfl.gov.uk/../geheim.jpg' }), tfl('00002.00869', {}, { lat: 'x' })]);
  assert.deepEqual(l, [{ id: 'tfl-00002.00865', title: 'A406 Billet Upass E', place: 'Londen · kijkt naar West', lat: 51.60067, lon: -0.01594, img: 'https://s3-eu-west-1.amazonaws.com/jamcams.tfl.gov.uk/00002.00865.jpg', url: '', verkeer: true }]);
  assert.deepEqual([parseFinseCameras(null), parseLondenseCameras({})], [[], []]);
});

test('livestream in het kaartje: alleen een speler op https, niet http of een melding van Windy', async () => {
  const { streamInKader } = await import('../lib/live.ts');
  const pagina = (src: string) => `<!doctype html><html><body><iframe allowfullscreen src="${src}" width="100%"></iframe></body></html>`;
  assert.deepEqual([
    pagina('https://ipcamlive.com/player/player.php?alias=x'), pagina('http://g0.ipcamlive.com/player'), pagina('http://89.38.1.1:8008/mjpg'),
    'Sorry. The live stream for this webcam is currently not available.', pagina('javascript:alert(1)'), pagina('https://'), '', pagina("https://webtv.feratel.com/webtv/?cam=1"),
  ].map(streamInKader), [true, false, false, false, false, false, false, true]);
  assert.equal(streamInKader("<iframe src='https://www.youtube.com/embed/abc'></iframe>"), true);
  const { spelerDood, streamAdres } = await import('../lib/live.ts');
  assert.equal(streamAdres(pagina('https://ipcamlive.com/player/player.php?alias&#x3D;abc&amp;autoplay&#x3D;1')), 'https://ipcamlive.com/player/player.php?alias=abc&autoplay=1');
  assert.deepEqual([
    spelerDood('https://www.youtube.com/embed/abc', 200, 'x') && spelerDood('https://live.wizjer.pl/SopotLive/', 200, 'x'), spelerDood('https://streaming.x.com/webcam/a/manifest.m3u8', 200, '#EXTM3U'),
    spelerDood('https://x.nl/cam', 404, 'weg'), spelerDood('https://ipcamlive.com/p', 200, 'This camera cannot be embedded. Switch'),
    spelerDood('https://ipcamlive.com/p', 200, ''), spelerDood('geen adres', 200, 'x'), spelerDood('https://player.x.tv/p', 403, 'x', 'SAMEORIGIN'),
    spelerDood('https://ipcamlive.com/p', 200, 'x', '', '{"details":{"enabled":"1","streamavailable":0,"servicetype":"B"}}'),
  ], [true, true, true, true, true, true, true, true]);
  assert.deepEqual([
    spelerDood('https://ipcamlive.com/p', 200, '<video>', '', '{"details":{"streamavailable":"1","streamcount":"1"}}'), spelerDood('https://webtv.feratel.com/x', 403, ''),
    spelerDood('https://nietyoutube.com/x', 0, ''), spelerDood('https://rtsp.me/embed/x/', 200, 'var t = "Camera deleted"'), spelerDood('https://x.nl/a', 200, 'x', '', ''),
  ], [false, false, false, false, false]);
});

test('conflictVan: het juiste conflict bij een kop, en geen valse treffers', async () => {
  const { conflictVan, CONFLICTEN } = await import('../lib/conflicten.ts');
  const id = (t: string) => conflictVan(t)?.id;
  assert.deepEqual([
    id('Russia and Ukraine set to hold biggest prisoner swap'), id('Zuid-Soedan: gevechten bij Juba'), id('Sudanese army retakes Khartoum suburb'),
    id('Nigeria announces new budget'), id('Niger junta expels envoy'), id('Malicious app found in store'), id('Mali: aanval op konvooi'),
    id('VS zet reders onder druk om door de Straat van Hormuz te varen'), id('Kabinet presenteert plannen voor energienet'), id('Oekraïense drone treft raffinaderij'),
  ], ['oekraine', 'zuid-soedan', 'soedan', undefined, 'sahel', undefined, 'sahel', 'iran', undefined, 'oekraine']);
  assert.equal(new Set(CONFLICTEN.map((c) => c.id)).size, 27);
});

test('gebiedUit: streek en staat, zonder dubbels en zonder land', async () => {
  const { gebiedUit } = await import('../lib/parse.ts');
  assert.equal(gebiedUit({ county: 'Shire of Halls Creek', state: 'West-Australië', country: 'Australië' }), 'Shire of Halls Creek, West-Australië');
  assert.equal(gebiedUit({ state: 'Haute-Kotto', country: 'Centraal-Afrikaanse Republiek' }), 'Haute-Kotto');
  assert.equal(gebiedUit({ county: 'Darfur', state: 'Darfur' }), 'Darfur');
  assert.equal(gebiedUit({ country: 'Tsjaad' }), '');
});

test('rampFeiten: leesbare vakjes en verloop uit de details van GDACS', async () => {
  const { rampFeiten } = await import('../lib/parse.ts');
  const f = rampFeiten([['Soort', 'Bosbrand'], ['Alarmniveau', 'groen'], ['Land', 'Australia'], ['Ernst', 'Green impact for forestfire in 10152 ha'], ['Getroffen bevolking', '0 people affected in the area'], ['Gebied', 'West-Australië']],
    'On 12/12/2026, a forest fire started in Australia, until 14/12/2026.');
  assert.deepEqual(f.vakjes, [['Gebied', 'West-Australië'], ['Land', 'Australia'], ['Alarmniveau', 'groen'], ['Oppervlak', '10.152 hectare'], ['Getroffen mensen', 'geen in het gebied']]);
  assert.equal(f.verloop, 'Begonnen op 12 december, voor het laatst gezien op 14 december.');
  assert.deepEqual(rampFeiten(undefined, 'M5.2 earthquake'), { vakjes: [], verloop: undefined });
});

test('onrust per land: punten voor conflicten en rampen in het land, niets voor open zee', async () => {
  const { onrustPerLand, landVan, onrustKleur } = await import('../lib/onrust.ts');
  const vierkant = (a: number, b: number): [number, number][] => [[a, b], [a, b + 10], [a + 10, b + 10], [a + 10, b]];
  const landen = [[vierkant(0, 0)], [vierkant(0, 20), vierkant(20, 20)]]; // twee landen, het tweede heeft twee delen
  assert.equal(landVan(landen, 5, 5), 0);
  assert.equal(landVan(landen, 25, 25), 1);
  assert.equal(landVan(landen, 5, 15), -1);
  const r = onrustPerLand(landen, [
    { lat: 5, lon: 5, punten: 4, tekst: 'conflict' }, { lat: 6, lon: 6, punten: 3, tekst: 'kritieke ramp' },
    { lat: 25, lon: 25, punten: 1, tekst: 'ramp' }, { lat: 5, lon: 15, punten: 4, tekst: 'op zee' },
  ]);
  assert.deepEqual(r.map((x) => x.score), [7, 1]);
  assert.deepEqual(r[0].redenen, ['conflict', 'kritieke ramp']);
  assert.deepEqual([1, 4, 8].map(onrustKleur), ['#FFD166', '#FF8A3D', '#FF3B2F']);
});

test('GPS-storing: telt vliegtuigen per vak van 1°, één keer per toestel, zonder grondverkeer en zonder nauwkeurigheid', async () => {
  const { gpsCellen } = await import('../lib/gps.ts');
  const vl = (hex: string, nac_p: number | undefined, extra = {}) => ({ hex, lat: 54.2, lon: 20.3, nac_p, ...extra });
  const ac = [
    ...Array.from({ length: 12 }, (_, i) => vl(`a${i}`, i < 2 ? 0 : 9)), // 12 toestellen, 2 slecht
    vl('a0', 0), // dubbel (overlappende opvraging)
    vl('g1', 0, { alt_baro: 'ground' }), vl('z1', undefined), // grondverkeer en zonder nauwkeurigheid tellen niet
    ...Array.from({ length: 3 }, (_, i) => ({ hex: `b${i}`, lat: 10.5, lon: 10.5, nac_p: 0 })), // weinig toestellen: valt pas weg bij een ondergrens
  ];
  assert.deepEqual(gpsCellen(ac), [{ lat: 54.5, lon: 20.5, n: 12, slecht: 2 }, { lat: 10.5, lon: 10.5, n: 3, slecht: 3 }]);
  assert.deepEqual(gpsCellen(ac, 10), [{ lat: 54.5, lon: 20.5, n: 12, slecht: 2 }]);
  assert.deepEqual(gpsCellen(null), []);
  const { gebiedVan, telOp } = await import('../lib/gps.ts');
  const nu = Date.parse('2026-12-17T12:00:00Z'), uur = (t: string, n: number, slecht: number) => ({ t, cellen: [{ lat: 1.5, lon: 2.5, n, slecht }] });
  assert.deepEqual(telOp([uur('2026-12-17T11:00:00Z', 12, 1), uur('2026-12-17T10:00:00Z', 12, 2)], nu), [{ lat: 1.5, lon: 2.5, n: 24, slecht: 3 }]); // uren worden opgeteld
  assert.deepEqual(telOp([uur('2026-12-17T11:00:00Z', 12, 1)], nu), []); // 12 metingen is te weinig
  assert.deepEqual(telOp([uur('2026-12-17T11:00:00Z', 12, 1), uur('2026-12-17T04:00:00Z', 30, 30)], nu), []); // een uur ouder dan 6 uur telt niet mee
  assert.equal(gebiedVan(54.5, 18.5), 'Baltische Zee');
  assert.equal(gebiedVan(40.5, 32.5), 'Zwarte Zee');
  assert.equal(gebiedVan(-30, 20), null);
});
