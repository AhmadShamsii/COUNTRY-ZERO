import json,sys,os,urllib.request
sys.path.insert(0,'/tmp/atlas'); from gec import GEC,EXTRA
D=json.load(open('/home/user/country-zero/src/data/countries.json'))
FOLD='africa antarctica australia-oceania central-america-n-caribbean central-asia east-n-southeast-asia europe middle-east north-america south-america south-asia'.split()
os.makedirs('/tmp/atlas/fb',exist_ok=True)
def get(code):
  p=f'/tmp/atlas/fb/{code}.json'
  if os.path.exists(p): return json.load(open(p))
  for f in FOLD:
    try:
      b=urllib.request.urlopen(f'https://raw.githubusercontent.com/factbook/factbook.json/master/{f}/{code}.json',timeout=20).read()
      open(p,'wb').write(b); return json.loads(b)
    except Exception: pass
  return None
out={}
for c in D:
  codes = EXTRA.get(c['id']) if c['id'] in EXTRA else ([GEC.get(c['iso2'])] if c['iso2'] and GEC.get(c['iso2']) else [])
  for code in codes:
    d=get(code)
    if not d: print('MISS',c['id'],code); continue
    try: nm=d['Government']['Country name']['conventional short form']['text']
    except Exception: nm='?'
    out.setdefault(c['id'],[]).append(code)
    print(c['id'],code,c['name'],'|',nm)
json.dump(out,open('/tmp/atlas/map.json','w'))
