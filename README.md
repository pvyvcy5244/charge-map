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
- 目的地検索: 国土地理院の住所検索
- 経路: FOSSGIS が運営する Valhalla の公開サーバー（渋滞は含まない。大量アクセスは不可）
