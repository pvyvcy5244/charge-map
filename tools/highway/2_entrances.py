# SA・PAと高速入口（highway.json）を Overture Maps（OpenStreetMap contributors, ODbL）から作る。手順は README を参照
import pyarrow.parquet as pq,shapely,collections,math,json,re,unicodedata as u,pickle,time
t0=time.time()
T=pq.read_table('osm/mw.parquet').to_pylist();geom=shapely.from_wkb([r['geometry'] for r in T])
NK=lambda s:u.normalize('NFKC',s or '').strip()
nm=lambda r:NK((r['names'] or {}).get('primary'))
dist=lambda a,b:math.hypot(a[1]-b[1],(a[0]-b[0])*math.cos(math.radians(a[1])))*111200
pos={};out=collections.defaultdict(list);inn=collections.defaultdict(list);seg=[]
skip=collections.Counter()
for i,(r,g) in enumerate(zip(T,geom)):
    x,y=g.coords[0]
    if x<129.65 and y>33.3: skip['kr']+=1;continue
    fl=[f for z in(r['road_flags'] or []) for f in(z.get('values') or [])]
    if 'is_under_construction' in fl: skip['uc']+=1;continue
    fwd=bwd=True
    for a in r['access_restrictions'] or []:
        w=a.get('when') or {}
        if a['access_type']=='denied' and not(w.get('mode') or w.get('using') or w.get('during') or w.get('vehicle') or w.get('recognized')):
            h=w.get('heading')
            if h=='backward' : bwd=False
            elif h=='forward': fwd=False
            elif h is None and not a.get('between'): fwd=bwd=False
    c=sorted(r['connectors'] or [],key=lambda c:c['at']);link=r['subclass']=='link'
    for k in c: pos[k['connector_id']]=g.interpolate(k['at'],normalized=True).coords[0]
    for a,b in zip(c,c[1:]):
        L=(b['at']-a['at'])*g.length*1e5
        if fwd: out[a['connector_id']].append((b['connector_id'],i));inn[b['connector_id']].append((a['connector_id'],i))
        if bwd: out[b['connector_id']].append((a['connector_id'],i));inn[a['connector_id']].append((b['connector_id'],i))
    if not fwd and not bwd: skip['closed']+=1
islink=lambda i:T[i]['subclass']=='link'
print(len(pos),skip,round(time.time()-t0))
# 入口: 高速側から入ってくる区間がなく、出ていく区間がランプである点
src=[n for n in out if all(p[0] in {q[0] for q in out[n]} and False for p in inn[n]) and out[n]]
src=[n for n in out if not inn[n] and out[n]]
two=[n for n in out if inn[n] and out[n] and len({x[1] for x in inn[n]+out[n]})==1 and len(out[n])==1 and len(inn[n])==1 and inn[n][0][0]==out[n][0][0]]
print('src',len(src),'link',sum(islink(out[n][0][1]) for n in src),'両方向の端',len(two))
def follow(n,nb,limit=6000):
    """ランプをたどって最初の本線へ。(本線の区間番号, 合流点, 道のり)"""
    import heapq
    H=[(0,n)];seen={n}
    while H:
        d,a=heapq.heappop(H)
        for b,i in nb[a]:
            if not islink(i): return i,a,d
            if b in seen: continue
            seen.add(b);e=d+dist(pos[a],pos[b])
            if e<limit: heapq.heappush(H,(e,b))
    return None
ent=[]
for n in src+two:
    if not islink(out[n][0][1]): continue
    f=follow(n,out)
    if f: ent.append(dict(p=pos[n],road=f[0],join=pos[f[1]],d=f[2],node=n))
# 本線がそのまま一般道に続く終点（幹線道路がすぐ近くにあるものだけ）
from shapely import STRtree
RD=pq.read_table('osm/roads.parquet',filters=[('class','in',['trunk','primary'])],columns=['geometry'])
RG=shapely.from_wkb(RD['geometry'].to_pylist());TR=STRtree(RG);nl=0
for n in src+two:
    if islink(out[n][0][1]): continue
    q=TR.query(shapely.Point(pos[n]).buffer(.00025),predicate='intersects')
    if len(q): ent.append(dict(p=pos[n],road=out[n][0][1],join=pos[n],d=0,node=n));nl+=1
print('本線の端',nl,'/',sum(not islink(out[n][0][1]) for n in src+two))
print('入口候補',len(ent),round(time.time()-t0))
J=[r for r in pq.read_table('osm/inf.parquet').to_pylist() if r['class']=='motorway_junction']
JJ=[]
for r in J:
    p=shapely.from_wkb(r['geometry']).coords[0];tg=dict(r['source_tags'] or [])
    if p[0]<129.65 and p[1]>33.3: continue
    s=nm(r) or (NK(tg.get('ref')) if re.search('[ぁ-んァ-ヶ一-龠]',tg.get('ref') or '') else '')
    if s: JJ.append((s,p,tg.get('ref')))
print('接続点',len(JJ))
pickle.dump(dict(ent=ent,J=JJ,pos=pos,out=dict(out),inn=dict(inn),names=[nm(r) for r in T],link=[r['subclass']=='link' for r in T],dest=[r['destinations'] for r in T],routes=[r['routes'] for r in T]),open('osm/g.pkl','wb'))
