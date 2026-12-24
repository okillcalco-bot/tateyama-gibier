# 商品情報基盤（商品マスター）設計案（2026-12-13）

目的: 一度登録した商品情報を、在庫管理・EC（BASE）・ホームページ・SNS・営業資料・AI検索／AIエージェントで共通に使う。
この文書は **案**。広告・決済の契約、実際の商品ページの変更はしていない。在庫DBとBASEは読むだけで確認した。

---

## 1. モデル商品の比較（イノシシ スライス2mm 300g）

依頼は「猪バラのスライス商品」だったが、**バラだけのスライス商品は在庫DBにもBASEにも無い**。いちばん近い小売の「イノシシ スライス2mm 300g」（BASE 商品ID 71877743）で比較した。

| 項目 | 在庫DB（基幹） | BASE 商品ページ | 食い違い・不足 |
|---|---|---|---|
| 商品ID | `products.id`（UUID） | item_id 71877743（`products.base_item_id` に保存） | 対応は取れている |
| SKU | なし | identifier 空 | **SKUが無い** |
| JAN | `app_settings.product_barcodes`（4570203410013） | identifier 空 | BASEに載っていない。表の列でなく設定の中に持っている |
| 獣種・部位・加工方法 | 商品名の文字だけ。袋は `process_type`＝スライス肉（2mm） | 商品名・説明文の中 | 項目として無い。**部位は混合**（11月以降のスライス2mm 11バッチ: 入力60kg中バラ2.5kg＝4%、ほかスライス用・モモ・ロース・味肉用など） |
| 商品名・説明 | 商品名のみ | 説明文あり（料理・解凍・加熱の注意） | **説明文の正本がBASE**になっている |
| 内容量 | 商品名の「300g」 | 説明文の「300g」 | 項目として無い |
| 単価・税込 | `products.price` 1,500 | 1,500（税込） | 店頭は別価格（例: 委託先で 1,650）。チャネル別の価格の置き場が無い（`retail_outlets.delivery_notes` の文章の中） |
| 販売可能在庫 | `products.stock_qty` **0** ／ センターの袋（`inventory` 状態=在庫・2mm・0.3kg）**150袋** | stock **0** | **在庫が2つの仕組みで別々**。袋の数がECに反映されていない |
| 引当済み在庫 | `inventory.status='引当済'`（0） | なし | — |
| 原材料 | `product_labels` に登録なし | 「猪肉（千葉県館山市産）」 | **BASEの表記が実物と違う**（同時期の原料39頭は館山市・南房総市） |
| アレルゲン | なし（猪肉のみなら対象なし） | 記載なし | — |
| 保存条件 | ラベルに「-18℃以下」 | 「冷凍（－18℃以下）」 | 一致 |
| 期限 | ラベルに消費期限＝加工日＋1年（コードに固定） | 記載なし | 期限の決まりが項目として無い |
| 配送・送料 | `shipping_rates`（ヤマト60サイズ 550〜850円＋クール250円 など） | BASE側の送料設定 | 二重管理 |
| 画像 | なし | 5枚 | **画像の正本がBASE** |
| 調理例・おすすめ | 料理ギャラリー（`dish_posts`）・食べた人の声 | 説明文の中（ぼたん鍋・みそ仕立て） | 項目として無い |
| 正規URL | なし（`base_url` 空） | tateymgibier.base.shop の商品ページ | 公式ホームページの場所が分からない（要確認） |
| 生産地域・加工施設 | 袋→加工バッチ→個体で市まで辿れる・加工は館山ジビエセンター | なし | 製品ごとに計算できるが、出していない |
| トレーサビリティID | 袋の `scan_code`・QR（物語ページ） | なし | ECの1商品＝多数の袋。ロット単位の出し方が要る |
| 更新日時 | `products.updated_at` | modified | — |

### 1.1 比較で見つかった表示の問題（直していない・要判断）

1. **精肉ラベルの産地**: 精肉ラベルの産地は「個体番号がMで始まれば南房総産」で決めているが、個体番号は `TGC-08-M…` の形なので当たらない。`individuals.origin` も959頭すべて空のため、**南房総市の個体のパック845袋（在庫260・出荷済491）が「館山産」と印字**されている（加工ラベル側の `kkOriginOf` は `-M` も見ていて正しい）。
2. **BASEの原材料表記**「千葉県館山市産」は、南房総市の個体が混ざるスライスでは実物と違う。
3. **BASEの税区分**: この商品の `item_tax_type` は 1。BASEの仕様で 1＝標準税率（10%）・2＝軽減税率（8%）なら、食品は 8% のはずなので設定違いの可能性がある（**要確認**・BASEの仕様をまだ確かめていない）。

---

## 2. 不足項目

| 区分 | 不足 |
|---|---|
| 識別 | SKU、JANを表の項目に、チャネルごとの商品ID（BASE・店頭・注文サイト）の対応表 |
| 仕様 | 獣種・部位（単一／混合と比率の扱い）・加工方法・内容量を項目で。名称は**実物の部位構成と一致**させる（混合なのに「バラ」と書かない） |
| 表示 | 原材料・原料原産地（ロットの個体から計算）・アレルゲン・保存・期限ルール・加熱の注意を、ラベルと同じ正本から |
| 価格 | チャネル別価格（BASE・道の駅各店・注文サイトのランク）、税区分 |
| 在庫 | 袋（`inventory`）と棚の数（`products.stock_qty`）をつなぐ「販売可能数」の定義と計算（保留・期限切れ・出荷可否未確認を除く） |
| 物流 | 配送地域・発送条件（冷凍・同梱可否・出荷曜日）をECと共通に |
| 媒体 | 画像・調理例・おすすめ調理法・正規URL・説明文の正本を在庫DB側に |
| 出力 | JSON／CSV／構造化データ（schema.org）の出口、更新日時と版 |

---

## 3. 商品マスター案

### 3.1 正本の割り当て

| 項目 | 正本 | 今の置き場から |
|---|---|---|
| 商品ID・SKU・JAN | **在庫DB `products`** | JANを `app_settings` から列へ移す（設定は互換のため残す） |
| 獣種・部位・加工方法・内容量 | **在庫DB 商品マスター** | 商品名の文字から1回だけ起こし、以後は項目が正 |
| 部位構成・原料原産地・トレーサビリティ | **在庫DB（計算）** | `processing_log` と `individuals.capture_city` から製品・ロットごとに計算。人が書かない |
| 原材料・アレルゲン・保存・期限ルール・加熱の注意 | **在庫DB 食品表示マスター** | `app_settings.product_labels` と料理・レシピの `recipes.label` を1つに。**ラベル・EC・AIは同じ値を出す** |
| 商品名・説明文・調理例・おすすめ | **在庫DB 商品コンテンツ** | BASEの今の説明文を1回取り込み、以後は在庫DBで直してBASEへ送る |
| 画像 | **在庫DB（Supabase Storage）** | BASEの画像を1回取り込み |
| 価格 | **在庫DB チャネル別価格** | `products.price`＝BASE税込、店頭は委託先ごと、注文サイトは既存の `price_master`／`portal_product_prices` |
| 販売可能在庫・引当済 | **在庫DB（計算）** | 袋の在庫から計算し、`base_update_stock` でBASEへ |
| 送料・配送地域 | **在庫DB `shipping_rates`・`shipping_areas`** | BASEの送料設定は当面手で合わせる（BASEのAPIで送料は設定できない前提・要確認） |
| 正規URL | **在庫DB**（チャネル対応表の URL） | BASE・公式HP |
| 更新日時・版 | **在庫DB** | 変更ごとに版を上げ、出力に載せる |

### 3.2 表（追加のみ・既存の表と在庫処理は変えない）

```sql
-- 商品マスター（products を拡張。既存列はそのまま）
alter table products
  add column sku text unique,                 -- 例 TG-INO-SL2-300
  add column jan text unique,                 -- 4570203410013（product_barcodes から移す）
  add column species text,                    -- イノシシ
  add column part_spec text,                  -- 'バラ' / '混合（モモ・ロース・バラ等）'
  add column process_spec text,               -- 'スライス 2mm'
  add column net_g int,                       -- 300
  add column tax_type text default '税込8%',
  add column sales_status text default '販売中' check (sales_status in ('販売中','一時停止','販売終了','準備中')),
  add column content_version int default 1;

-- 食品表示（ラベル・EC・AIで同じ値を使う）
create table product_labels (
  product_id uuid primary key references products(id),
  legal_name text not null,                   -- 名称
  ingredients text not null,                  -- 原材料名（原料原産地は計算値で上書きしない・別列）
  origin_rule text not null default 'from_lot',  -- from_lot＝ロットの個体の市から計算
  allergens text[] not null default '{}',
  storage text not null, expiry_kind text not null check (expiry_kind in ('消費期限','賞味期限')),
  expiry_days int not null, cooking_note text, nutrition jsonb,  -- 生鮮で表示不要なら null
  reviewed_by text, reviewed_at timestamptz, updated_at timestamptz default now());

-- 説明文・画像・調理例
create table product_content (
  product_id uuid primary key references products(id),
  title text, summary text, body text, recommended_cooking text[], cooking_examples jsonb,
  images jsonb,   -- [{url, kind: 'pack'|'cooked'|'label', alt}]
  updated_by text, updated_at timestamptz default now());

-- チャネル対応と価格
create table product_channels (
  product_id uuid references products(id), channel text,   -- base / outlet:<id> / portal / official
  external_id text, url text, price_incl_tax int, is_listed boolean default true,
  last_synced_at timestamptz, primary key (product_id, channel));

-- 販売可能数（計算。保留・期限切れ・出荷可否未確認を含めない）
create view product_availability as
select p.id product_id,
  count(i.*) filter (where i.status='在庫' and i.deleted_at is null /* and 保留でない and 期限内 and 出荷可 */) sellable_packs,
  count(i.*) filter (where i.status='引当済') allocated_packs
from products p left join inventory i on /* 袋→商品の対応（JAN・outlet_scan_map と同じ規則） */ false
group by p.id;
```

- 袋と商品の対応は、道の駅納品で使っている規則（`outlet_scan_map`・JAN）をそのまま使う。新しく作らない。
- 出荷可否（豚熱設計案の `release_decisions`）ができたら、販売可能数は「出荷可」の個体の袋だけを数える。

---

## 4. JSON出力例（AI・ホームページ・営業資料で共通）

値は在庫DBの実値。正本に無いものは **null と `not_provided`**（AIに推測させない）。

```json
{
  "schema_version": "tgc-product/1",
  "product_id": "aacfafa5-1eaa-4d87-b5c2-25a79531f94d",
  "sku": null,
  "gtin13": "4570203410013",
  "name": "イノシシ肉スライス2mm 300g",
  "species": "イノシシ",
  "part": { "kind": "mixed", "label": "部位混合", "composition_basis": "直近の加工バッチの原料（計算値）" },
  "process": "スライス 2mm",
  "net_content": { "value": 300, "unit": "g" },
  "offers": [
    { "channel": "base", "price": 1500, "currency": "JPY", "tax_included": true,
      "url": "https://tateymgibier.base.shop/items/71877743",
      "availability": "OutOfStock", "sellable_qty": 0, "as_of": "2026-12-13T23:00:00+09:00" }
  ],
  "food_label": {
    "legal_name": null,
    "ingredients": "猪肉",
    "origin": { "value": "千葉県（館山市・南房総市）", "source": "computed_from_lot" },
    "allergens": [],
    "storage": "冷凍（-18℃以下）",
    "expiry": { "kind": "消費期限", "rule": "加工日から1年" },
    "cooking_note": "生食不可。中心部を75℃で1分以上加熱",
    "nutrition": null,
    "status": "not_reviewed"
  },
  "shipping": { "temperature": "冷凍", "carriers": ["ヤマト運輸"], "rate_table": "shipping_rates", "regions": "国内" },
  "production": { "region": "千葉県 房総半島南部", "facility": "館山ジビエセンター（合同会社アルコ）" },
  "traceability": { "unit": "pack", "lookup": "https://tateyama-gibier.vercel.app/s.html?c={8桁の袋番号}" },
  "cooking": { "recommended": ["ぼたん鍋", "すき焼き風の煮物"], "source": "product_content" },
  "images": [],
  "updated_at": "2026-12-13T23:00:00+09:00",
  "not_provided": ["sku", "legal_name", "images"]
}
```

- **schema.org（ホームページの JSON-LD）**: `Product`（gtin13・name・brand）＋`Offer`（price・priceCurrency・availability・url）。食品表示は schema.org で表せない項目が多いので、上の JSON をそのまま `/products.json` と各商品の JSON で公開し、JSON-LD は最小限にする。
- **CSV**: 同じ項目を1行1商品で（営業資料・委託先への商品一覧）。
- **AI向け**: `/products.json`・各商品 JSON・JSON-LD・説明ページ（`llms.txt` 相当）。食品表示は `status: reviewed` のものだけ出し、未確認は `not_reviewed` と明記。

---

## 5. 更新フロー

```
業務アプリ「商品マスター」画面で編集（食品表示は責任者の確認ボタン → reviewed）
   │  保存 = 版を上げる（product_* の updated_at・content_version）
   ├─▶ ラベル印刷（精肉・加工・裏ラベル）… 同じ食品表示マスターを読む
   ├─▶ BASE … 在庫数は自動（base_update_stock・既存）。説明文・価格は「BASEへ反映」ボタンで送る（BASEの商品更新APIの権限が要る・要確認）
   ├─▶ 注文サイト … 既存の portal_* をそのまま
   ├─▶ ホームページ・AI … /products.json を毎回DBから作る（キャッシュ数分）
   └─▶ SNS・営業資料 … JSON/CSV から自動で文面・一覧を作る（人が確認して出す）
在庫の変化（精肉・加工・出荷・納品）→ 販売可能数を再計算 → BASE在庫へ
```

- 正本以外（BASEの管理画面など）で直した値は、次の同期で在庫DBの値に戻る。だから**直す場所は在庫DBだけ**と決める。
- 食品表示は確認済み（reviewed）でないと外へ出さない。

---

## 6. 実装コスト（目安・1人で作業した場合）

| 段階 | 内容 | 作業量 | 承認が要るもの |
|---|---|---|---|
| 0 | 表示の問題の修正（精肉ラベルの産地・BASEの原材料表記） | 0.5日 | ラベルの変更・BASEページの変更 |
| 1 | 商品マスターの列追加・JAN移行・食品表示マスター（既存の product_labels・recipes.label を統合） | 2〜3日 | 本番マイグレーション |
| 2 | 販売可能数の計算（袋→商品の対応・保留/期限を除く）と BASE 在庫の自動同期 | 2〜3日 | BASE在庫の自動更新を始めること |
| 3 | 商品マスター画面（編集・確認ボタン・版） | 3〜4日 | — |
| 4 | `/products.json`・CSV・JSON-LD の出口 | 1〜2日 | 公開（本番反映） |
| 5 | BASE の説明文・価格・画像の同期 | 2日＋BASEのAPI権限の確認 | BASEの権限設定 |
| 6 | SNS・営業資料の自動作成 | 1〜2日 | — |
| 合計 | | **約12〜17日** | 外部契約・課金は不要（BASEのAPI権限は既存の連携の範囲を確認） |

---

## 7. 決めてもらうこと

1. 「猪バラのスライス」を商品にするか（その場合はバラだけでスライスするバッチを分け、部位を項目で持つ）。今のスライスは「部位混合」と表記する方針でよいか
2. 原料原産地の書き方（「千葉県産」でまとめるか、「館山市・南房総市産」と市まで書くか）
3. 精肉ラベルの産地の修正（南房総市の個体を「南房総産」に）をいつ入れるか。在庫260袋のラベルの扱い（貼り替えるか）
4. 公式ホームページのURLと、そこを誰が更新しているか
5. BASEの説明文・価格を在庫DBから送ってよいか（正本を在庫DBに移す）
