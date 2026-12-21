"""Refresh the curated Seoul inventory and OSM search layers, preserving facility IDs.
Run against a clean checkout of the previous snapshot with pyproj and osmium.
Input files: raw/{16149,16096,16080}.csv (CP949), raw/kr.pbf, raw/generated/{paths,stops}.json.
"""
import csv, json, re, math
from collections import Counter
from pathlib import Path
from pyproj import Transformer
import osmium

root = Path('www/data')
raw = Path('raw')
generated = raw/'generated'
date='2026-12-21'
def read(path):
    return json.loads(path.read_text(encoding='utf-8'))
def write(name,rows):
    (generated/name).write_text(json.dumps(rows,ensure_ascii=False,separators=(',',':'),allow_nan=False),encoding='utf-8')

places = read(root/'places.json')
previous = {p['id']:p for p in places}
metadata = read(root/'manifest.json')
retired = {p['id']:p for p in metadata.get('retired',[])}
current = {i:p for i,p in previous.items() if i.startswith('gg-')}
samples = {prefix:next(p for i,p in previous.items() if i.startswith(prefix+'-')) for prefix in ['mart','food','seoul','osm']}
trans = Transformer.from_crs(5174,4326,always_xy=True)
# These are new grocery permits verified in the December delta. Keep the curated
# set, not all large stores (malls, bookstores, etc.). Duplicates use one permit.
additions = {
 'mart-2026309018507500004','mart-2026309018507500003','mart-2026319033207500001','mart-2026316015907500001',
}
def remove(old,status,modified):
    retired[old['id']]={**old,'status':status,'updated':modified,'retired':True,'lat':None,'lon':None,'underground':None}
def normalized(s):return re.sub(r'\s+',' ',s.strip())
counts={}
for prefix,dataset in [('seoul',16149),('mart',16096),('food',16080)]:
    with (raw/f'{dataset}.csv').open(encoding='cp949',newline='') as f:
        rows=list(csv.DictReader(f))
    counts[str(dataset)]=len(rows)
    ids=set()
    for r in rows:
        i=prefix+'-'+r['관리번호'].strip()
        assert i not in ids,i
        ids.add(i)
        old=previous.get(i)
        status=r['영업상태명'].strip()
        updated=(r['데이터갱신일자'].strip() or r['최종수정일자'])[:10]
        if status!=('사용중' if prefix=='seoul' else '영업/정상'):
            if old:remove(old,status,updated)
            continue
        name=normalized(r['사업장명'])
        address=normalized(r['도로명주소']) or normalized(r['지번주소'])
        if not old and prefix!='seoul' and i not in additions:
            if prefix!='food' or name not in {'주)제이마트식자재','롯데쇼핑(주) 롯데슈퍼 서초아크로비스타점','대서양 식자재관','호 식자재마트'}:
                continue
        if old and updated==old['updated'] and normalized(old['name'])==name and normalized(old['address'])==address:
            current[i]=old
            continue
        lat=lon=None
        if r['좌표정보(X)'].strip() and r['좌표정보(Y)'].strip():
            x,y=[float(r[f'좌표정보({k})']) for k in 'XY']
            lon,lat=(y,x) if prefix=='seoul' else trans.transform(x,y)
            assert 37.4<lat<37.72 and 126.7<lon<127.21,(i,lat,lon)
            lat,lon=round(lat,7),round(lon,7)
        district=re.search(r'서울특별시\s+([가-힣]+구)',address)
        assert district or old,(i,address)
        current[i]={**(old or samples[prefix]),'id':i,'name':name,'address':address,'lat':lat,'lon':lon,'status':status,'updated':updated,
                    'district':district[1] if district else old['district'],'underground':bool(re.search(r'지하|B\d',name,re.I)) if prefix=='seoul' else None}
    assert all(i in ids for i in previous if i.startswith(prefix+'-'))

routes=read(generated/'paths.json')
lines=read(root/'transit.json')['lines']
for line in lines:
    geometry=routes[line['id']]
    assert len(geometry)>=len(line['paths'])*.8,(line['id'],len(geometry))
    line['paths']=geometry
write('transit.json',dict(source='OpenStreetMap route relations',snapshot=date,lines=lines))
stops=read(generated/'stops.json')
previous_stations=read(root/'stations.json')
labels=[]
stations=[]
for n in osmium.FileProcessor(str(raw/'kr.pbf'),osmium.osm.NODE).with_filter(osmium.filter.KeyFilter('railway','place','shop')):
    t=n.tags
    name=t.get('name:ko') or t.get('name')
    if not name:continue
    x,y=round(n.location.lon,6),round(n.location.lat,6)
    if t.get('place') in ('city','town','village'):labels.append([name,x,y,t['place']])
    if t.get('railway') in ('station','halt'):
        # Some lines reference stop positions instead of station nodes.
        members=stops.get(str(n.id),[])
        if not members:
            near=[s for s in previous_stations if abs(s[1]-x)<.003 and abs(s[2]-y)<.003 and s[0].split('(')[0]==name.split('(')[0]]
            if near:members=min(near,key=lambda s:math.hypot(x-s[1],y-s[2]))[5]
        stations.append([name,x,y,t.get('station','rail'),t.get('network',''),members])
    if t.get('shop') not in ('supermarket','grocery','wholesale'):continue
    i=f'osm-n{n.id}'
    old=previous.get(i)
    if old:
        current[i]={**old,'name':name,'lat':n.location.lat,'lon':n.location.lon,'updated':str(n.timestamp)[:10]}
    elif n.id in (14303004506,14402837181) and t.get('addr:city')=='서울특별시':
        address=' '.join(t.get('addr:'+k,'') for k in ['city','district','street','housenumber']).strip()
        current[i]={**samples['osm'],'id':i,'name':name,'district':t['addr:district'],'address':address,'lat':n.location.lat,'lon':n.location.lon,'updated':str(n.timestamp)[:10]}
write('labels.json',labels)
write('stations.json',stations)
for i in previous.keys()-current.keys():assert i in retired,i
for i in current:retired.pop(i,None)
output=[current[i] for i in previous if i in current]+[current[i] for i in sorted(current.keys()-previous.keys())]
write('places.json',output)
metadata['version']='2026.12.21'
metadata['collected']=date
metadata['coverageNote']='서울시 인허가·OSM은 2026-12-21 수집, 경기 대피소는 2026-11-02 수집본입니다. 시설 이용 가능 여부는 실시간 정보가 아닙니다.'
metadata['retired']=list(retired.values())
metadata['counts']=dict(Counter(p['kind']for p in output))
for source in metadata['sources']:
    if 'Geofabrik' in source['name']:source['license']='ODbL 1.0 · 원본 2026-12-20 21:21 UTC (한국 12월 21일)'
metadata['report']={'seoulSourceRows':counts,'counts':metadata['counts'],'mappedCount':sum(p['lat'] is not None for p in output),
 'undergroundNameConfirmed':sum(bool(p['underground']) for p in output),
 'districtCounts':dict(sorted(Counter(p['region']+' '+p['district'] for p in output).items()))}
(generated/'manifest.json').write_text(json.dumps(metadata,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(metadata['counts'],len(retired),len(labels),len(stations))
