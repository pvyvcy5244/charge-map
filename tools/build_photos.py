"""写真（photos.json）を作る。日本語版ウィキペディアの代表写真のうち、自由に使えるもの（Wikimedia Commons）だけを使う。
名前が合い、位置も近い記事だけを採用する。使い方: python3 tools/build_photos.py find|info|titles|pack の順（リポジトリ直下で実行。途中の結果は $PHOTO_TMP に置く）"""
import json,urllib.request,urllib.parse,urllib.error,math,re,time,os,sys,unicodedata,html
from concurrent.futures import ThreadPoolExecutor
TMP=os.environ.get('PHOTO_TMP','.');UA={'User-Agent':'charge-map-photo-builder/1.0 (static map; low volume)'}
def api(host,**q):
    q|={'format':'json','formatversion':2,'action':'query','maxlag':5}
    for n in range(5):
        try:
            d=json.load(urllib.request.urlopen(urllib.request.Request(f'https://{host}/w/api.php',urllib.parse.urlencode(q).encode(),UA),timeout=30))
            if 'error' not in d:return d
        except urllib.error.HTTPError as e:
            if e.code not in(429,503):raise
        except OSError:pass
        time.sleep(2*(n+1))
    return {}
D=lambda a,b:math.hypot(a[0]-b[0],(a[1]-b[1])*math.cos(math.radians(a[0])))*111200
def N(s):
    s=unicodedata.normalize('NFKC',s);s=re.sub(r'\s|[()・]|\(.*?\)|(上り|下り|上下線|内回り|外回り)','',s)
    return re.sub('サービスエリア$','SA',re.sub('パーキングエリア$','PA',s))
def items():
    out=[]
    for r in json.load(open('spots.json')): out.append(('s|'+r[0],r[0],(r[2],r[3]),10000 if r[1] in('山','湖','温泉') else 2500))
    for r in json.load(open('highway.json'))['sapa']: out.append((f'a|{r[0]}|{r[2]}',r[0],(r[2],r[3]),2500))
    for s in json.load(open('stations.json')): out.append(('c|'+s['id'],s['name'],(s['coordinate']['latitude'],s['coordinate']['longitude']),600))
    return out
def pages(q,**kw):
    d=api('ja.wikipedia.org',prop='pageimages|coordinates',piprop='name',pilicense='free',pilimit=50,colimit=50,redirects=1,**kw);x=d.get('query',{})
    return x.get('pages',[]),x.get('normalized',[])+x.get('redirects',[])
def find():
    I=items();res={}
    def full(n):return re.sub('PA$','パーキングエリア',re.sub('SA$','サービスエリア',n))
    names=sorted({full(n) for k,n,p,r in I if k[0]!='c'});P={}
    def batch(b):
        ps,mv=pages(0,titles='|'.join(b));t={p['title']:p for p in ps};m={x['from']:x['to'] for x in mv};o={}
        for n in b:
            x=n
            for _ in range(3):x=m.get(x,x)
            if x in t:o[n]=t[x]
        return o
    with ThreadPoolExecutor(3) as e:
        for o in e.map(batch,[names[i:i+50] for i in range(0,len(names),50)]):P|=o
    left=[]
    for k,n,p,r in I:
        g=P.get(full(n));c=(g or {}).get('coordinates')
        if k[0]!='c' and g and g.get('pageimage') and c and D(p,(c[0]['lat'],c[0]['lon']))<r:res[k]=[g['pageimage'],g['title'],round(D(p,(c[0]['lat'],c[0]['lon'])))]
        elif k[0]!='a':left.append((k,n,p,r))
    print('題名で',len(res),'残り',len(left),flush=True)
    def near(x):
        k,n,p,r=x
        ps,_=pages(0,generator='geosearch',ggscoord=f'{p[0]}|{p[1]}',ggsradius=min(r,1500),ggslimit=25)
        best=None;a=N(n)
        for g in ps:
            t=N(g['title']);c=g.get('coordinates')
            if not g.get('pageimage') or not c or len(t)<3:continue
            if k[0]=='c':ok=t in a or (len(a)>=4 and a in t)
            else:ok=t==a or (len(a)>=3 and (t.startswith(a) or t.endswith(a) or (len(t)>=3 and (a.startswith(t) or a.endswith(t)))))
            if ok and re.search('駅$|停留所$|交差点$|市$|区$|町$|村$|丁目$',g['title']) and not re.search('道の駅',g['title']):ok=False
            d=D(p,(c[0]['lat'],c[0]['lon']))
            if ok and (best is None or (-len(t),d)<best[0]):best=((-len(t),d),[g['pageimage'],g['title'],round(d)])
        return k,best and best[1]
    t=time.time()
    with ThreadPoolExecutor(4) as e:
        for i,(k,b) in enumerate(e.map(near,left)):
            if b:res[k]=b
            if i%200==0:print(i,len(res),round(time.time()-t),flush=True)
    json.dump(res,open(TMP+'/found.json','w'),ensure_ascii=False);print({c:sum(k[0]==c for k in res) for c in 'sac'})
def info():
    F=json.load(open(TMP+'/found.json'));files=sorted({v[0] for v in F.values()});M={}
    strip=lambda s:re.sub(r'\s+',' ',html.unescape(re.sub('<[^>]+>','',s or ''))).strip()
    def go(b):
        d=api('commons.wikimedia.org',titles='|'.join('File:'+x for x in b),prop='imageinfo',iiprop='url|extmetadata|mime|size',iiurlwidth=640,iiextmetadatafilter='Artist|LicenseShortName|LicenseUrl|Credit|Categories|Restrictions')
        return {p['title'][5:]:p['imageinfo'][0] for p in d.get('query',{}).get('pages',[]) if p.get('imageinfo')}
    with ThreadPoolExecutor(3) as e:
        for o in e.map(go,[files[i:i+50] for i in range(0,len(files),50)]):M|=o
    json.dump(M,open(TMP+'/info.json','w'),ensure_ascii=False);print(len(files),len(M))
def titles():
    """名前が英語などで照合できない充電場所は、施設の記事名を tools/photo_titles.json に書いておく（位置も500m以内か確かめる）"""
    T=json.load(open('tools/photo_titles.json'));S={s['id']:s['coordinate'] for s in json.load(open('stations.json'))};v=sorted(set(T.values()));t={}
    for i in range(0,len(v),45):t|={p['title']:p for p in pages(0,titles='|'.join(v[i:i+45]))[0]}
    res={}
    for k,n in T.items():
        p=t.get(n) or {};c=p.get('coordinates');d=D((S[k]['latitude'],S[k]['longitude']),(c[0]['lat'],c[0]['lon'])) if c else 0
        if p.get('pageimage') and d<500:res['c|'+k]=[p['pageimage'],n,round(d)]
        else:print('なし',k,n,round(d))
    json.dump(res,open(TMP+'/found2.json','w'),ensure_ascii=False)
    f=sorted({v[0] for v in res.values()});M={}
    for i in range(0,len(f),50):
        d=api('commons.wikimedia.org',titles='|'.join('File:'+x for x in f[i:i+50]),prop='imageinfo',iiprop='url|extmetadata|mime|size',iiextmetadatafilter='Artist|LicenseShortName|LicenseUrl|Credit')
        M|={p['title'][5:]:p['imageinfo'][0] for p in d.get('query',{}).get('pages',[]) if p.get('imageinfo')}
    json.dump(M,open(TMP+'/info2.json','w'),ensure_ascii=False);print(len(res),len(f),len(M))
# 別の場所の写真・図・ロゴを除く
NGT=re.compile('駅$|駅 |停留|郵便局|シアター|鉄道|線$|ホテル|旅館|小学校|中学校|高等学校|大学|病院|日産|トヨタ|会社|\\(曖昧|競技場')
NGF=re.compile(r'\.(svg|webp|gif|tiff?)$|logo|[_ ]map|map[_ ]|地図|location|locator|aerial_photo|位置|路線|標識|エンブレム|ロゴ',re.I)
BAD={'s|'+x for x in '錦帯橋 天保山マーケットプレース 高円寺 佐賀県立博物館 河口湖美術館 祐徳博物館 大宮公園小動物園 明治神宮ミュージアム 築地場外市場 富士山 赤穂温泉'.split()}|{'s|フォレスト テラス 明治神宮'}
BADT={'奈良県','勧修寺','与次郎','佐賀県'}
def pack():
    F=json.load(open(TMP+'/found.json'));M=json.load(open(TMP+'/info.json'));out={};named=set()
    if os.path.exists(TMP+'/found2.json'):x=json.load(open(TMP+'/found2.json'));named=set(x);F|=x;M|=json.load(open(TMP+'/info2.json'))
    st=lambda s:re.sub(r'\s+',' ',html.unescape(re.sub('<[^>]+>','',s or ''))).strip()
    have={k for k,*_ in items()}
    for k,(f,t,d) in F.items():
        m=M.get(f.replace('_',' '))
        if not m or k not in have or k in BAD or t in BADT or NGF.search(f) or (k not in named and NGT.search(t) and '道の駅' not in t and not NGT.search(k)) or m['mime'] not in('image/jpeg','image/png'):continue
        u=urllib.parse.unquote(m['url'].split('?')[0]);p=u.split('/commons/')[1].split('/',1)[1];e=m['extmetadata']
        a=st(e.get('Artist',{}).get('value'));a='' if a.lower() in('own work','unknown','unknown author') else a;l=e['LicenseShortName']['value']
        out[k]=[p,a[:60],l]+([1] if m['width']<=960 else [])
    # SA・PAの中の充電場所には、そのSA・PAの写真を使う
    A=[(D_[2],D_[3],out[k]) for D_ in json.load(open('highway.json'))['sapa'] if (k:=f'a|{D_[0]}|{D_[2]}') in out]
    for s in json.load(open('stations.json')):
        k='c|'+s['id'];c=(s['coordinate']['latitude'],s['coordinate']['longitude']);near=min(A,key=lambda a:D(c,a[:2]))
        if k not in out and D(c,near[:2])<200:out[k]=near[2]
    open('photos.json','w').write('{\n'+',\n'.join(json.dumps(k,ensure_ascii=False)+':'+json.dumps(v,ensure_ascii=False,separators=(',',':')) for k,v in sorted(out.items()))+'\n}\n')
    print(len(out),{c:sum(k[0]==c for k in out) for c in 'sac'},'作者不明',sum(not v[1] for v in out.values()))
if __name__=='__main__':{'find':find,'info':info,'titles':titles,'pack':pack}[sys.argv[1]]()
