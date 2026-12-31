# 充電マップ（Web版）

ビルド不要の静的サイト。フォルダーの中身をそのまま HTTPS の Web サーバー（GitHub Pages など）に置くと動く。
現在地は HTTPS でないと使えないため、index.html を直接開いても動かない。

- 地図: OpenFreeMap / OpenMapTiles / OpenStreetMap（登録不要）
- スポット: `stations.json`（2026年12月27日時点）
  - supercharge.info、ev-charger.jp
  - 50kW以上のCHAdeMO（関西2府4県）: 出典 株式会社e-Mobility Power ウェブサイト（[充電スポット一覧](https://www.evcharger.e-mobipower.co.jp/ia-eweb/em/charger_spot_list/)）を加工。
    データを使う場合は同ページの利用規約に従うこと。`tools/build_emp.py` で更新
    - 一覧に緯度経度はないため、国土地理院の住所検索と `tools/positions.json`（[Overture Maps](https://overturemaps.org) などで確認した座標）で補っている
  - 50kW以上のCHAdeMO（関西以外）: [Open Charge Map](https://openchargemap.org) contributors, CC BY 4.0。`tools/build_chademo.py` で抽出。掲載は一部のみ
- 観光名所: `spots.json`（約600か所）。Overture Maps / © OpenStreetMap contributors（ODbL 1.0。`spots.json` も同じ）から `tools/build_spots.py` で作る
  - 地図データで名前が多くの言語で登録されている施設を「知られている名所」とみなし、とくに多いものと世界遺産を「おすすめ」にした。抜けていた関西の名所45か所は `tools/spots_extra.json` で補った（位置は国土地理院の地名検索と地図データで確認）
  - 元データは、Overture の base（infrastructure, land, land_use, water）の `wikidata` がある地物と、buildings の名前が4言語以上ある建物
- 飲食店: 近くの店は Google マップと食べログ（Google 検索経由）へのリンク。「食べログ3.7以上」は `shops.json`（関西99軒、手作業の一覧で自動更新なし）
  - 点数・営業時間・定休日・駐車場は2026年12月に Web 検索の結果から書き写したもの。店や食べログのページでは確かめていない。3.7以上の全店ではない
  - 位置は Overture Maps の places と国土地理院の住所検索から。「喜一」（芦屋）は同名の店が2つあり特定できないので除いた
- 駐車料金: `tools/build_parking.py`。充電会社の記載、supercharge.info の駐車区分、SA・PA・道の駅（無料）、充電器が敷地内にある駐車場の料金の有無（Overture Maps / © OpenStreetMap contributors, ODbL 1.0）の順に採用。わからないスポットは「情報なし」と表示する
- RVパーク: `rvparks.json`（152件。公式の発表は2026年11月末で全国769件なので一部だけ。自動更新なし）
  - Overture Maps（infrastructure・land_use は © OpenStreetMap contributors、ODbL。places も使用）で名前に「RVパーク」を含むものと、関西は Web 検索で住所が分かったもの（位置は国土地理院の住所検索と places で確認。番地まで決まらないものは除いた）
  - 公式サイト（rv-park.jp）は利用規約で2次利用・複製を禁じているため、一覧は取り込まずリンクだけにしている
- スタバ ドライブスルー: `starbucks.json`（関西64件）。Web 検索で調べた一部のお店で、自動更新なし。位置は Overture Maps places と国土地理院の住所検索
  - ドライブスルーの有無は公式の店舗ページの検索結果や紹介記事で確認できたものだけ。場所の分からなかった泉大津店・和歌山昭和通り店などは入れていない
- 温泉: `onsen.json`（81件）。大阪の46件と、極楽湯グループの株主優待券が使える店（全国37店。うち茨木店・堺泉北店は大阪の46件と同じ店）。優待の可否は[公式の店舗一覧](https://www.gokurakuyu.ne.jp/tempo/)の「優待」マーク、枚数は[株主優待制度](https://www.gokurakuyu-holdings.co.jp/ir/shareholders.html)（2026年11月16日現在）で確認。大阪の46件は、[ジョルダン温泉特集の大阪府のページ](https://sp.jorudan.co.jp/onsen/osaka/)に載っている施設。同サイトは内容の転載を禁じているため、紹介文・評価・営業時間は写さず、案内ページへのリンクにしている。位置は Overture Maps places と国土地理院の住所検索
- コインパーキング: `coin_parking.json`（関西の約6,800件。表示したときだけ読み込む）。Overture Maps の infrastructure（© OpenStreetMap contributors、ODbL）で有料かコインパーキングの会社のものと、places で会社名の付いたもの。月極・関係者用・自転車用・予約制は除く。料金はほとんど載っていない。タイムズは公式サイトの市・区のページと名前での検索へのリンクを付ける（公式サイトは自動アクセスを断っていて、情報の流用も認めていないため、料金は取り込まない）。市区町村番号は [geolonia/japanese-addresses](https://github.com/geolonia/japanese-addresses)（CC BY 4.0）から。作り方は `tools/build_coin_parking.py`
- 台数は設置数。いまの空き状況を配信している公開データはないため表示していない
- SA・PAと高速入口: `highway.json`。[Overture Maps](https://overturemaps.org) 2026-12-16.0 / © OpenStreetMap contributors（ODbL 1.0）を加工。`highway.json` も ODbL 1.0 で提供する
  - 入口は、一般道から高速の本線まで一方通行をたどって求めた位置（SA・PA内の合流路は除く）。地図上の接続点から名前を確認できないものは「〇〇付近の入口」と表示する
  - 作り直し方: リポジトリの直下で `mkdir osm` のあと `tools/highway/1_download.py seg`・`inf`・`roads`、`1b_touch.py tools/highway/1_download.py`、`2_entrances.py`、`3_names.py` の順に実行（要 pyarrow, shapely）
- 目的地検索: 国土地理院の住所検索
- 経路: FOSSGIS が運営する Valhalla の公開サーバー（渋滞は含まない。大量アクセスは不可）
- 比べる経路: 高速優先、別ルート、一般道優先、大通り＋高速（高速を使い、一般道では細い道と曲がる回数を減らす）、大通り優先（曲がる回数と細い道を減らす。無料の道が中心）、安い高速、1つの会社の高速だけ。
  後の2つは、ボタンを押したときだけ探す。料金を控えめにした経路と、ほかの会社の区間を避けた経路を候補にして、計算した料金で選ぶ。全国の全経路を調べるわけではないため、最安の保証はない
- 画面: 表示の切り替えと絞り込みは「表示・絞り込み」にまとめた。幅760px以上では左のパネルを左端にしまえ、場所をタッチすると一時的に出る
- お気に入り: カードの ☆ で追加・削除、「★ お気に入り」で一覧。端末の localStorage（`chargeMapFavs`）だけに保存し、サーバーには送らない
- 続きから再開: 目的地・経由地・経路・絞り込み・地図の位置を端末内（localStorage）に24時間残す
- 道の色: 高速は緑、それ以外の有料道路（ドライブウェイなど）は青。有料道路の名前は `toll_names.json`（`tools/build_toll.py` で OpenFreeMap の有料の印から作成。© OpenMapTiles © OpenStreetMap contributors）
- 電車: `rail.json`（路線と駅。`tools/build_rail.py` で Overture Maps から作成。「電車」を押したときだけ読み込む。時刻表・運行情報・乗換案内はない）
- 写真: `photos.json`（`tools/build_photos.py` で作成。日本語版ウィキペディアの代表写真のうち自由に使えるもの。撮影者とライセンスを表示）。充電場所は充電器ではなく施設の写真で、名前で照合できないものの記事名は `tools/photo_titles.json`、SA・PA内のものはそのSA・PAの写真を使う
- 経由地: 場所のカードの「経由地に追加」で8か所まで。充電スポットは充電時間（10〜40分）を選べ、到着時刻に足す。目的地は別の場所を見ても残る。選んだ順に通る（並べ替え可）。経由地があるときは「別ルート」は出ない
- 高速料金: ETC・普通車・割引なしの概算（`toll.js`）。経路が通る道路名を Valhalla で調べ、NEXCO・阪神高速・首都高・本四高速などの公開資料の計算式を当てはめる。
  名古屋高速、播但連絡道路、東京湾アクアラインなど、式を用意していない道路は「計算対象外」と表示する
- 営業時間: 出典ごとに違う表記を `hours.js` で読み取る。記載のないスポットは隠さず「営業時間の情報なし」と表示する
