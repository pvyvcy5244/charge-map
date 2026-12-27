"""高速以外の有料道路の名前（toll_names.json）を、OpenFreeMap の地図タイルの有料の印から作る。
使い方: python -I tools/build_toll.py <ズーム11のタイル番号の一覧 t11.json> <作業用フォルダー> <出力先>
必要: mapbox-vector-tile, shapely
"""
import sys,json,math,os,re,time,unicodedata,collections,urllib.request
from concurrent.futures import ThreadPoolExecutor
import mapbox_vector_tile as M
from shapely.geometry import shape
from shapely.ops import unary_union,linemerge
UA={'User-Agent':'charge-map-builder/1.0'};W=sys.argv[2];os.makedirs(W,exist_ok=True)
url=json.load(urllib.request.urlopen(urllib.request.Request('https://tiles.openfreemap.org/planet',headers=UA),timeout=20))['tiles'][0]
def get(z,x,y):
    f=f'{W}/{z}_{x}_{y}.json'
    if os.path.exists(f):return json.load(open(f))
    for k in range(4):
        try:b=urllib.request.urlopen(urllib.request.Request(url.format(z=z,x=x,y=y),headers=UA),timeout=20).read();break
        except urllib.error.HTTPError as e:
            if e.code==404:b=b'';break
            time.sleep(2*(k+1))
        except OSError:time.sleep(2*(k+1))
    else:return None
    if b[:2]==b'\x1f\x8b':
        import gzip;b=gzip.decompress(b)
    d=M.decode(b,default_options={'y_coord_down':True}) if b else {}
    toll=[[f['geometry'],f['properties'].get('class')] for f in d.get('transportation',{}).get('features',[]) if f['properties'].get('toll')==1 and f['properties'].get('class')!='motorway' and not f['properties'].get('ramp') and 'Line' in f['geometry']['type']]
    name=[[f['geometry'],f['properties'].get('name:ja') or f['properties'].get('name') or ''] for f in d.get('transportation_name',{}).get('features',[]) if 'Line' in f['geometry']['type']] if toll and z>11 else []
    r=[toll,name];json.dump(r,open(f,'w'));return r
def allof(L):
    with ThreadPoolExecutor(10) as e:return list(e.map(lambda t:get(*t),L))
t0=time.time();T=[(11,x,y) for x,y in json.load(open(sys.argv[1]))];R=allof(T);print('z11',len(T),'失敗',sum(r is None for r in R),round(time.time()-t0),flush=True)
sub=set()
for (z,x,y),r in zip(T,R):
    for g,_ in (r or [[]])[0]:
        for l in ([g['coordinates']] if g['type']=='LineString' else g['coordinates']):
            for a,b in zip(l,l[1:]):
                k=max(1,int(max(abs(a[0]-b[0]),abs(a[1]-b[1]))/400))
                for i in range(k+1):
                    u,v=a[0]+(b[0]-a[0])*i/k,a[1]+(b[1]-a[1])*i/k
                    if 0<=u<4096 and 0<=v<4096:sub.add((13,x*4+int(u/1024),y*4+int(v/1024)))
S=sorted(sub);R=allof(S);print('z13',len(S),'失敗',sum(r is None for r in R),round(time.time()-t0),flush=True)
def ll(z,x,y,p):
    n=2**z;return (round(math.degrees(math.atan(math.sinh(math.pi*(1-2*(y+p[1]/4096)/n)))),5),round((x+p[0]/4096)/n*360-180,5))
P=collections.defaultdict(list);nameless=0
for (z,x,y),r in zip(S,R):
    if not r or not r[0]:continue
    zone=unary_union([shape(g) for g,_ in r[0]]).buffer(14)
    for g,n in r[1]:
        n=re.sub(r'\s+',' ',unicodedata.normalize('NFKC',n)).strip();s=shape(g)
        if not re.search('[ぁ-んァ-ヶ一-龠]',n):continue
        i=s.intersection(zone)
        if i.length<max(60,s.length*.5) and i.length<900:continue
        for l in getattr(i,'geoms',[i]):
            if l.length>60:
                for k in range(max(1,round(l.length/500))):
                    q=l.interpolate((k+.5)/max(1,round(l.length/500)),normalized=True);P[n].append((*ll(z,x,y,(q.x,q.y)),l.length))
json.dump(P,open(W+'/points.json','w'),ensure_ascii=False)
# 有料道路に接する一般の道、高速（highway.json にあるもの）、県道としての名前を除く
NG=re.compile('号|出口|入口|料金所|連絡路$|(?<!登山)自動車道$|高速|通り?$|^バス$|市道|右岸線|ふ頭|幹線道路|環状線|大町線|常滑線|都市軸|美原線|六甲北道路$|^摩耶大橋$')
dist=lambda a,b:math.hypot((a[0]-b[0])*111200,(a[1]-b[1])*91000)
# 有料の印がないもの（style.js の TOLL_MORE）は位置を直接入れる
out=[['六甲有料道路',34.77176,135.21026,0],['六甲有料道路',34.74535,135.22955,1]]
for n,L in sorted(P.items()):
    if NG.search(n):continue
    n=n.split(';')[-1]
    chosen=[];L.sort()
    L=L[len(L)//2:]+L[:len(L)//2]
    for k,D in enumerate((12000,5000,2000)):
        for p in L:
            if all(dist(p,q)>=D for q in chosen):chosen.append(p);out.append([n,p[0],p[1],k])
open(sys.argv[3],'w').write('[\n'+',\n'.join(json.dumps(x,ensure_ascii=False,separators=(',',':')) for x in out)+'\n]\n')
print('名前',len({o[0] for o in out}),'札',len(out));print(sorted((n,len(L)) for n,L in P.items()))
