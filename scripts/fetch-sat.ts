// Haalt de baangegevens van actieve satellieten op bij CelesTrak en schrijft public/data/sat.json.
// Draait één keer per dag (CelesTrak vraagt om niet vaker dan eens per 2 uur op te halen); zie deploy.yml.
import { appendFile, mkdir, writeFile } from 'node:fs/promises';
import { parseSats, type SatData } from '../lib/live.ts';

const body: SatData = { sats: [], errors: [], generatedAt: new Date().toISOString() };
try {
  const r = await fetch('https://celestrak.org/NORAD/elements/gp.php?GROUP=active&FORMAT=json', { signal: AbortSignal.timeout(60_000) });
  if (!r.ok) throw new Error(`Satellieten: CelesTrak gaf foutcode ${r.status}`);
  body.sats = parseSats(await r.json());
  if (!body.sats.length) throw new Error('Satellieten: CelesTrak gaf geen bruikbare gegevens');
} catch (e) {
  body.errors.push((e as Error).message?.startsWith('Satellieten') ? (e as Error).message : 'Satellieten: CelesTrak niet bereikbaar');
}
await mkdir('public/data', { recursive: true });
await writeFile('public/data/sat.json', JSON.stringify(body));
console.log(`${body.sats.length} satellieten`);
for (const e of body.errors) console.warn('  ' + e);
if (process.env.GITHUB_OUTPUT) await appendFile(process.env.GITHUB_OUTPUT, `ok=${body.errors.length ? 'false' : 'true'}\n`);
