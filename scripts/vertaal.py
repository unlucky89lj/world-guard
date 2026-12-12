"""Vertaalt Engelse koppen in public/data/feeds.json naar het Nederlands met Argos Translate (lokaal, gratis).

Eerder vertaalde koppen worden overgenomen uit de vorige online versie, zodat elke kop maar één keer wordt vertaald.
Mislukt er iets, dan blijft de Engelse kop staan en gaat de publicatie gewoon door.
"""
import json
import os
import sys
import time
import urllib.request

PAD = 'public/data/feeds.json'
MAX_NIEUW = 400  # bovengrens per run, zodat een run nooit lang duurt

with open(PAD, encoding='utf-8') as f:
    data = json.load(f)

# 1. Vertalingen uit de vorige online versie hergebruiken
cache = {}
vorige_url = os.environ.get('SITE_URL', '').rstrip('/') + '/data/feeds.json'
try:
    with urllib.request.urlopen(vorige_url + '?t=' + str(int(time.time())), timeout=15) as r:
        for i in json.load(r).get('items', []):
            if i.get('titleNl') and i.get('lang') == 'en':
                cache[i['title']] = i['titleNl']
except Exception as e:  # eerste run of site onbereikbaar: gewoon alles vertalen
    print(f'Vorige versie niet gelezen ({type(e).__name__}); alle Engelse koppen worden vertaald.')

te_doen = []
for i in data['items']:
    if i.get('lang') != 'en' or i.get('titleNl'):
        continue
    if i['title'] in cache:
        i['titleNl'] = cache[i['title']]
    else:
        te_doen.append(i)
print(f'{len(cache)} vertalingen hergebruikt, {len(te_doen)} nieuwe koppen te vertalen.')

# 2. Nieuwe koppen vertalen
if te_doen:
    try:
        import argostranslate.package
        import argostranslate.translate

        geinstalleerd = argostranslate.package.get_installed_packages()
        if not any(p.from_code == 'en' and p.to_code == 'nl' for p in geinstalleerd):
            argostranslate.package.update_package_index()
            pakket = next((p for p in argostranslate.package.get_available_packages()
                           if p.from_code == 'en' and p.to_code == 'nl'), None)
            if pakket is None:
                raise RuntimeError('geen vertaalmodel Engels → Nederlands beschikbaar in de Argos-index')
            argostranslate.package.install_from_path(pakket.download())
        start = time.time()
        for i in te_doen[:MAX_NIEUW]:
            vertaald = argostranslate.translate.translate(i['title'], 'en', 'nl').strip()
            if vertaald and vertaald != i['title']:
                i['titleNl'] = vertaald[:240]
        print(f'{min(len(te_doen), MAX_NIEUW)} koppen vertaald in {time.time() - start:.0f} seconden.')
    except Exception as e:
        print(f'Vertalen mislukt, Engelse koppen blijven staan: {e}', file=sys.stderr)

with open(PAD, 'w', encoding='utf-8') as f:
    json.dump(data, f, ensure_ascii=False)
voorbeelden = [i for i in data['items'] if i.get('lang') == 'en' and i.get('titleNl')][:5]
for i in voorbeelden:
    print(f"  {i['title']}  →  {i['titleNl']}")
