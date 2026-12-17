// Meting (niet voor productie): hoeveel webcams heeft Windy per land? Drukt alleen aantallen af, nooit de sleutel.
const key = (process.env.WINDY_KEY ?? '').trim();
if (!key) throw new Error('geen WINDY_KEY');
const namen = new Intl.DisplayNames(['en'], { type: 'region' });
const codes: string[] = [];
for (const a of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') for (const b of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') { const c = a + b; try { if (namen.of(c) && namen.of(c) !== c) codes.push(c); } catch { /* geen regio */ } }
console.log(`${codes.length} landcodes`);
const uit: [string, number][] = [];
let fout = 0, eerste = true;
for (const c of codes) {
  const r = await fetch(`https://api.windy.com/webcams/api/v3/webcams?limit=1&offset=0&countries=${c}`, { headers: { 'x-windy-api-key': key }, signal: AbortSignal.timeout(15_000) }).catch(() => null);
  if (eerste && r) { eerste = false; console.log('limietkoppen:', [...r.headers].filter(([k]) => /rate|limit|quota/i.test(k)).map(([k, v]) => `${k}=${v}`).join(' ') || 'geen'); }
  if (!r || !r.ok) { fout++; if (r && fout < 4) console.log(`${c}: foutcode ${r.status}`); await new Promise((s) => setTimeout(s, 300)); continue; }
  const j: any = await r.json();
  if (j.total) uit.push([c, j.total]);
  await new Promise((s) => setTimeout(s, 250));
}
uit.sort((a, b) => b[1] - a[1]);
console.log(`totaal ${uit.reduce((s, x) => s + x[1], 0)} webcams in ${uit.length} landen, ${fout} fouten`);
console.log('meer dan 1000:', uit.filter((x) => x[1] > 1000).map(([c, n]) => `${c}=${n}`).join(' '));
console.log('300-1000:', uit.filter((x) => x[1] <= 1000 && x[1] >= 300).map(([c, n]) => `${c}=${n}`).join(' '));
console.log('minder dan 300:', uit.filter((x) => x[1] < 300).length, 'landen, samen', uit.filter((x) => x[1] < 300).reduce((s, x) => s + x[1], 0));
