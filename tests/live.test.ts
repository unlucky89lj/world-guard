import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseAis, parseOpenSky, parseWindy } from '../lib/live.ts';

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
