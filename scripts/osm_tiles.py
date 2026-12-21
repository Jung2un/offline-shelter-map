"""Build Offmap's two vector zoom levels from a pinned Geofabrik Korea extract.
Usage: python scripts/osm_tiles.py raw/kr.pbf raw/generated (osmium 4.4.0).
"""
import hashlib, json, math, sys
from collections import Counter, OrderedDict, defaultdict
from pathlib import Path
import osmium as osm

SOURCE_SHA = '348b36d788049bfbdea31f3980d2436b468c0281605c021ab92ba59cee213492'
source, out = map(Path, sys.argv[1:3])
with source.open('rb') as fh:
    if hashlib.file_digest(fh, 'sha256').hexdigest() != SOURCE_SHA:
        raise SystemExit('Wrong extract')
if (out/'tiles').exists():
    raise SystemExit('Use an empty output directory')
out.mkdir(exist_ok=True, parents=True)
major = {'motorway','trunk','primary','secondary'}
major |= {k+'_link' for k in major}
def layer(t):
    h = t.get('highway')
    if h and h not in ('proposed','construction','abandoned'):
        return 'major' if h in major else 'road'
    if t.get('railway') in ('rail','subway','light_rail','tram','monorail'): return 'rail'
    if t.get('waterway') in ('river','stream','canal'): return 'water'
    if t.get('natural') == 'coastline': return 'coast'
    if t.get('natural') == 'water': return 'lake'
    if t.get('leisure') == 'park' or t.get('natural') == 'wood' or t.get('landuse') == 'forest': return 'park'

def bounds(points):
    x,y=zip(*points)
    return (min(x),min(y),max(x),max(y))

def simplify(p,tolerance):
    # Keep endpoints and bends. Closed areas must retain at least a triangle.
    if len(p)<3:return p
    keep={0,len(p)-1}
    stack=[(0,len(p)-1)]
    while stack:
        i,j=stack.pop()
        x,y=p[i]
        dx,dy=p[j][0]-x,p[j][1]-y
        length=dx*dx+dy*dy
        best=tolerance*tolerance
        split=None
        for k in range(i+1,j):
            a,b=p[k][0]-x,p[k][1]-y
            u=max(0,min(1,(a*dx+b*dy)/length)) if length else 0
            dist=(a-u*dx)**2+(b-u*dy)**2
            if dist>best:best,split=dist,k
        if split is not None:
            keep.add(split)
            stack.extend(((i,split),(split,j)))
    if p[0]==p[-1] and len(keep)<4:return p
    return [p[i] for i in sorted(keep)]

counts=Counter()
opened=OrderedDict()
def write_tile(key, data):
    f=opened.pop(key,None)
    if f is None:
        if len(opened)>=128:opened.popitem(last=False)[1].close()
        path=out/'tiles'/(key+'.json')
        path.parent.mkdir(parents=True,exist_ok=True)
        f=path.open('ab')
    opened[key]=f
    f.write((b',' if counts[key] else b'[')+data)
    counts[key]+=1

def encode(row):return json.dumps(row,ensure_ascii=False,separators=(',',':')).encode()
def emit(z,kind,name,coords,box):
    west,south,east,north=box
    n=2**z
    def ty(lat):return int((1-math.asinh(math.tan(math.radians(lat)))/math.pi)*n/2)
    row=[kind,name,coords]
    data=encode(row)
    for x in range(int((west+180)*n/360),int((east+180)*n/360)+1):
        for y in range(ty(north),ty(south)+1):
            write_tile(f'{z}/{x}/{y}',data)

# Store transit relation geometry separately from the base map.
routes=defaultdict(set)
stops=defaultdict(set)
aliases={'경의·중앙':'경의중앙','수인·분당':'수인분당','김포 골드라인':'김포골드','용인':'에버라인','I2':'인천2','Silim':'신림','W':'우이신설','U':'의정부','AREX':'공항철도'}
for rel in osm.FileProcessor(str(source),osm.osm.RELATION):
    t=rel.tags
    if t.get('route') not in ('train','subway','light_rail','monorail'):continue
    if '수도권' not in t.get('network','') and not t.get('name','').startswith('우이신설'):continue
    ref=t.get('ref','')
    line=aliases.get(ref,ref)
    if not line and t.get('name','').startswith('의정부경전철'):line='의정부'
    if not line:continue
    for m in rel.members:
        if m.type=='w' and m.role in ('','forward','backward'):routes[m.ref].add(line)
        if m.type=='n':stops[m.ref].add(line)
paths=defaultdict(list)
ways=(osm.FileProcessor(str(source),osm.osm.NODE|osm.osm.WAY)
      .with_locations('sparse_mem_array').with_filter(osm.filter.EntityFilter(osm.osm.WAY))
      .with_filter(osm.filter.KeyFilter('highway','railway','waterway','natural','leisure','landuse')))
for w in ways:
    t=w.tags
    kind=layer(t)
    if not kind or len(w.nodes)<2:continue
    try:points=[(round(n.lon,6),round(n.lat,6)) for n in w.nodes]
    except osm.InvalidLocationError:continue
    name=t.get('name:ko') or t.get('name','')
    box=bounds(points)
    if w.id in routes:
        for line in sorted(routes[w.id]):paths[line].append([box,points])
    emit(13,kind,name,simplify(points,.000008),box)
    if kind in ('major','coast') or (kind=='water' and t.get('waterway')=='river'):
        emit(7,kind,name,simplify(points,.001),box)
for f in opened.values():f.close()
for key in counts:
    with (out/'tiles'/(key+'.json')).open('ab') as f:f.write(b']')
(out/'tile-index.json').write_bytes(encode(dict(sorted(counts.items()))))
(out/'paths.json').write_bytes(encode(paths))
(out/'stops.json').write_bytes(encode({k:sorted(v) for k,v in stops.items()}))
print(len(counts),sum(counts.values()),{k:len(v) for k,v in paths.items()})
