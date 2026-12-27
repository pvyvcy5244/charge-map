"""電車の路線と駅（rail.json）を作る。
使い方: python -I tools/build_rail.py <rail.parquet> <infrastructure.parquet> <出力先 rail.json>
元データ: Overture Maps の transportation/segment（subtype=rail）と base/infrastructure（駅）。必要: pyarrow, shapely
"""
import sys,re,json,math,collections,unicodedata
import pyarrow.parquet as pq,shapely,shapely.wkb
from shapely.ops import linemerge,unary_union
from shapely.geometry import LineString,Point
from shapely.strtree import STRtree
KX,KY=91000,111000 # 度→およそのメートル（北緯35度あたり）
def jp(a,o): return (a<28 and 126.5<o<129) or (a<34.5 and o>129.5) or (o>=130.8+max(0,(a-36.5))*1.2 and a<=41.6) or (41.3<a<45.56 and o>139.3)
mid=lambda b:((b['ymin']+b['ymax'])/2,(b['xmin']+b['xmax'])/2)
JA=re.compile('[぀-ヿ一-鿿]')
# 元データで外国語名になっている区間を日本語名に直す（上から順に照合）
FOREIGN=[(re.compile(a,re.I),b) for a,b in [('Nishi','')]+[tuple(x.split('=')) for x in '''Tōhoku-Hauptlinie=JR東北本線
توكايدو=東海道本線
San.?in Main=JR山陰線
Kintetsu Nagoya=近畿日本鉄道名古屋線
Nippō=JR日豊線
San.?yō.Shinkansen=山陽新幹線
Keihin-Tōhoku=京浜東北線
San.?yō.(Haupt|Main)=JR山陽本線
Ōu Main=JR奥羽本線
Meitetsu Nagoya=名古屋鉄道名古屋本線
JR Muroran=JR室蘭線
Metro Namboku=東京メトロ南北線
Joban=常磐線
Kishin=JR姫新線
Keisei Matsudo=京成松戸線
Inbi=JR因美線
JR Yokohama=JR横浜線
Akita Shin=秋田新幹線
사쿠라도리=名古屋市営地下鉄桜通線
Hakubi=JR伯備線
New Shuttle=埼玉新都市交通伊奈線
Yamanote=山手線
Shin.?etsu-honsen=信越本線
Línea Verde=横浜市営地下鉄グリーンライン
Kotoden Kotohira=高松琴平電気鉄道琴平線
Miyafuku=京都丹後鉄道宮福線
JR Nagasaki=JR長崎線
Takarazuka=阪急電鉄宝塚線
Sekihoku=JR石北線
Nambu=JR南武線
Kyūdai=JR久大線
Sagami=JR相模線
Yumesaki=JRゆめ咲線
Maizuru=JR舞鶴線
Keikyū=京浜急行電鉄本線
Keio Line=京王電鉄京王線
Hokuso=北総線
Isesaki=東武伊勢崎線
Kūkō=福岡市地下鉄空港線
Hakushin=JR白新線
Osaka-Ring=大阪環状線
Gotemba=御殿場線
Kagoshima Main=JR鹿児島本線
Hakodate Line=JR函館線
호쿠리쿠=北陸新幹線
Takasaki=JR高崎線
Iwate Galaxy=いわて銀河鉄道線
타카야마=高山本線
JR Yamada=JR山田線
Dosan=JR土讃線
Monorail \\(Gontan|Parked=廃'''.split('\n')]][1:]
def title(n):
    if not n:return ''
    c=dict(n.get('common') or []);t=c.get('ja') or n.get('primary') or ''
    t=re.sub(r'\s+',' ',unicodedata.normalize('NFKC',t)).strip()
    return t if JA.search(t) else next((b for a,b in FOREIGN if a.search(t)),t)
OFF=re.compile('貨物|専用|引込|跡|廃|旧線|実験|未成|鉱|信号|トロッコ列車|保存|おとぎ|子ども|こども|子供|汽車|ゴーカート|ずい道|橋梁|森林|軌道線路|連絡線|回送|車庫|車両|工場|基地|入出庫|留置|側線|構内|なにわ筋|阪急新大阪|北方|梅田貨物|リニア中央|中央新幹線|臨港線|砂防|スロープカー|ミニ|パーク|SL|未開業|計画|予定')
PRIV=re.compile('ほくほく|わたらせ|ひすい|はねうま|北しなの|近鉄|近畿日本|阪急|阪神|京阪|南海|名鉄|名古屋鉄道|西鉄|西日本鉄道|東武|西武|京成|京王|小田急|東急|京急|京浜急行|相鉄|相模|山陽電|神戸電|能勢|北大阪|叡山|京福|嵐電|鉄道|電鉄|電車|電気軌道|交通|軌道|市電|鐵|モノレール|ケーブル|ライナー|急行|高速|泉北|いすみ|ひたち|えちご|あいの風|ハピライン|しなの|IR|IGR|青い森|道南|つくば|りんかい|ゆりかもめ|みなとみらい|ニュートラム|臨海|智頭|ひばり|ことでん|琴電|伊予|アルピコ|北総|東葉|埼玉|新京成|芝山|流鉄|舎人|シャトル|あおなみ|琴平線|長尾線|志度線|貴志川|郡中|高浜線|横河原|桟橋|石山坂本|京津|妙見|日生|城北線|東部丘陵|スカイレール|桜島線路')
def kind(n,cls):
    if '新幹線' in re.sub(r'\(.*?\)','',n) or 'Shinkansen' in n:return 0
    if 'JR' in n:return 1
    if '近畿日本' in n:return 3
    if cls=='subway' or re.search('地下鉄|メトロ|Metro|市営\\d号線|市交通局|都営',n):return 2
    if cls!='standard_gauge' or PRIV.search(n) or not JA.search(n):return 3
    return 1
fl=lambda x:{v for z in x['rail_flags'] or [] for v in z.get('values') or []}
groups=collections.defaultdict(list)
for x in pq.read_table(sys.argv[1]).to_pylist():
    n=title(x['names']);f=fl(x)
    if not jp(*mid(x['bbox'])) or not n or OFF.search(n) or f&{'is_abandoned','is_disused','is_under_construction'} or ('is_freight' in f and 'is_passenger' not in f):continue
    if x['class']=='unknown' and 'is_passenger' not in f:continue
    g=shapely.wkb.loads(x['geometry'])
    groups[(kind(n,x['class']),n)].append(LineString([(a[0]*KX,a[1]*KY) for a in g.coords]))
def parts(g):return [p for p in getattr(g,'geoms',[g]) if p.geom_type=='LineString' and p.length>1]
kept=collections.defaultdict(list) # 種類ごとに、並走する上下線を1本にまとめる
for k in range(4):
    raw=[(n,p) for (kk,n),ls in groups.items() if kk==k for p in parts(linemerge(unary_union(ls)) if len(ls)>1 else ls[0])]
    raw.sort(key=lambda z:-z[1].length)
    simp=[p.simplify(9) for _,p in raw];bufs=[p.buffer(28,quad_segs=2) for p in simp];tree=STRtree(simp)
    for i,(n,p) in enumerate(raw):
        near=[bufs[j] for j in tree.query(p,predicate='dwithin',distance=28) if j<i]
        rest=p.difference(unary_union(near)) if near else p
        for q in parts(linemerge(rest) if rest.geom_type=='MultiLineString' else rest):
            if q.length>(150 if near else 60):kept[(k,n)].append(q.simplify(9))
def enc(pts):
    out='';py=px=0
    for x,y in pts:
        a,o=round(y/KY*1e5),round(x/KX*1e5)
        for v in (a-py,o-px):
            v=~(v<<1) if v<0 else v<<1
            while v>=32:out+=chr((32|(v&31))+63);v>>=5
            out+=chr(v+63)
        py,px=a,o
    return out
lines=[(k,n,q) for (k,n),v in kept.items() for q in v]
tree=STRtree([q for *_,q in lines])
# 駅: 路線の近くにあるものだけ。同じ名前で近いものは1つにまとめる
raw=[]
for x in pq.read_table(sys.argv[2]).to_pylist():
    if x['class'] not in('railway_station','subway_station','railway_halt') or not jp(*mid(x['bbox'])):continue
    n=re.sub('駅$','',re.sub(r'\s*[(（].*?[)）]$','',title(x['names'])));t=dict(x['source_tags'] or [])
    if not JA.search(n) or re.search('信号|貨物|操車|跡|廃',n) or any(k.startswith(('abandoned','disused','razed')) for k in t) or t.get('usage')=='tourism':continue
    a,o=mid(x['bbox']);raw.append((n,a,o,t.get('railway:station_category','')))
sts=collections.defaultdict(list)
for n,a,o,c in raw:
    p=Point(o*KX,a*KY);near={lines[i][:2] for i in tree.query(p,predicate='dwithin',distance=130)}
    if not near:continue
    for s in sts[n]:
        if math.hypot((s['p'][0]-p.x),(s['p'][1]-p.y))<500:s['l']|=near;break
    else:sts[n].append(dict(p=(p.x,p.y),a=a,o=o,l=near))
def short(n):return re.sub(r'\s*\((?!.*線).*?\)','',n)
stations=[[n,round(s['a'],5),round(s['o'],5),[short(m) for k,m in sorted(s['l']) if JA.search(m)]] for n,v in sts.items() for s in v]
stations.sort(key=lambda s:(-s[1],s[2]))
L=[[k,n if JA.search(n) else '',[enc(q.coords) for q in v]] for (k,n),v in sorted(kept.items())]
if len(sys.argv)>4:print('外国語名',sorted(((n,k,round(sum(q.length for q in v)/1000,1)) for (k,n),v in kept.items() if not JA.search(n)),key=lambda z:-z[2])[:90])
json.dump({'lines':L,'stations':stations},open(sys.argv[3],'w'),ensure_ascii=False,separators=(',',':'))
print('線',len(L),'駅',len(stations),[round(sum(q.length for (k,_),v in kept.items() if k==i for q in v)/1000) for i in range(4)],'km')
if len(sys.argv)>4:
    for i in range(4):print(i,sorted(((n,round(sum(q.length for q in v)/1000,1)) for (k,n),v in kept.items() if k==i),key=lambda z:-z[1])[:int(sys.argv[4])])
