# SA・PAと高速入口（highway.json）を Overture Maps（OpenStreetMap contributors, ODbL）から作る。手順は README を参照
import pickle,math,re,collections,json,heapq,time
D=pickle.load(open('osm/g.pkl','rb'));ent,J,pos,out,inn,names,link=[D[k] for k in('ent','J','pos','out','inn','names','link')]
dist=lambda a,b:math.hypot(a[1]-b[1],(a[0]-b[0])*math.cos(math.radians(a[1])))*111200
class Grid:
    def __init__(s,items): # (p,obj)
        s.g=collections.defaultdict(list)
        for p,o in items: s.g[int(p[0]*50),int(p[1]*50)].append((p,o))
    def near(s,p,r):
        k=int(r/1800)+1;a,b=int(p[0]*50),int(p[1]*50)
        return sorted(((dist(p,q),i,q,o) for x in range(a-k,a+k+1) for y in range(b-k,b+k+1) for i,(q,o) in enumerate(s.g.get((x,y),())) if dist(p,q)<=r),key=lambda z:z[0])
SA=re.compile(r'(サービスエリア|パーキングエリア|[SP]A(?![a-z]))');JC=re.compile(r'(JCT|ジャンクション|分岐|合流)')
isSA=lambda s:bool(SA.search(s)) and not re.search('IC|出口|入口|JCT',s)
def base(s):
    z=[x for x in re.split('[/;、,・]',re.sub(r'\(.*?\)|〔.*?〕|\[.*?\]','',s)) if x.strip()]
    s=([x for x in z if re.search('IC|インターチェンジ|出口|入口',x)] or z or [''])[0].strip()
    s=re.sub(r'(IC|インターチェンジ)第.+$',r'\1',s)
    return re.sub(r'(スマートIC|スマートインターチェンジ|インターチェンジ|IC|出入口|出口|入口|ランプ|料金所)+$','',s).strip()
jn=Grid([(p,s) for s,p,_ in J]);icn=Grid([(p,s) for s,p,_ in J if not isSA(s) and not JC.search(s)])
# 接続点の名前を道路網の点に対応させる
nodeAt=Grid([(p,k) for k,p in pos.items()]);nodename={}
for s,p,_ in J:
    z=nodeAt.near(p,12)
    if z: nodename[z[0][3]]=s
print('対応',len(nodename),'/',len(J))
main=lambda n:[(b,i) for b,i in out.get(n,[]) if not link[i]]
def ramps(n,nb,limit=5000):
    """ランプだけをたどる: 到達した本線 [(区間, 合流点, 距離)]、通った点、行き止まり"""
    H=[(0,n)];seen={n:0};hit={};end=[]
    while H:
        d,a=heapq.heappop(H);k=0
        for b,i in nb.get(a,[]):
            if not link[i]:
                if a!=n or not hit: hit.setdefault(a,(i,a,d));
                continue
            k+=1
            if b in seen: continue
            e=d+dist(pos[a],pos[b])
            if e<limit: seen[b]=e;heapq.heappush(H,(e,b))
        if not k and a not in hit: end.append(a)
    return list(hit.values()),seen,end
def ahead(n,own,limit=60000):
    """本線を進んで、次に現れる出入口・JCTの名前"""
    d=0;seen={n}
    while d<limit:
        m=[x for x in main(n) if x[0] not in seen]
        if not m: return None
        b,i=m[0];d+=dist(pos[n],pos[b]);n=b;seen.add(n);s=nodename.get(n)
        if s and not isSA(s) and base(s) and base(s)!=own and not JC.search(s): return base(s)
    return None
touch={e['node'] for e in ent if e.get('mid')}
srcs=Grid([(e['p'],k) for k,e in enumerate(ent)])
# SA・PA
areas=[];claimed=set()
for s,p,_ in J:
    if not SA.search(s) or re.search('JCT$',s): continue
    z=nodeAt.near(p,12)
    if not z: areas.append(dict(h=None,p0=p,s=s,p=p,road='',n=None,q='pt'));continue
    n=z[0][3];L=[(b,i) for b,i in out.get(n,[]) if link[i]]
    roads=[names[i] for _,i in main(n)]
    if not L: areas.append(dict(h=None,p0=p,s=s,p=p,road=(roads or [''])[0],n=n,q='node'));continue
    seen={};end=[]
    for b,i in L:
        _,se,en=ramps(b,out,1500);seen.update({k:v for k,v in se.items()});end+=en
    m=main(n);h=(pos[m[0][0]][0]-p[0],pos[m[0][0]][1]-p[1]) if m else None
    k=min(end,key=lambda k:dist(pos[k],p)) if end else None
    c=None
    if k:
        for d,_,q,e in srcs.near(pos[k],900):
            E=ent[e]
            if e in claimed: continue
            jm=main(nodeAt.near(E['join'],1)[0][3])
            if not h or not jm: continue
            v=(pos[jm[0][0]][0]-E['join'][0],pos[jm[0][0]][1]-E['join'][1])
            if v[0]*h[0]*.67+v[1]*h[1]<=0: continue  # 反対車線
            if (E['join'][0]-p[0])*h[0]*.67+(E['join'][1]-p[1])*h[1]<=0: continue
            c=e;break
    if c is not None and (isSA(s) or 'スマート' in s): claimed.add(c)
    ctr=None
    if k and c is not None: a,b=pos[k],ent[c]['p'];ctr=((a[0]+b[0])/2,(a[1]+b[1])/2);q='mid'
    elif k: ctr=pos[k];q='end'
    else:
        f=max(seen,key=lambda z:min(dist(pos[z],p),900)) if seen else n;far=[z for z in seen if seen[z]<700];ctr=pos[far[len(far)//2]] if far else p;q='through'
    areas.append(dict(h=h,p0=p,s=s,p=ctr,road=(roads or [''])[0],n=n,q=q))
print('SA/PA',len(areas),collections.Counter(a['q'] for a in areas),'除外した合流路',len(claimed))
# 出口のランプが一般道に着く点
ee=[]
for n,s in nodename.items():
    if isSA(s) or JC.search(s): continue
    L=[b for b,i in out.get(n,[]) if link[i]]
    for b in L:
        hit,seen,end=ramps(b,out,2500)
        ee+=[(pos[k],s) for k in set(end)|(touch&set(seen))]
exitEnds=Grid(ee);print('出口の終わり',len(ee))
# 個別に確かめた名前（出口の名前と紛らわしいもの）。阪神高速の公式の「入れる場所」の一覧と位置を照合した。最後が0なら「〜付近」
FIX=[((135.48674,34.69788),'福島入口',1),((135.5099,34.69016),'高麗橋入口',1),((135.51103,34.67914),'長堀入口',1),((135.5141,34.66667),'高津入口',1),((135.42991,34.67085),'島屋入口',1),((135.15737,34.76138),'北神戸箕谷入口',1),
 ((135.20742,34.77314),'からと西入口',1),((135.53112,34.72137),'都島入口',1),((135.55293,34.71311),'森小路入口',1),((135.5065,34.64836),'阿倍野入口',1),((135.4868,34.66815),'汐見橋入口',1),((135.41777,34.66643),'湾岸舞洲入口',1),
 ((135.27885,34.70545),'魚崎浜入口',1),((135.46317,34.75243),'豊中南入口',1),((135.69656,34.90458),'大山崎IC',1),((135.50898,34.70251),'扇町入口',0),((135.50958,34.69756),'南森町入口',0)]
# 入口
E2=[]
for k,e in enumerate(ent):
    if k in claimed: continue
    hit,seen,_=ramps(e['node'],out)
    if not hit: continue
    # 名前: 元データの地点名はほとんどが「出口」のもの。自分のランプにある入口・ICの名前か、出口のランプの終わりがすぐ近くにあって紛れがない場合だけ採用する
    near=icn.near(e['p'],1500)
    clean=lambda s:not isSA(s) and not JC.search(s)
    on=[nodename[n] for n in seen if n in nodename and clean(nodename[n]) and '出口' not in nodename[n]]
    ic=[x for x in icn.near(e['p'],1500) if '出口' not in x[3] and re.search('IC|インター|スマート',x[3])]
    ends=exitEnds.near(e['p'],600);first={}
    for d,_,_,s in ends: first.setdefault(base(s),(d,s))
    r=sorted(first.values());nmx='';sure=False
    if on: nmx=on[0];sure=True
    elif r and r[0][0]<450 and (len(r)<2 or r[1][0]>r[0][0]+200): nmx=r[0][1];sure=True
    elif ic and (ic[0][0]<700 or not r): nmx=ic[0][3];sure=True
    elif r: nmx=r[0][1]
    elif near: nmx=near[0][3]
    for q,s,k in FIX:
        if dist(q,e['p'])<130: nmx=s;sure=bool(k)
    b=base(nmx);H=[]
    for i,n,d in sorted(hit,key=lambda x:x[2])[:4]: H.append((names[i],ahead(n,b)))
    E2.append(dict(s=nmx,b=b,p=e['p'],smart='スマート' in nmx,sure=sure,to=list(dict.fromkeys(H)),nearSA=[(round(x[0]),x[3]) for x in jn.near(e['p'],700) if isSA(x[3])][:1]))
print('入口',len(E2),'名前なし',sum(not x['b'] for x in E2),'不確か',sum(not x['sure'] for x in E2),'SA近く',sum(bool(x['nearSA']) for x in E2),'行き先なし',sum(all(not t[1] for t in x['to']) for x in E2))
pickle.dump((areas,E2),open('osm/h.pkl','wb'))


JP={'Hokuriku Expressway':'北陸自動車道','Sanriku Coast Expressway':'三陸沿岸道路','Miyakonojo-Shibushi Road':'都城志布志道路','Matsuyama Expressway':'松山自動車道','Yonago Expressway':'米子自動車道','Tokyo-Wan-Aqua-Line Expressway':'東京湾アクアライン','Kurosaki Bypass':'黒崎バイパス','Sanyo Expressway':'山陽自動車道','Kochi Expressway':'高知自動車道','San-In Expressway':'山陰自動車道','Hanshin Expressway Route 7 Kita-Kobe Line':'阪神高速7号北神戸線','Chugoku Expressway':'中国自動車道','Kyoto-Jukan Expressway':'京都縦貫自動車道','Nagoya Expressway':'名古屋高速','Kan-Etsu Expressway':'関越自動車道','Nihonkai Tohoku Expressway':'日本海東北自動車道','Nihonkai-Tohoku Expressway':'日本海東北自動車道','Abukuma Kogen Road':'あぶくま高原道路','Akita Expressway':'秋田自動車道','Doto Expressway':'道東自動車道','Ariake Engan Road':'有明海沿岸道路','Nakatsu-Hita Road':'中津日田道路','Hiroshima Expressway':'広島自動車道','Matsuyama Soto kanjo Road':'松山外環状道路','Kitakinki Toyo-Oka Expressway':'北近畿豊岡自動車道','Maizuru-Wakasa Expressway':'舞鶴若狭自動車道','Joshin-Etsu Expressway':'上信越自動車道','Higashikyushu Expressway':'東九州自動車道','San-en Nanshin Expressway':'三遠南信自動車道','Noetsu Expressway':'能越自動車道','Obihiro-Hiroo Expressway':'帯広・広尾自動車道'}
def road(n):
    n=JP.get(n,n).split(';')[0]
    n=re.sub(r'(名古屋高速)도.*','名古屋高速',n)
    return n if re.search('[ぁ-んァ-ヶ一-龠]',n) else ''
ok=lambda p:not(p[0]<129.6 and p[1]>29.5) and p[1]<45.6
R=lambda p:[round(p[1],5),round(p[0],5)]
# SA・PA: 同じ施設の重複をまとめる
G=collections.defaultdict(list)
for a in areas:
    if not ok(a['p']): continue
    z=[x for x in re.split('[/;、,・]',a['s']) if SA.search(x)] or [a['s']]
    d=(re.search('(上り|下り|内回り|外回り|東行き?|西行き?|南行き?|北行き?)',a['s']) or [''])[0]
    nm=re.sub(r'\(.*?\)|【.*?】','',z[0]).strip();nm=re.sub('サービスエリア','SA',nm);nm=re.sub('パーキングエリア','PA',nm)
    nm=re.sub(r'\s*(上り|下り)(線)?$','',nm)
    if nm in('SA','PA'): nm=base(a['s'])+nm
    nm=re.split(' ?:',nm)[0]
    if not re.search('[ぁ-んァ-ヶ一-龠]',nm): continue
    for g in G[nm,d]:
        if dist(g['p'],a['p'])<(900 if not d or a['q']=='pt' or g['q']=='pt' else 500):
            rank=['mid','end','through','node','pt']
            if rank.index(a['q'])<rank.index(g['q']): g.update(p=a['p'],q=a['q'])
            elif not d and a['q']==g['q']: g['p']=((g['p'][0]+a['p'][0])/2,(g['p'][1]+a['p'][1])/2)
            g['road']=g['road'] or a['road'];break
    else: G[nm,d].append(dict(a))
sap=[[k[0],k[1],*R(g['p']),road(g['road'])] for k,v in G.items() for g in v]
# 上下線の表記があるものと、表記のないものが同じ場所に重なる場合は後者を除く
sap=[a for a in sap if a[1] or not any(b[0]==a[0] and b[1] and dist((a[3],a[2]),(b[3],b[2]))<900 for b in sap)]
st=json.load(open('stations.json'))
for x in st: # 充電器の公式一覧にあって道路データで見つからないもの
    m=re.match(r'(\S+) (\S+[SP]A)(上り|下り)?(\(.側\))?$',x['name'])
    if not m or x['id'][:3]!='emp': continue
    c=(x['coordinate']['longitude'],x['coordinate']['latitude'])
    if not any(dist((a[3],a[2]),c)<900 and a[0]==m[2] and (not m[3] or not a[1] or a[1]==m[3]) for a in sap): print('補完',x['name']);sap.append([m[2],m[3] or '',*R(c),m[1]])
ics=[];drop=collections.Counter()
for x in E2:
    if not ok(x['p']): drop['外']+=1;continue
    if not x['b'] and x['nearSA']: drop['SA内']+=1;continue
    to=[];
    for r,n in x['to']:
        r=road(r)
        if [r,n or ''] not in to and (r or n): to.append([r,n or ''])
    if not x['b'] and not any(r for r,_ in to): drop['無名']+=1;continue
    it=[x['b'],*R(x['p']),(2 if x['smart'] else 1) if x['sure'] else 0,to]
    if any(i[0]==it[0] and i[4]==to and dist((i[2],i[1]),x['p'])<200 for i in ics): drop['重複']+=1;continue
    ics.append(it)
ics.sort(key=lambda i:(-i[1],i[2]));sap.sort(key=lambda i:(-i[2],i[3]))
print('SA/PA',len(sap),'入口',len(ics),drop,'付近扱い',sum(i[3]==0 for i in ics),'スマート',sum(i[3]==2 for i in ics))
open('highway.json','w').write('{"sapa":[\n'+',\n'.join(json.dumps(x,ensure_ascii=False,separators=(',',':')) for x in sap)+'\n],"entrances":[\n'+',\n'.join(json.dumps(x,ensure_ascii=False,separators=(',',':')) for x in ics)+'\n]}\n')
import unicodedata as u
st=json.load(open('stations.json'));miss=[]
for x in st:
    if not re.search('[SP]A(上り|下り)?($|\\()',x['name']): continue
    c=(x['coordinate']['longitude'],x['coordinate']['latitude']);b=min(sap,key=lambda a:dist((a[3],a[2]),c));D_=dist((b[3],b[2]),c)
    if D_>600: miss.append((x['name'],round(D_),b[0]))
print('未収録',miss)
print([i[0] for i in ics if re.search('[(/;]|SA|PA|JCT',i[0])][:40]);print([a for a in sap if len(a[0])>12][:20]);print([a for a in sap if '草津' in a[0] or '吹田' in a[0]],[i for i in ics if i[0] in('吹田','中国吹田','和歌山','南紀白浜','高槻','神戸西')])
print(collections.Counter(re.search('SA|PA|$',a[0])[0] for a in sap),collections.Counter(a[0]+a[1] for a in sap).most_common(8))

# 高速の名前の札を置く点。同じ名前どうしを、段階ごとに一定の距離以上あける
import pyarrow.parquet as pq,shapely,unicodedata
P=collections.defaultdict(list)
for r in pq.read_table('osm/mw.parquet',columns=['subclass','names','routes','road_flags','geometry']).to_pylist():
    if r['subclass']=='link' or any('is_under_construction' in (z.get('values') or []) for z in r['road_flags'] or []): continue
    n=road(unicodedata.normalize('NFKC',(r['names'] or {}).get('primary') or '').strip())
    if not n or not re.search('高速|自動車道|道路|バイパス|国道|線|ライン',n) or re.search('出口|入口|出入口|一般国道',n) or (n.endswith('線') and '高速' not in n): continue
    f=[re.split('[;,]',x.get('ref') or '')[0] for x in r['routes'] or []];f=next((x for x in f if re.fullmatch(r'[EC]\d+A?',x)),next((x for x in f if x),''))
    g=shapely.from_wkb(r['geometry']);k=max(1,round(g.length*100/.6))
    for i in range(k):
        p=g.interpolate((i+.5)/k,normalized=True);p=(p.x,p.y)
        if ok(p): P[n].append((p,f))
tags=[]
for n,L in sorted(P.items()):
    L.sort();L=L[len(L)//2:]+L[:len(L)//2];chosen=[]
    main=collections.Counter(f for _,f in L if f).most_common(1)
    for z,D_ in enumerate((25000,12000,6000,3500,1600)):
        for p,f in L:
            if all(dist(p,q)>=D_ for q,_ in chosen): chosen.append((p,z));tags.append([n,'' if re.search('阪神高速|首都高速|名古屋高速',n) else f or (main[0][0] if main else ''),*(round(v,4) for v in R(p)),z])
s_=json.load(open('highway.json'));J_=lambda k,v:'"%s":[\n'%k+',\n'.join(json.dumps(x,ensure_ascii=False,separators=(',',':')) for x in v)+'\n]'
open('highway.json','w').write('{'+',"entrances"'.join([J_('sapa',s_['sapa']),J_('entrances',s_['entrances'])[len('"entrances"'):]])+','+J_('names',tags)+'}\n')
print('名札',len(tags),collections.Counter(t[4] for t in tags),len(P))
