"""Poly Haven (CC0) fetcher. usage: ph_fetch.py hdri <id> | tex <id> <res> [maps...] | model <id> <res>"""
import json, sys, os, urllib.request
ROOT = os.path.join(os.path.dirname(__file__), '..', 'leonida', 'public')
def get(url, dst):
    if os.path.exists(dst) and os.path.getsize(dst) > 0: return
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0'})
    with urllib.request.urlopen(req, timeout=180) as r, open(dst, 'wb') as f: f.write(r.read())
    print('  got', os.path.relpath(dst, ROOT), os.path.getsize(dst)//1024, 'KB')
def files(i):
    req = urllib.request.Request('https://api.polyhaven.com/files/' + i, headers={'User-Agent': 'Mozilla/5.0'})
    return json.load(urllib.request.urlopen(req, timeout=60))
kind, aid = sys.argv[1], sys.argv[2]
d = files(aid)
if kind == 'hdri':
    get(d['hdri']['2k']['hdr']['url'], f'{ROOT}/hdri/{aid}_2k.hdr')
    tm = d['tonemapped']; u = tm['url'] if 'url' in tm else list(tm.values())[0]['url']
    get(u, f'{ROOT}/hdri/{aid}_8k.jpg')
elif kind == 'tex':
    res = sys.argv[3]; maps = sys.argv[4:] or ['Diffuse', 'nor_gl', 'Rough']
    print(aid, 'maps available:', [k for k in d if k not in ('blend','gltf','mtlx')])
    for m in maps:
        if m not in d: print('  missing', m); continue
        get(d[m][res]['jpg']['url'], f'{ROOT}/tex/{aid}_{m.lower()}.jpg')
elif kind == 'model':
    res = sys.argv[3]; g = d['gltf'][res]['gltf']
    get(g['url'], f'{ROOT}/models/ph/{aid}/{aid}.gltf')
    for path, inc in g.get('include', {}).items(): get(inc['url'], f'{ROOT}/models/ph/{aid}/{path}')
