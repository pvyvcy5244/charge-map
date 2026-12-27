"""観光名所（spots.json）を作る。osm/ の元データの取り方は README を参照。"""
import pyarrow.parquet as pq,re,json,math,collections,unicodedata
dist=lambda a,b:math.hypot(a[0]-b[0],(a[1]-b[1])*math.cos(math.radians(a[0])))*111200
G={'religious':'寺社','park':'公園・庭園','garden':'公園・庭園','theme_park':'テーマパーク','zoo':'動物園・水族館','aquarium':'動物園・水族館','viewpoint':'展望・景色','beach':'海・海岸','cape':'海・海岸','waterfall':'滝','cave_entrance':'洞窟','lake':'湖','hot_spring':'温泉','volcano':'山','peak':'山','geyser':'自然','dam':'ダム'}
B={'temple':'寺社','shrine':'寺社','monastery':'寺社','church':'教会','cathedral':'教会','museum':'美術館・博物館','castle':'城','aquarium':'動物園・水族館'}
NG=re.compile('学校|学園|大学|病院|幼稚園|保育|駅$|霊園|墓地|墓苑|ホテル|学会|本部$|自衛隊|駐屯|基地|競馬|球場|スタジアム|アリーナ|ドーム|競技場|体育館|市役所|区役所|町役場|村役場|県庁|府庁|都庁|警察|消防|裁判所|合同庁舎|省$|本店$|本社|銀行|運動公園|緑地$|ビル$|タワービル|マンション|大使館|領事館|放送|新聞|空港|ターミナル|発電|センター$|ホール$|研究所|図書館|郵便局|医院|御用地|ハンカ湖|晩浦|代々木タワー|テレビタワー|慰霊|避難|バームクーヘン|フライングカーペット|アメリカンウォーターフロント|会館$|ホグワーツ|出張所|安城教会|廃止|信号所|ゾーン|小天守|児童|ちびっこ|こども(?!の国)|ふれあい|展示室|道の駅|古墳$|ゴルフ|住宅$|駐車|入口|^天満宮$')
T={'attraction':'観光名所','museum':'美術館・博物館','theme_park':'テーマパーク','zoo':'動物園・水族館','aquarium':'動物園・水族館','viewpoint':'展望・景色','gallery':'美術館・博物館'}
def ja(n):
    c=dict(n.get('common') or []);s=c.get('ja') or n.get('primary') or '';s=unicodedata.normalize('NFKC',s).split(';')[0].strip()
    return s if re.search('[ぁ-んァ-ヶ一-龠]',s) and not re.search('[가-힣А-я]',s) else ''
out=[]
def add(x,bld):
    n=x['names'] or {};s=ja(n);L=len(n.get('common') or [])
    b=x['bbox'];p=((b['ymin']+b['ymax'])/2,(b['xmin']+b['xmax'])/2)
    if not s or NG.search(s) or (p[1]<129.65 and p[0]>33.3 and not re.search('対馬|壱岐',s)) or p[1]<122.9 or (p[0]>45.6) or (p[1]>145.9) or (p[0]>43.4 and p[1]>145.4): return
    d=dict(x.get('source_tags') or []);g=T.get(d.get('tourism'));c=x['class'];her=d.get('heritage')=='1'
    if d.get('historic')=='castle' or re.search('城(跡|址|天守|天守閣)?$',s) and c in('park','castle','attraction',None,'religious','military'): g='城'
    if bld:
        g=B.get(c) or ('城' if re.search('城$|天守',s) else '動物園・水族館' if re.search('水族館|海遊館',s) else '美術館・博物館' if re.search('博物館|美術館|記念館|資料館|ミュージアム',s) else 'タワー' if re.search('タワー$|塔$|閣$',s) else None)
        if g in(None,'寺社'): g='寺社' if re.search('..寺$|.神宮$|大社$|..神社$|八幡宮$|天満宮$|大仏殿|鳳凰堂',s) else None
        if s in('五重塔','三重塔'): g=None
        need=4 if g in('美術館・博物館','動物園・水族館','城') else 5
    else:
        need={'peak':9,'volcano':6,'park':7,'lake':6,'dam':9,'religious':4,'beach':3,'waterfall':3,'cape':5,'garden':3,'viewpoint':4,'cave_entrance':3,'hot_spring':3}.get(c,4)
        g=g or G.get(c)
        if d.get('tourism') in T: need=min(need,3)
        need-=2 if c in('park','garden','viewpoint','waterfall','beach','cave_entrance','hot_spring','theme_park','zoo','aquarium') or d.get('tourism') in T else 1 if c in('lake','peak','volcano') else 0
        need=max(need,2)
    if not g or (L<need and not her): return
    out.append([s,g,p,L+(4 if her else 0),her])
for o in('infrastructure','land','land_use','water'):
    for x in pq.read_table(f'osm/spot_{o}.parquet').to_pylist(): add(x,False)
for i in(0,1):
    for x in pq.read_table(f'osm/bld_{i}.parquet').to_pylist(): add(x,True)
out.sort(key=lambda x:-x[3]);res=[]
key=lambda s:re.sub(r'(本殿|本堂|大天守|天守閣|天守|公園|跡|\(.*\)|・.*|\s)','',s)
for x in out:
    r=30000 if x[1] in('山','湖') else 1200
    if any(dist(x[2],y[2])<r and (key(x[0])==key(y[0]) or (dist(x[2],y[2])<350 and (key(y[0]) in x[0] or key(x[0]) in y[0]))) for y in res): continue
    res.append(x)
if __name__=='__main__':
    print(len(res),collections.Counter(x[1] for x in res),'おすすめ',sum(x[3]>=9 for x in res))
    K=[x for x in res if 33.4<x[2][0]<35.8 and 134.2<x[2][1]<136.5];print('関西',len(K));print([f'{x[0]}/{x[1]}{x[3]}' for x in K])
    print([f'{x[0]}/{x[1]}{x[3]}' for x in res if x not in K][:130])
json.dump(res,open('osm/spots.json','w'),ensure_ascii=False)
# 補う名所と合わせて書き出す: [名前, 種類, 緯度, 経度, 2=おすすめ/1=観光名所, 世界遺産なら1]
HERITAGE=set('元興寺 青岸渡寺 延暦寺 二条城 唐招提寺 薬師寺 天龍寺 金剛峯寺 下鴨神社 上賀茂神社 仁和寺 龍安寺 醍醐寺 東寺 平等院 興福寺 春日大社 平城宮跡 法隆寺 日光東照宮 白川郷 中尊寺 石見銀山 松下村塾 大浦天主堂 仙巌園 富岡製糸場 熊野本宮大社 熊野速玉大社 熊野那智大社 吉野山 金峯山寺 三保松原 忍野八海'.split())
extra=json.load(open('tools/spots_extra.json'));rows=[]
for n,g,a,b in extra: rows.append([n,g,round(a,4),round(b,4),2,int(n in HERITAGE)])
near=lambda x:[e for e in extra if (d:=dist(x[2],(e[2],e[3])))<(8000 if x[1] in('山','湖') else 1500) and (key(e[0])[:3] in x[0] or key(x[0])[:3] in e[0]) or d<120 or d<400 and x[1]==e[1]=='城']
for s,g,p,L,her in res:
    if not near((s,g,p)): rows.append([s,g,round(p[0],4),round(p[1],4),2 if L>=9 or her else 1,int(her or s=='姫路城')])
rows.sort(key=lambda r:(-r[4],-r[2]))
open('spots.json','w').write('[\n'+',\n'.join(json.dumps(r,ensure_ascii=False,separators=(',',':')) for r in rows)+'\n]\n')
print(len(rows),collections.Counter(r[4] for r in rows),[r[0] for r in rows if r[5]]);print([r[0] for r in rows if r[4]==1][::4])
