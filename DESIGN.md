# DESIGN.md — Situation Room

Een nieuws- en incidentendashboard voor één lezer die snel wil zien: *wat gebeurt er nu, hoe erg is het, en waar?*
Gebruik: 's ochtends en 's avonds op telefoon, overdag naast het werk op desktop. Vaak in een donkere kamer → donkere basis.

## Onderwerp en toon
Een crisiscentrum bij nacht: radarschermen, zeekaarten, telexstroken. Zakelijk en kalm. Kleur betekent altijd iets (ernst of rubriek), nooit decoratie.

## Kleur
| Naam | Hex | Rol |
|---|---|---|
| Nacht | `#0D1520` | Achtergrond: diep marine-inkt (geen neutraal zwart) |
| Dek | `#142030` | Vlakken: kolommen, paneel |
| Lijn | `#253447` | Scheidingslijnen, kaartpunten (land) |
| Papier | `#ECE6D9` | Hoofdtekst |
| Mist | `#9AA8BA` | Secundaire tekst (≥ 4.5:1 op Nacht en Dek) |
| Alarm | `#FF5A47` | Kritiek: GDACS rood, M ≥ 6, doden gemeld |
| Amber | `#FFA62B` | Waarschuwing: GDACS oranje, M 5–5.9 |
| Signaal | `#3DD6E6` | Tech & AI |
| Staal | `#86B4FF` | Wereldnieuws |

Signaalkleuren verschijnen als tekstkleur van de ernst-aanduiding, als gekleurde punt op de kaart en als volledige rand van een geselecteerd item; nooit als verloop, gloed of zijbalk.

## Typografie (twee families, geen Inter)
- **Newsreader** (serif, opsz-as): koppen en itemtitels. Krantenstem; display 600, titels 500.
- **IBM Plex Sans Condensed**: bediening, samenvattingen, meetwaarden. Smal → veel regels per scherm.
  Getallen (magnitude, tijden) met `font-variant-numeric: tabular-nums` in Plex — geen monospace-kostuum.
- Schaal (1.25): 12 · 14 · 16 · 20 · 25 · 31 · 39 px. Body 16/1.5, regellengte ≤ 70ch in het paneel.
- Geen hoofdletter-labels, geen eyebrow-labels, geen middenpunt-ketens; meta als gewone zin ("BBC · 12 min" → "BBC, 12 min geleden").

## Het ene opvallende element: de kaart
Bovenaan een brede wereldkaart van puntjes (land als rasterpunten in Lijn-kleur). Actieve rampen staan erop als ringen in hun ernstkleur, grootte naar magnitude/alarmniveau. Klik op een ring = detailpaneel. Op mobiel een lage strook die horizontaal te verschuiven is. Alles daaromheen blijft rustig.

## Indeling
```
DESKTOP ≥ 1100px
┌──────────────────────────────────────────────────────────────┐
│ Situation Room      Amsterdam 11:42  UTC 10:42   ● live  ⟳   │  topbalk
│ ▸ ticker: alleen rode/oranje meldingen, langzaam              │
├──────────────────────────────────────────────────────────────┤
│                 wereldkaart (puntjes + ringen)                │
├──────────────────────────────────────────────────────────────┤
│ [zoek………………]  [Alles][Aardbeving][Overstroming][Brand]…     │
├────────────────────────┬───────────────────┬─────────────────┤
│ Rampen & incidenten    │ Wereld            │ Tech & AI       │
│ (breedste kolom)       │                   │                 │
│ M6.1  Vanuatu          │ kop (serif)       │ kop (serif)     │
│ 10 km diep, 23 min     │ BBC, 12 min       │ TechCrunch, 1 u │
└────────────────────────┴───────────────────┴─────────────────┘
                          detailpaneel schuift van rechts in →

MOBIEL < 700px
┌──────────────────────┐
│ Situation Room   ⟳   │
│ ticker               │
│ kaartstrook          │
│ [Rampen][Wereld][Tech]│  tabs (sticky)
│ zoek + filterchips   │
│ lijst                │
└──────────────────────┘  detail = onderblad (bottom sheet)
```
Uitlijning: links. Items zijn rijen met een dunne lijn ertussen, geen kaartjes, geen schaduwen. Ronding alleen op knoppen/chips (6px) en paneel (0).

## Beweging
- Eén moment: bij laden tekenen de ringen op de kaart zich in 600 ms, de recentste ring blijft traag pulseren (alleen M ≥ 6 / rood).
- Reactie op actie: paneel/onderblad 220 ms ease-out, nieuwe items vagen in 180 ms.
- `prefers-reduced-motion`: alles uit, behalve kleurverandering. Zonder JS-animatie werkt alles direct.

## Toestanden
Laden (skelet-regels in Lijn-kleur), fout per bron ("NOS niet bereikbaar, andere bronnen werken"), leeg ("Geen meldingen voor dit filter"), focus (2px Signaal-ring, 2px offset), selectie (thema-kleur), scrollbalken in Lijn.

## Wat we bewust niet doen
Paarse/blauwe verlopen, glas, schaduwkaartjes, emoji als iconen, stockfoto's, nummering 01/02/03, "→" achter links, hoofdletter-eyebrows.
