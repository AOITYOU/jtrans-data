// jtrans 公式サイトのビルド。
//
// 方針: source -> dist の一方向ビルド。src/ と static/ は一切書き換えない。
// 生成物は dist/ にだけ出す（.gitignore 済み）。
//
//   src/index.html        __ASSET_*__ を埋めて dist/index.html へ
//   src/assets/*.{js,css} minify + 内容ハッシュ付きで dist/assets/ へ
//   static/*              そのまま dist/ へコピー
//   src/asset-manifest.json  worker が import するハッシュ表
//   release-data          GitHub の jtrans-release-data.json を取得し、
//                         /api・sitemap・ホーム・MOD/環境/ガイドの全ページを
//                         dist/ に静的生成（v7。Worker無料プランのCPU上限対策）
//
// release-data の読み込み先（上から優先）:
//   1. 環境変数 JTRANS_DATA_FILE
//   2. ../jtrans-release-data.json（jtrans-data リポジトリの site/ に置いたとき。
//      Cloudflare Workers Builds は push されたそのコミットのJSONでビルドする）
//   3. GitHub Raw（手元PCで単体フォルダから npm run deploy したとき）
//
// /assets/* は _headers で1年 immutable 配信するため、内容が変わったら
// 必ずファイル名も変わる必要がある。手作業だと変え忘れて最大1年間
// 古いファイルが配られるので、ここで機械的にやる。

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { basename, dirname, extname } from "node:path";
import * as esbuild from "esbuild";

const SOURCES = {
  base: "src/assets/base.css",
  home: "src/assets/home.css",
  pages: "src/assets/pages.css",
  homeJs: "src/assets/home.js",
  checkJs: "src/assets/check.js",
  shadersJs: "src/assets/shaders.js",
  landingJs: "src/assets/landing.js",
  guideJs: "src/assets/guide.js",
};

const IMAGE_SOURCES = {
  translationBefore: "static/translation-before.webp",
  translationAfter: "static/translation-after.webp",
  translationSample06Before: "static/translation-sample-06-before.webp",
  translationSample06After: "static/translation-sample-06-after.webp",
  translationSample07Before: "static/translation-sample-07-before.webp",
  translationSample07After: "static/translation-sample-07-after.webp",
  jtransMon: "static/jtrans-mon.svg",
};

const IMAGE_PLACEHOLDERS = {
  translationBefore: "__ASSET_TRANSLATION_BEFORE__",
  translationAfter: "__ASSET_TRANSLATION_AFTER__",
  translationSample06Before: "__ASSET_TRANSLATION_SAMPLE_06_BEFORE__",
  translationSample06After: "__ASSET_TRANSLATION_SAMPLE_06_AFTER__",
  translationSample07Before: "__ASSET_TRANSLATION_SAMPLE_07_BEFORE__",
  translationSample07After: "__ASSET_TRANSLATION_SAMPLE_07_AFTER__",
  jtransMon: "__ASSET_JTRANS_MON__",
};

const hash = (buf) => createHash("sha256").update(buf).digest("hex").slice(0, 10);
const kb = (n) => (n / 1024).toFixed(1) + "KB";

await rm("dist", { recursive: true, force: true });
await mkdir("dist/assets", { recursive: true });
await cp("static", "dist", { recursive: true });
// 比較画像は下でfingerprint版を /assets/ に生成するため、
// static/ からコピーされた非ハッシュ版は公開物から除く。二重アップロードと
// 30日キャッシュされた旧URLへの偶発参照を避ける。
for (const source of Object.values(IMAGE_SOURCES)) {
  await rm(`dist/${basename(source)}`, { force: true });
}

const manifest = {};
// 全ページの <head> に入れる ぷの字 の読み込み（punoji 側で用意したものをそのまま使う）と、先に読む仮の漢字
manifest.fontHead = (await readFile("src/punoji-head.html", "utf8")).trim();
manifest.kanji = (await readFile("src/assets/kanji.css", "utf8")).match(/url\(([^)]+)\)/)[1];
for (const [key, source] of Object.entries(SOURCES)) {
  const ext = extname(source);
  const raw = await readFile(source);
  const built = await esbuild.build({
    entryPoints: [source],
    minify: true,
    bundle: true,   // tabs.js など共通の部品を取り込む
    format: ext === ".js" ? "iife" : undefined,
    write: false,
    external: ["/fonts/*"],   // static/fonts/ をそのまま指す
    legalComments: "none",
    loader: { ".css": "css", ".js": "js" },
    target: ["es2022", "chrome111", "firefox111", "safari16"],
  });
  const minified = Buffer.from(built.outputFiles[0].contents);
  const name = `${basename(source, ext)}.${hash(minified)}${ext}`;
  await writeFile(`dist/assets/${name}`, minified);
  manifest[key] = `/assets/${name}`;
  console.log(`  ${source.padEnd(26)} ${kb(raw.length).padStart(8)} -> ${kb(minified.length).padStart(8)}  ${name}`);
}

// 比較スクリーンショットも内容ハッシュ付きで /assets/ へ出す。
// 同名の画像を差し替えても30日キャッシュの旧画像が残らない。
for (const [key, source] of Object.entries(IMAGE_SOURCES)) {
  const ext = extname(source);
  const raw = await readFile(source);
  const name = `${basename(source, ext)}.${hash(raw)}${ext}`;
  await writeFile(`dist/assets/${name}`, raw);
  manifest[key] = `/assets/${name}`;
  console.log(`  ${source.padEnd(26)} ${kb(raw.length).padStart(8)} -> ${name}`);
}

// worker.js がハッシュを直書きしなくて済むようにする。
// dist/ ではなく src/ に置くのは、公開アセットとして配信させないため。
// JSON ではなく JS モジュールにしているのは、素の Node でも import 属性
// (with { type: "json" }) なしにそのまま読めるようにするため。
await writeFile(
  "src/asset-manifest.js",
  "// scripts/build.mjs が生成します。手で編集しないでください。\n" +
    `export default ${JSON.stringify(manifest, null, 2)};\n`,
);

let html = (await readFile("src/index.html", "utf8"))
  .replaceAll("__ASSET_BASE_CSS__", manifest.base)
  .replaceAll("__ASSET_HOME_CSS__", manifest.home)
  .replaceAll("__ASSET_HOME_JS__", manifest.homeJs);
for (const [key, placeholder] of Object.entries(IMAGE_PLACEHOLDERS)) {
  html = html.replaceAll(placeholder, manifest[key]);
}
if (html.includes("__ASSET_")) {
  throw new Error("index.html に未置換のプレースホルダが残っています");
}
await writeFile("dist/index.html", html);
console.log(`  src/index.html             -> dist/index.html (${kb(Buffer.byteLength(html))})`);

// ---- v7: release-data からの静的生成 ----
const { DATA_URL, prerenderSite, setAssetManifest, setIndexAllowlist, setModSamples, setModpackSamples, setHeroPhrases, setWordReadings, setShaders, setModPairs } = await import("../src/render.mjs");
setAssetManifest(manifest);
// 検索に出すMODページの一覧（src/seo-index-mods.json）。無ければ全MODを従来どおり判定する。
try {
  const allow = JSON.parse(await readFile("src/seo-index-mods.json", "utf8"));
  setIndexAllowlist([...allow.ids, ...Object.values(allow.added || {}).flat()]);
} catch {
  setIndexAllowlist(null);
}
// MODページの翻訳例（src/mod-samples.json。scripts/mod-samples/make_mod_samples.py が jar から生成）。
// 無ければ翻訳例なしで従来どおり生成する。
try {
  const samples = JSON.parse(await readFile("src/mod-samples.json", "utf8"));
  setModSamples(samples.mods);
  console.log(`\n翻訳例: ${Object.keys(samples.mods || {}).length} MOD（${samples.source || "?"}）`);
} catch {
  setModSamples(null);
}
try {
  const packs = JSON.parse(await readFile("src/modpack-samples.json", "utf8"));
  setModpackSamples(packs.modpacks);
} catch {
  setModpackSamples(null);
}

setModPairs(JSON.parse(await readFile("src/mod-pairs.json", "utf8")));
setWordReadings(JSON.parse(await readFile("src/word-readings.json", "utf8")));
setShaders(JSON.parse(await readFile("src/shaders.json", "utf8")).shaders);
setHeroPhrases(JSON.parse(await readFile("src/hero-phrases.json", "utf8")));

// release.date が空だと、バッジ（/stats と /lastupdated）が badge error になる。
// 空のときは、データのファイルを最後に上げた日（日本時間）を使う
function uploadedDate() {
  const day = (time) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Tokyo" }).format(time);
  try {
    const time = execFileSync("git", ["log", "-1", "--format=%cI", "--", "../jtrans-release-data.json"], { encoding: "utf8" }).trim();
    if (time) return day(new Date(time));
  } catch { /* git がない環境 */ }
  return day(new Date());
}

async function loadReleaseDataText() {
  const localFile = process.env.JTRANS_DATA_FILE ||
    (existsSync("../jtrans-release-data.json") ? "../jtrans-release-data.json" : "");
  if (localFile) {
    console.log(`\nrelease-data: ${localFile}（ローカルファイル）`);
    return readFile(localFile, "utf8");
  }
  console.log(`\nrelease-data: ${DATA_URL}`);
  let lastError;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(DATA_URL, {
        headers: { Accept: "application/json", "User-Agent": "jtrans-site-build/7", "Cache-Control": "no-cache" },
        signal: AbortSignal.timeout(60_000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.text();
    } catch (error) {
      lastError = error;
      console.warn(`  取得失敗 (${attempt}/3): ${error.message}`);
    }
  }
  throw new Error(`release-data を取得できませんでした: ${lastError?.message}`);
}

const payload = JSON.parse(await loadReleaseDataText());
if (!/^\d{4}-\d{2}-\d{2}/.test(String(payload.release?.date ?? ""))) {
  payload.release = { ...payload.release, date: uploadedDate() };
  console.warn(`release.date が空なので、データを上げた日（${payload.release.date}）で補いました`);
}
const LOADERS = Object.keys(payload.loaders || {});
// つながって読みにくい名前は正式名で見せる（scripts/names/make_names.py で作る）
const NAMES = JSON.parse(await readFile("src/mod-names.json", "utf8"));
// MOD名の前後の空白（例: " Integrated Dungeons and Structures"）がtitleや見出しに出ないようにする。
for (const mod of Array.isArray(payload.mods) ? payload.mods : []) {
  if (mod && typeof mod.name === "string") mod.name = NAMES[mod.id] || mod.name.replace(/\s+/g, " ").trim();
  // MODローダーの並びを、どのページでも同じ順にそろえる
  for (const { key } of payload.versions || []) {
    if (Array.isArray(mod?.[key])) mod[key].sort((a, b) => LOADERS.indexOf(a) - LOADERS.indexOf(b));
  }
}
const { files, counts } = prerenderSite(payload, html);
let totalBytes = 0;
const madeDirs = new Set();
for (const [relPath, body] of files) {
  const target = `dist/${relPath}`;
  const dir = dirname(target);
  if (!madeDirs.has(dir)) {
    await mkdir(dir, { recursive: true });
    madeDirs.add(dir);
  }
  await writeFile(target, body);
  totalBytes += Buffer.byteLength(body);
}
console.log(
  `  静的生成: ${files.size} ファイル / ${(totalBytes / 1024 / 1024).toFixed(1)}MB` +
    `（MOD ${counts.mods}・環境 ${counts.landings}・リリース ${payload.release?.version ?? "?"} ${payload.release?.date ?? ""}）`,
);
console.log("\nビルド完了:", JSON.stringify(manifest, null, 2));
