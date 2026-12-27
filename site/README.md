# jtrans 公式サイト（jtrans.aoiserver.com）

このフォルダは Cloudflare Workers「jtrans-hp」のソースです。
デザインの方針と規格は Claude Docs「jtrans 公式サイト 企画書・設計書」にまとめています。

## 更新のしかた

1. リポジトリ直下の `jtrans-release-data.json` を更新して GitHub に上げる
2. Cloudflare Workers Builds が自動でビルド・デプロイする（2〜3分）
   - ビルドは `site/` で `npm ci && npm run build`、デプロイは `npx wrangler deploy`
   - ビルドは push されたコミットの `../jtrans-release-data.json` を使う
3. サイト・`/api/release-data.json`・バッジ（badge.aoiserver.com）が新しいデータになる

`release.date` には公開日（例 `2026-12-27`）を入れる。空のときは、データを上げた日で補う。

## しくみ（v7）

- `scripts/build.mjs` が release-data から全ページ（MOD・環境・ガイド・トップ）・
  サイトマップ・`/api/release-data.json`・`/api/badge-stats.json` を `dist/` に静的生成する。
- 実行時の Worker（`src/worker.js`）は存在しないURLに 404 を返すだけ。
  Workers 無料プランの CPU 上限（10ms/リクエスト）を超えないよう、
  release-data の取得や整形を Worker に戻さないこと。
- ページの中身は `src/render.mjs`（MOD・バージョン別・導入ガイド・404）と `src/index.html`（トップ）。

## ファイルの役割

| ファイル | 役割 |
| --- | --- |
| `src/assets/base.css` | 色・書体・寸法の変数と、全ページ共通の部品（上部・下部・一覧・バージョンの数字） |
| `src/assets/home.css` | トップページ |
| `src/assets/pages.css` | MOD・バージョン別・MODパック・ガイド・404 |
| `src/assets/home.js` | トップの検索・バージョン切り替え・一覧と、冒頭の紋の動き |
| `src/word-readings.json` | MOD名に出る英単語のカタカナ読み（検索用。手で直してよい）。MOD名の読みは `src/readings.mjs` がこれを並べて作る。新しい単語は `scripts/readings/make_readings.py` で足す。足さなくても英語での検索はできる |
| `src/shaders.json` | 設定画面を翻訳しているシェーダーの一覧と訳の例。jar が新しくなったら `python3 scripts/shaders/make_shaders.py jtrans-X.Y.Z.jar` で作り直す |
| `src/hero-phrases.json` | トップの冒頭に並べる原文・訳・MODのID（手で編集する）。jar の訳と一致する対だけを使い、長さが釣り合うものを選ぶ。`tour` は自動で見せる順番。替えたら `scripts/og-image.html` の文と画像も替える |
| `scripts/wordmark.py` | ロゴタイプ（All Japanese Translate）をSVGに書き出す。サイトでは使っていない |
| `static/jtrans-mon.svg` | 紋（ロゴ）の元データ。色は #C50413 |
| `static/og-image-5.png` | SNS共有用の画像（1200×630）。元は `scripts/og-image.html` |

### 見た目の決まり（2026-12-25 から）

- 白地に黒と灰だけ。赤は紋にだけ使う。灰は「まだ選んでいないもの・英語の原文」、黒は「選んだもの・訳」。
- 左の列に見出しやバージョンの数字、右の列に中身。境目の位置は全ページで同じ。
- 紋は1画面に1つ。トップでは冒頭ののぞき穴が、スクロールするとバージョンの印になる。

### トップの一覧のデータ

トップは `/api/mods.json`（約300KB）を読む。`render.mjs` の `buildModIndex` が作る。
`/api/release-data.json` は外部から使われている可能性があるので残してある。

画像を差し替えるときは、30日キャッシュされるのでファイル名を変えること。

## 検索に出すMODページ（SEO）

MODページは全件生成するが、Google検索に出す（index・サイトマップに載せる）のは
`src/seo-index-mods.json` の `ids` と `added` にあるMODだけ。それ以外は `noindex,follow`。

- 理由：2026-10末、ほぼ同じ形のMODページが4,000件を超えたあと、トップページを含む
  サイト全体がGoogle検索から外された（手動対策なし・5xxなし・「クロール済み - インデックス未登録」）。
  中身の薄いページを大量に索引させないため、検索の実績があるページだけに絞った。
- 作り方：Search Consoleの検索パフォーマンス（ページ別）で、クリック1回以上または表示5回以上のMODページ。
- 追加するとき：そのMODページに固有の中身（翻訳例など）があるものだけを足す。数を一気に増やさない。
- 追加分は同じファイルの `added` に日付ごとに分けて書く。効果を見て、よくなければその日付ごと消せば戻る。
  2026-12-25 は、対訳が6組以上ある人気MOD（Modrinthのダウンロード数と知名度で選定）を24件足した。
- 2026-12-22 から、上の一覧にあっても「翻訳例」が5件未満のMODページは `noindex`（`render.mjs` の `MIN_INDEX_SAMPLES`）。

## 書体

和文も英数字も ぷの字（punoji リポジトリ、https://ぷ.com）。`src/assets/base.css` の `--sans` で使う。

- **手書きの字**: ぷ.com の `live.js` が、ページで使う字だけを受け取る。書き足された字も、開いている画面にそのまま出る。
- **読み込み方**: `src/punoji-head.html` を全ページの `<head>` に入れる。punoji 側で用意したものなので、変えるときはファイルごと入れ替える。そろうまで文字を出さない（3秒で打ち切り、端末の書体で出す）。
- **仮の漢字**: まだ手書きのない漢字のうち、このサイトで使う分を `static/fonts/` に置く。よく出る字を1つ目のファイルに集めてある。
  作り直すときは `npm run build` のあとに `python3 scripts/fonts/make_kanji.py punojiリポジトリのフォルダ` を実行し、もう一度ビルドする。
  手書きの字ができれば、そちらが先に使われる。

## 導入ガイドの手順

アプリごとの手順は `render.mjs` の `INSTALL`。ボタンの名前は2026-12に各アプリの公式の説明・翻訳ファイルで確認した。
アプリの画面が変わったら、ここを直す。

## MODの表示名

`Bakingdelight` のようにつながった名前は、`src/mod-names.json` の正式名で見せる（release-data は変えない）。
リリースのたびに `python3 scripts/names/make_names.py` で作り直す。Modrinth の題名と綴りが同じで、区切りや大文字だけが違うものに限る。
そのあと `scripts/readings/make_readings.py` で、増えた単語の読みを足す。

## 翻訳例（MODページ）

MODページの「翻訳例」と「翻訳の内訳」は `src/mod-samples.json` から作る。
このファイルは jtrans 本体 jar から生成する（要 Python 3 と JDK）。リリースのたびに作り直す。

```
cd site
python3 scripts/mod-samples/make_mod_samples.py path/to/jtrans-X.Y.Z.jar
```

- jar の `ja_jp.json` の多くは `__jtrans_db_v1__` の参照だけなので、jar 自身の
  `com.jtransdb.LanguageDatabase` で展開してから読む（`scripts/mod-samples/Expand.java`）。
- 名前（アイテム・ブロック・エンティティ・効果など）を最大6件、説明文を最大2件、
  MOD ID と翻訳キーのハッシュで選ぶ。同じ jar からは毎回同じ結果になる。
- 原文と並べる例は、続けて `python3 scripts/mod-samples/make_pairs.py jtrans-X.Y.Z.jar` で作る（`src/mod-pairs.json`）。
  英語の原文は jtrans の jar に入っていないので、各MODの配布ファイル（Modrinth）から同じバージョンの原文を読む。初回は30分ほど。
  読んだ原文は `.cache/originals/` に残る（git には入れない）。
  Modrinth にないMODは、jar を入れたフォルダを後ろに付けて `python3 scripts/mod-samples/make_pairs.py jtrans-X.Y.Z.jar フォルダ` で足せる。
- 例の選び方は `scripts/mod-samples/choose.py`。説明文・進捗・由来の文を優先し、名前は少しだけ添える。
  例が少ないMODだけは設定や操作の文からも補う。
- 原文だけが更新されて訳が古いままの組みは `scripts/mod-samples/match.py` が見つけて、例から外す。
- 原文が見つからないMODは、`make_mod_samples.py` が選んだ日本語だけを載せる。
- 同じスクリプトが `src/modpack-samples.json` も作る。MODパックのページ（`/modpacks/` と `/modpacks/<id>/`）は
  これと release-data の `modpacks` から生成する。英日対訳は jar の `modpack-text-v2.tsv`（MON SWAT は専用の表）から取る。
- 訳が50件未満のMODパックのページは `noindex`・サイトマップ対象外（`isIndexableModpack`）。
- ローダー別ページ（`/minecraft/<版>/<ローダー>/`）はバージョン別ページとほぼ同じ一覧なので `noindex,follow`・サイトマップ対象外。
- サイトマップの `lastmod` はトップ・ガイド・バージョン別ページだけに付ける（MODページ全件に同じ日付を付けない）。

## 新しく対応したMOD

トップの「jtrans 1.9.5で追加」は、MODの `addedIn` が release-data の `release.version` と同じものを絞り込む。リリースJSONを替えれば自動で切り替わる（該当が0件ならボタンを出さない）。

## まとめて調べる（`/check/`）

- `src/assets/check.js` が、選んだ jar の目次とMODの情報（`mods.toml`・`fabric.mod.json` など）をブラウザの中で読み、`/api/mods.json` と突き合わせる。送信はしない。
- MODのID（namespace・`modId`・`aliases`）で探し、なければ名前で探す。バージョンとMODローダーは、ファイル名と入っている情報から見当をつけ、違えば選び直せる。

## ガイド

- `/guide/minecraft-mod-japanese/`：入れ方・前後比較・報告窓口・FAQ（`renderGuidePage`）
- `/guide/troubleshooting/`：日本語にならないときの確認ポイント（`renderTroubleshootPage`）。
  MODごとに翻訳を止める手順は、ゲーム内の設定画面（「設定」→「All Japanese Translate」）で案内する。
  文言は jar の `com.jtrans.control.NativeGui` / `NativeWidgets` に合わせている（`disableSteps`。MODページと共通）。
  設定ファイル（`config/jtrans/translation-control.properties` の `disabledMods=`）での止め方は補足として載せる。

## 手元で試す

```
cd site
npm ci
npm run build      # ../jtrans-release-data.json があればそれを使う
npm run dev        # http://localhost:8787
```
