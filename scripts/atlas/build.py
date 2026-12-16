import json,re,sys
sys.path.insert(0,'/tmp/atlas')
D=json.load(open('/home/user/country-zero/src/data/countries.json'))
F=json.load(open('/tmp/atlas/facts.json'))
M=json.load(open('/tmp/atlas/map.json')); M['PSE']=['we','gz']
N=json.load(open('/tmp/atlas/notes.json'))
HAND={'X_ALD':{'cap':'Mariehamn'},'X_SOL':{'cap':'Hargeisa'},'X_CYN':{'cap':'North Nicosia'}}
KIND={'un_member_state':'country','un_observer_state':'observer','territory':'territory','contested_state':'contested','disputed_area':'disputed','special_area':'disputed','antarctica':'antarctica'}
def fb(code): return json.load(open(f'/tmp/atlas/fb/{code}.json'))
def clean(s):
  if not s: return None
  s=re.sub(r'<[^>]+>',' ',s).replace('&nbsp;',' ').replace('&amp;','&')
  return re.sub(r'\s+',' ',s).strip(' ;,') or None
def g(d,*path):
  for p in path:
    if not isinstance(d,dict) or p not in d: return None
    d=d[p]
  if isinstance(d,dict): d=d.get('text')
  return clean(d) if isinstance(d,str) else None
def num(s):
  m=re.match(r'([\d,\.]+)',s or '');
  return float(m.group(1).replace(',','')) if m else None
def first(s,sep=';'): return s.split(sep)[0].strip() if s else None
def langs(s):
  if not s: return None
  s=re.sub(r'\([^)]*\)','',s); s=s.split(';')[0]
  out=[]
  for part in s.split(','):
    p=re.sub(r'[\d\.]+%','',part).strip()
    p=re.sub(r'\s+',' ',p)
    if not p or re.search(r'\b(other|unspecified|none|note|est\.?|unknown)\b',p,re.I) or re.search(r'\d',p): continue
    out.append(p[0].upper()+p[1:])
  return out[:4] or None
def currency(d):
  s=g(d,'Economy','Exchange rates','Currency') or g(d,'Economy','Exchange rates')
  if not s: return None
  m=re.match(r'([^(;]+?)\s*(\([A-Z]{3}\))?\s+per\b',s)
  return m.group(1).strip() if m else None
out={}
for c in D:
  i=c['id']; e={'k':KIND[c['entityType']]}
  sv=(c['exclusion'] or {}).get('sovereign')
  if sv and e['k']=='territory': e['sv']=sv
  codes=M.get(i,[])
  docs=[fb(x) for x in codes]
  if docs:
    d=docs[0]
    e['cap']=first(g(d,'Government','Capital','name'))
    e['loc']=g(d,'Geography','Location')
    hi=g(d,'Geography','Elevation','highest point') or g(d,'Geography','Elevation','highest point')
    e['hi']=first(hi)
    sym=g(d,'Government','National symbol(s)'); e['sym']=first(sym)
    ind=g(d,'Government','Independence')
    if ind and not ind.lower().startswith('none'): e['ind']=first(ind)
  if i in F:
    f=F[i]; e['pop']=f.get('population'); e['area']=f.get('area_km2'); e['lang']=f.get('languages'); e['cur']=f.get('currencies'); e['nb']=f.get('neighbours'); e['ll']=f.get('landlocked')
  elif docs:
    pops=[num(g(x,'People and Society','Population','total') or g(x,'People and Society','Population')) for x in docs]
    areas=[num(g(x,'Geography','Area','total ') or g(x,'Geography','Area','total')) for x in docs]
    if any(p for p in pops): e['pop']=int(sum(p or 0 for p in pops))
    if any(a for a in areas): e['area']=sum(a or 0 for a in areas)
    e['lt']=langs(g(docs[0],'People and Society','Languages','Languages') or g(docs[0],'People and Society','Languages'))
    e['ct']=currency(docs[0])
    b=g(docs[0],'Geography','Land boundaries','border countries') or g(docs[0],'Geography','Land boundaries','regional borders')
    if b: e['nt']=[re.sub(r'\s[\d,\.]+\s*km.*','',x).strip() for x in re.split(r';',b) if x.strip()][:8]
  if len(codes)>1 and i!='PSE': e['loc']='; '.join(filter(None,[g(x,'Geography','Location') for x in docs]))
  if i=='PSE': e['loc']=None; e['hi']=None; e.pop('cap',None)
  e.update(HAND.get(i,{}))
  if i in N: e['note']=N[i]
  e['src']='fb' if docs else ('hand' if i in N else None)
  out[i]={k:v for k,v in e.items() if v not in (None,[],'')}
json.dump(out,open('/home/user/country-zero/src/data/atlas.json','w'),ensure_ascii=False,separators=(',',':'))
import os; print(len(out), os.path.getsize('/home/user/country-zero/src/data/atlas.json'))
for k in ['PAK','X_BMU','X_HKG','X_IOA','X_TWN','D_B05','PSE','X_ATA','ZAF','BOL','X_GRL','X_SHN']: print(k,json.dumps(out[k],ensure_ascii=False)[:400])
print('no cap:',[k for k,v in out.items() if 'cap' not in v and v['k']!='disputed'])
print('no loc:',[k for k,v in out.items() if 'loc' not in v])
CUR={'Saint Helena pounds':'SHP','New Zealand dollars':'NZD','East Caribbean dollars':'XCD','Falkland pounds':'FKP','Caymanian dollars':'KYD','Bermudian dollars':'BMD','Jersey pounds':'GBP','Guernsey pound':'GBP','Manx pounds':'GBP','New Taiwan dollars':'TWD','Aruban guilders/florins':'AWG','Netherlands Antillean guilders':'XCG','Moroccan dirhams':'MAD','euros':'EUR','Comptoirs Francais du Pacifique francs':'XPF','Danish kroner':'DKK','patacas':'MOP','Hong Kong dollars':'HKD','Australian dollars':'AUD'}
for k,v in out.items():
  ct=v.pop('ct',None)
  if ct: v['cur']=[CUR[ct]]
for k in ['X_MNP','X_VIR','X_GUM','X_ASM','X_PRI','X_VGB','X_TCA','X_IOT']: out[k]['cur']=['USD']
out['X_NIU']['lt']=['Niuean','English']; out['X_GGY']['lt']=['English','French','Guernésiais']
out['X_ATA']['area']=14200000; out['PSE']['src']='game'
out['X_ALD'].update({'pop':30654,'area':1580,'lt':['Swedish'],'cur':['EUR']})
json.dump(out,open('/home/user/country-zero/src/data/atlas.json','w'),ensure_ascii=False,separators=(',',':'))
print('final',os.path.getsize('/home/user/country-zero/src/data/atlas.json'))
# mledoze codes that differ from the map's ids (GIB is not on the map and is dropped).
MAPNB={'UNK':'X_KOS','HKG':'X_HKG','MAC':'X_MAC','ESH':'X_SAH','GUF':'FRA'}
IDS={c['id'] for c in D}
for v in out.values():
  if 'nb' in v:
    nb=[]
    for n in v['nb']:
      n=MAPNB.get(n,n)
      if n in IDS and n not in nb: nb.append(n)
    v['nb']=nb
json.dump(out,open('/home/user/country-zero/src/data/atlas.json','w'),ensure_ascii=False,separators=(',',':'))
