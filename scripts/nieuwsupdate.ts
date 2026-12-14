// Zet de nieuwsupdate van de geplande taak (opgehaald van de tak 'nieuwsupdate') gecontroleerd in public/data.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { parseNieuwsupdate } from '../lib/live.ts';

const BRON = process.argv[2] ?? '/tmp/nieuwsupdate.json';
let update = null;
try { if (existsSync(BRON)) update = parseNieuwsupdate(JSON.parse(readFileSync(BRON, 'utf8'))); }
catch (e) { console.warn('Nieuwsupdate onleesbaar:', (e as Error).message); }
writeFileSync('public/data/nieuwsupdate.json', JSON.stringify(update));
console.log(update ? `Nieuwsupdate van ${update.tijd}: ${update.rampen.length} rampen, ${update.wereld.length} wereld, ${update.tech.length} tech` : 'Geen geldige nieuwsupdate; de site toont er dan geen');
