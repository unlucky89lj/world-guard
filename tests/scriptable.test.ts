// Test van het iPhone-script in een nagebootste Scriptable-omgeving (Request, FileManager, Notification, widget).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const BRON = readFileSync(new URL('../scriptable/World Guard.js', import.meta.url), 'utf8');

function omgeving(gegevens: unknown, opslag: Map<string, string>, opties: { fout?: boolean; uur?: number } = {}) {
  const meldingen: Record<string, unknown>[] = [];
  const widgetTeksten: string[] = [];
  const stack = (): any => ({
    addText(t: string) { widgetTeksten.push(t); return {}; }, addStack: () => stack(), addSpacer() {},
    layoutVertically() {}, centerAlignContent() {}, setPadding() {},
  });
  class EchteDatum extends Date {
    getHours() { return opties.uur ?? 12; }
  }
  const ctx: Record<string, unknown> = {
    console: { log() {} },
    Request: class { timeoutInterval = 0; url: string; constructor(url: string) { this.url = url; } async loadJSON() { if (opties.fout) throw new Error('offline'); return structuredClone(gegevens); } },
    FileManager: { local: () => ({
      documentsDirectory: () => '/docs', joinPath: (a: string, b: string) => `${a}/${b}`,
      fileExists: (p: string) => opslag.has(p), readString: (p: string) => opslag.get(p), writeString: (p: string, s: string) => opslag.set(p, s),
    }) },
    Notification: class { actions: unknown[] = []; addAction(t: string, u: string) { this.actions.push([t, u]); } async schedule() { meldingen.push({ ...this }); } },
    ListWidget: class { constructor() { return Object.assign(stack(), { presentMedium: async () => {} }); } },
    Color: class { hex: string; constructor(hex: string) { this.hex = hex; } },
    Font: { boldSystemFont: () => ({}), systemFont: () => ({}), mediumSystemFont: () => ({}) },
    config: { runsInWidget: true, runsInApp: false, widgetFamily: 'medium' },
    Script: { setWidget() {}, complete() {} },
    Date: EchteDatum,
  };
  return { ctx, meldingen, widgetTeksten };
}

async function draai(gegevens: unknown, opslag: Map<string, string>, opties = {}) {
  const o = omgeving(gegevens, opslag, opties);
  await vm.runInNewContext(`(async () => { ${BRON} })()`, o.ctx);
  return o;
}

const nu = Date.now();
const item = (id: string, extra: Record<string, unknown>) => ({ id, lang: 'en', summary: '', url: `https://x/${id}`, time: new Date(nu - 10 * 60_000).toISOString(), title: id, ...extra });
const basis = {
  generatedAt: new Date(nu - 5 * 60_000).toISOString(), sources: [],
  items: [
    item('q1', { section: 'rampen', kind: 'aardbeving', sev: 'o', value: 'M4.6', place: 'Fiji' }),
    item('f1', { section: 'rampen', kind: 'overstroming', sev: 'w', place: 'Florida' }),
  ],
};

test('eerste keer: geen meldingen, wel widget', async () => {
  const opslag = new Map<string, string>();
  const r = await draai(basis, opslag);
  assert.equal(r.meldingen.length, 0);
  assert.ok(r.widgetTeksten.includes('World Guard'));
  assert.ok(opslag.size === 1, 'gezien-lijst bewaard');
});

test('nieuwe kritieke melding en belangrijk nieuws geven een melding; oude niet opnieuw', async () => {
  const opslag = new Map<string, string>();
  await draai(basis, opslag);
  const nieuw = structuredClone(basis);
  nieuw.items.push(
    item('k1', { section: 'rampen', kind: 'aardbeving', sev: 'k', value: 'M7.1', place: 'Japan', titleNl: 'Zware aardbeving bij Japan' }),
    item('o2', { section: 'rampen', kind: 'bosbrand', sev: 'o' }),
    item('n1', { section: 'wereld', kind: 'nieuws', sev: 'o', source: 'BBC', title: 'Powerful earthquake strikes northern Japan, tsunami warning issued' }),
    item('n2', { section: 'wereld', kind: 'nieuws', sev: 'o', source: 'Reuters', title: 'Tsunami warning issued after powerful earthquake strikes northern Japan' }),
    item('n3', { section: 'wereld', kind: 'nieuws', sev: 'o', source: 'Al Jazeera', title: 'Football club wins national championship final' }),
  );
  const r = await draai(nieuw, opslag);
  const titels = r.meldingen.map((m) => m.title);
  assert.deepEqual(titels, ['Kritiek: Aardbeving M7.1', 'Belangrijk nieuws (2 bronnen)']);
  assert.equal(r.meldingen[0].body, 'Zware aardbeving bij Japan (Japan)');
  assert.equal(r.meldingen[0].sound, 'default');
  const nogEens = await draai(nieuw, opslag);
  assert.equal(nogEens.meldingen.length, 0, 'niets dubbel');
});

test('nachtstand: melding zonder geluid; maximum per keer met samenvatting', async () => {
  const opslag = new Map<string, string>();
  await draai(basis, opslag);
  const veel = structuredClone(basis);
  for (let n = 0; n < 5; n++) veel.items.push(item(`k${n}`, { section: 'rampen', kind: 'storm', sev: 'k' }));
  const r = await draai(veel, opslag, { uur: 2 });
  assert.equal(r.meldingen.length, 4);
  assert.ok(r.meldingen.every((m) => m.sound === null));
  assert.match(String(r.meldingen[3].body), /Nog 2 nieuwe meldingen/);
});

test('geen verbinding: widget met uitleg, geen crash', async () => {
  const r = await draai(basis, new Map(), { fout: true });
  assert.ok(r.widgetTeksten.some((t) => t.startsWith('Geen verbinding')));
  assert.equal(r.meldingen.length, 0);
});
