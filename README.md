# 充電マップ（Web版）

ビルド不要の静的サイト。フォルダーの中身をそのまま HTTPS の Web サーバー（GitHub Pages など）に置くと動く。
現在地は HTTPS でないと使えないため、index.html を直接開いても動かない。

- 地図: OpenFreeMap / OpenMapTiles / OpenStreetMap（登録不要）
- スポット: `stations.json`（2026年12月27日時点）
  - supercharge.info、ev-charger.jp
  - 50kW以上のCHAdeMO: [Open Charge Map](https://openchargemap.org) contributors, CC BY 4.0。`tools/build_chademo.py` で抽出。掲載は一部のみ
- 目的地検索: 国土地理院の住所検索
- 経路: FOSSGIS が運営する Valhalla の公開サーバー（渋滞は含まない。大量アクセスは不可）
