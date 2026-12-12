// World Guard voor iPhone (app: Scriptable)
// Toont een widget op je beginscherm en stuurt meldingen bij nieuwe rampen en belangrijk nieuws.
// Gebruikt dezelfde gegevens als de website; er is geen account of sleutel nodig.

// ===== Instellingen: pas gerust aan =====
const INSTELLINGEN = {
  gegevens: 'https://unlucky89lj.github.io/world-guard/data/feeds.json',
  website: 'https://unlucky89lj.github.io/world-guard/',
  meldKritiek: true,            // rode meldingen (bijvoorbeeld zware aardbeving, aanslag)
  meldWaarschuwing: true,       // oranje meldingen (bijvoorbeeld storm, overstroming)
  meldBelangrijkNieuws: true,   // nieuws dat binnen 3 uur door minstens 2 verschillende bronnen wordt gebracht
  maxMeldingenPerKeer: 3,       // voorkomt een stortvloed aan meldingen
  stilVanUur: 23,               // tussen deze uren komen meldingen zonder geluid
  stilTotUur: 7,
};
// =========================================

const KLEUR = { achtergrond: '#08090B', tekst: '#F2EEE8', grijs: '#A3A7AE', k: '#FF3B2F', w: '#FF6A1A', o: '#C9CCD1' };
const SOORT = { aardbeving: 'Aardbeving', overstroming: 'Overstroming', storm: 'Storm', bosbrand: 'Bosbrand', vulkaan: 'Vulkaan', droogte: 'Droogte', incident: 'Incident' };
const ERNST = { k: 'Kritiek', w: 'Waarschuwing', o: 'Overig' };
const GEZIEN_BESTAND = 'world-guard-gezien.json';
const UUR = 3600 * 1000;

const kop = (i) => i.titleNl || i.title;

// --- Opslag van wat al gemeld is (zodat je niets dubbel krijgt) ---
const fm = FileManager.local();
const gezienPad = fm.joinPath(fm.documentsDirectory(), GEZIEN_BESTAND);
function leesGezien() {
  try { return fm.fileExists(gezienPad) ? JSON.parse(fm.readString(gezienPad)) : null; } catch (e) { return null; }
}
function bewaarGezien(lijst) {
  fm.writeString(gezienPad, JSON.stringify(lijst.slice(-3000))); // alleen de laatste 3000 bewaren
}

// --- Gegevens ophalen ---
async function haalGegevens() {
  const verzoek = new Request(INSTELLINGEN.gegevens + '?t=' + Date.now());
  verzoek.timeoutInterval = 20;
  return await verzoek.loadJSON();
}

// --- Belangrijk nieuws: hetzelfde verhaal bij minstens 2 verschillende bronnen ---
const STOPWOORDEN = new Set(('about after again against their there these those which while where would could should ' +
  'people says said over under into from with this that have been were will more than year years after ' +
  'nieuwe wordt worden hebben heeft naar over onder door voor tegen omdat zijn haar deze die dat niet').split(' '));
function woorden(tekst) {
  return new Set(tekst.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .split(/[^a-z0-9]+/).filter((w) => w.length >= 5 && !STOPWOORDEN.has(w)));
}
function belangrijkNieuws(items, nu) {
  const recent = items.filter((i) => (i.section === 'wereld' || i.section === 'tech') && nu - Date.parse(i.time) < 3 * UUR)
    .map((i) => ({ item: i, w: woorden(i.title) }));
  const verhalen = [];
  const gebruikt = new Set();
  for (const a of recent) {
    if (gebruikt.has(a.item.id)) continue;
    const bronnen = new Set([a.item.source.replace(/ .*/, '')]);
    for (const b of recent) {
      if (b === a || gebruikt.has(b.item.id)) continue;
      const bron = b.item.source.replace(/ .*/, '');
      if (bronnen.has(bron)) continue;
      let gedeeld = 0;
      for (const w of a.w) if (b.w.has(w)) gedeeld++;
      if (gedeeld >= 3) { bronnen.add(bron); gebruikt.add(b.item.id); }
    }
    if (bronnen.size >= 2) { gebruikt.add(a.item.id); verhalen.push({ item: a.item, bronnen: [...bronnen] }); }
  }
  return verhalen;
}

// --- Meldingen ---
async function stuurMeldingen(gegevens) {
  const nu = Date.now();
  const vorige = leesGezien();
  const gezien = new Set(vorige || []);
  const nieuw = [];

  for (const i of gegevens.items) {
    if (i.section !== 'rampen' || gezien.has(i.id)) continue;
    const meld = (i.sev === 'k' && INSTELLINGEN.meldKritiek) || (i.sev === 'w' && INSTELLINGEN.meldWaarschuwing);
    if (meld && nu - Date.parse(i.time) < 12 * UUR) {
      nieuw.push({
        id: i.id,
        titel: `${ERNST[i.sev]}: ${SOORT[i.kind] || 'Melding'}${i.value ? ' ' + i.value : ''}`,
        tekst: kop(i) + (i.place ? ` (${i.place})` : ''),
        url: i.url,
        gewicht: i.sev === 'k' ? 0 : 1,
      });
    }
    gezien.add(i.id);
  }
  if (INSTELLINGEN.meldBelangrijkNieuws) {
    for (const v of belangrijkNieuws(gegevens.items, nu)) {
      const id = 'nieuws:' + v.item.id;
      if (!gezien.has(id)) nieuw.push({ id, titel: `Belangrijk nieuws (${v.bronnen.length} bronnen)`, tekst: kop(v.item), url: v.item.url, gewicht: 2 });
      gezien.add(id);
    }
  }
  bewaarGezien([...gezien]);

  // Eerste keer: alles als gezien markeren, anders krijg je meteen tientallen meldingen
  if (vorige === null) return 0;

  const uur = new Date().getHours();
  const stil = INSTELLINGEN.stilVanUur > INSTELLINGEN.stilTotUur
    ? uur >= INSTELLINGEN.stilVanUur || uur < INSTELLINGEN.stilTotUur
    : uur >= INSTELLINGEN.stilVanUur && uur < INSTELLINGEN.stilTotUur;

  nieuw.sort((a, b) => a.gewicht - b.gewicht);
  for (const m of nieuw.slice(0, INSTELLINGEN.maxMeldingenPerKeer)) {
    const n = new Notification();
    n.identifier = 'worldguard-' + m.id;
    n.threadIdentifier = 'world-guard';
    n.title = m.titel;
    n.body = m.tekst;
    n.sound = stil ? null : 'default';
    n.openURL = INSTELLINGEN.website;
    n.addAction('Open bericht', m.url);
    await n.schedule();
  }
  if (nieuw.length > INSTELLINGEN.maxMeldingenPerKeer) {
    const n = new Notification();
    n.identifier = 'worldguard-meer-' + Date.now();
    n.threadIdentifier = 'world-guard';
    n.title = 'World Guard';
    n.body = `Nog ${nieuw.length - INSTELLINGEN.maxMeldingenPerKeer} nieuwe meldingen. Open de app voor het overzicht.`;
    n.sound = null;
    n.openURL = INSTELLINGEN.website;
    await n.schedule();
  }
  return nieuw.length;
}

// --- Widget ---
function tijdGeleden(iso) {
  const min = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000));
  if (min < 1) return 'zojuist';
  if (min < 60) return `${min} min geleden`;
  const uur = Math.round(min / 60);
  return uur < 24 ? `${uur} uur geleden` : `${Math.round(uur / 24)} dag(en) geleden`;
}

function maakWidget(gegevens, fout) {
  const grootte = config.widgetFamily || 'medium';
  const w = new ListWidget();
  w.backgroundColor = new Color(KLEUR.achtergrond);
  w.url = INSTELLINGEN.website;
  w.setPadding(12, 14, 12, 14);
  w.refreshAfterDate = new Date(Date.now() + 15 * 60 * 1000); // iOS bepaalt zelf het precieze moment

  const titel = w.addText('World Guard');
  titel.font = Font.boldSystemFont(grootte === 'small' ? 14 : 15);
  titel.textColor = new Color(KLEUR.tekst);

  if (fout || !gegevens) {
    w.addSpacer(6);
    const t = w.addText('Geen verbinding. De widget probeert het straks opnieuw.');
    t.font = Font.systemFont(12);
    t.textColor = new Color(KLEUR.grijs);
    return w;
  }

  const rampen = gegevens.items.filter((i) => i.section === 'rampen');
  const kritiek = rampen.filter((i) => i.sev === 'k');
  const waarschuwing = rampen.filter((i) => i.sev === 'w');

  w.addSpacer(4);
  const tellers = w.addStack();
  tellers.centerAlignContent?.(); // "?." = overslaan als deze opdracht in jouw Scriptable-versie niet bestaat
  const getal = (aantal, label, kleur) => {
    const s = tellers.addStack();
    s.layoutVertically?.();
    const g = s.addText(String(aantal));
    g.font = Font.boldSystemFont(grootte === 'small' ? 24 : 26);
    g.textColor = new Color(aantal ? kleur : KLEUR.grijs);
    const l = s.addText(label);
    l.font = Font.systemFont(10);
    l.textColor = new Color(KLEUR.grijs);
    tellers.addSpacer(14);
  };
  getal(kritiek.length, 'kritiek', KLEUR.k);
  getal(waarschuwing.length, 'waarschuwing', KLEUR.w);

  const aantalRegels = { small: 1, medium: 2, large: 7 }[grootte] ?? 2;
  const lijst = [...kritiek, ...waarschuwing, ...rampen.filter((i) => i.sev === 'o')].slice(0, aantalRegels);
  for (const i of lijst) {
    w.addSpacer(5);
    const regel = w.addText(`${i.value ? i.value + '  ' : ''}${kop(i)}`);
    regel.font = Font.mediumSystemFont(grootte === 'small' ? 11 : 12);
    regel.textColor = new Color(KLEUR[i.sev]);
    regel.lineLimit = grootte === 'large' ? 2 : 1;
  }

  w.addSpacer();
  const voet = w.addText(`Bijgewerkt ${tijdGeleden(gegevens.generatedAt)}`);
  voet.font = Font.systemFont(9);
  voet.textColor = new Color(KLEUR.grijs);
  return w;
}

// --- Uitvoeren ---
let gegevens = null;
let fout = null;
try {
  gegevens = await haalGegevens();
  await stuurMeldingen(gegevens);
} catch (e) {
  fout = e;
  console.log('Fout bij ophalen of melden: ' + e);
}

const widget = maakWidget(gegevens, fout);
if (config.runsInWidget) {
  Script.setWidget(widget);
} else if (config.runsInApp) {
  await widget.presentMedium(); // voorbeeld van de widget als je het script zelf start
}
Script.complete();
