/**
 * All Japanese Translate / jtrans official site — page renderer (v7 / prerender)
 *
 * v7: Workers無料プランのCPU上限(10ms/リクエスト)を超えて /api と各ページが
 * exceededCpu で落ちたため、release-data の整形とページ生成はすべて
 * `npm run build` 時（手元PC）に行い、dist/ へ静的ファイルとして書き出す。
 * このモジュールは scripts/build.mjs からだけ import される。
 * 実行時の Worker（src/worker.js）はここを import しない。
 */
import { readingOf } from "./readings.mjs";

// F1: /assets/ のハッシュ付きファイル名はビルドが決める。ここに直書きすると
// CSSを直したときに変え忘れて、1年 immutable の古いファイルが配られる。
// v7: 素の Node（type 指定なし）でも読めるよう import せず、build.mjs が
// setAssetManifest() で渡す。

export const DATA_URL =
  "https://raw.githubusercontent.com/AOITYOU/jtrans-data/refs/heads/main/jtrans-release-data.json";

const RELEASE_DATA_TTL = 300;
const PAGE_CACHE_TTL = 1800;
const HOME_SSR_ROWS = 50;
let ASSETS = {};
export function setAssetManifest(manifest) {
  ASSETS = manifest;
  for (const key of ["base", "pages", "jtransMon"]) {
    if (!manifest[key]) throw new Error(`asset manifest is missing ${key}`);
  }
}
const FONT_LINKS = `<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Hanken+Grotesk:wght@300;400;500;700&amp;family=Zen+Kaku+Gothic+New:wght@400;500;700&amp;display=swap">`;
const NAME_COLLATOR = new Intl.Collator("ja", { numeric: true });

// v1.8.0 keeps the long-standing 1.20.1 / 1.21.1 directory in `mods[]`, while
// the newly supported environments live under release.top500Expansion.  The
// public site needs one normalized view so its filters, SSR pages, sitemap and
// API all agree without changing the signed release JAR or duplicating records
// in the release package itself.
const EXPANSION_VERSION_DEFINITIONS = Object.freeze([
  { key: "v1122", label: "1.12.2", coverage: "partial" },
  { key: "v1165", label: "1.16.5", coverage: "partial" },
  { key: "v1182", label: "1.18.2", coverage: "partial" },
  { key: "v1192", label: "1.19.2", coverage: "partial" },
  { key: "v20", label: "1.20.1" },
  { key: "v21", label: "1.21.1" },
  { key: "v12111", label: "1.21.11", coverage: "partial" },
  { key: "v263", label: "26.3", coverage: "partial" },
]);
const VERSION_KEY_BY_LABEL = new Map(
  EXPANSION_VERSION_DEFINITIONS.map((version) => [version.label, version.key]),
);
const LOADER_CODE_BY_SLUG = Object.freeze({
  forge: "F",
  neoforge: "N",
  fabric: "FA",
  quilt: "Q",
});

const SECURITY_HEADERS = Object.freeze({
  "x-content-type-options": "nosniff",
  "referrer-policy": "strict-origin-when-cross-origin",
  "permissions-policy": "camera=(), microphone=(), geolocation=()",
  "x-frame-options": "SAMEORIGIN",
});


function uniqueSiteModId(rawSlug, projectId, usedIds) {
  const slug = String(rawSlug || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  const fallback = `modrinth-${String(projectId || "project").toLowerCase()}`;
  let candidate = slug || fallback;
  if (usedIds.has(candidate)) candidate = fallback;
  let suffix = 2;
  const base = candidate;
  while (usedIds.has(candidate)) candidate = `${base}-${suffix++}`;
  usedIds.add(candidate);
  return candidate;
}

export function normalizeReleaseData(payload) {
  const expansion = payload?.release?.top500Expansion;
  const projects = Array.isArray(expansion?.projects) ? expansion.projects : [];
  if (!projects.length) return payload;

  const originalMods = Array.isArray(payload.mods) ? payload.mods : [];
  const mods = originalMods.slice();
  const usedIds = new Set(mods.map((mod) => String(mod?.id || "")).filter(Boolean));
  const byModrinthProject = new Map();
  for (const mod of mods) {
    const projectId = mod?.source?.modrinth?.projectId;
    if (projectId != null && String(projectId)) {
      byModrinthProject.set(String(projectId), mod);
    }
  }

  let expansionOnlyProjectCount = 0;
  for (const project of projects) {
    if (!project || !Array.isArray(project.profiles) || !project.profiles.length) continue;
    const projectId = String(project.projectId || "").trim();
    if (!projectId) continue;

    let mod = byModrinthProject.get(projectId);
    if (!mod) {
      mod = {
        id: uniqueSiteModId(project.slug, projectId, usedIds),
        name: String(project.title || project.slug || projectId),
        addedIn: String(payload.release?.version || "1.8.0"),
        translationMode: {},
        translationKeysByVersion: {},
        source: { modrinth: { projectId } },
        notes: [
          "v1.8.0の拡張プロファイルから追加。環境ごとの収録項目合計はMinecraftバージョン別ページに掲載しています。",
        ],
      };
      mods.push(mod);
      byModrinthProject.set(projectId, mod);
      expansionOnlyProjectCount++;
    }

    if (!mod.translationMode || typeof mod.translationMode !== "object") {
      mod.translationMode = {};
    }
    if (!mod.translationKeysByVersion || typeof mod.translationKeysByVersion !== "object") {
      mod.translationKeysByVersion = {};
    }
    for (const profile of project.profiles) {
      const versionKey = VERSION_KEY_BY_LABEL.get(String(profile?.minecraft || ""));
      const loaderCode = LOADER_CODE_BY_SLUG[String(profile?.loader || "").toLowerCase()];
      if (!versionKey || !loaderCode) continue;

      const codes = Array.isArray(mod[versionKey]) ? mod[versionKey] : [];
      if (!codes.includes(loaderCode)) codes.push(loaderCode);
      mod[versionKey] = codes;

      const modes = Array.isArray(mod.translationMode[versionKey])
        ? mod.translationMode[versionKey]
        : [];
      if (!modes.includes("lang")) modes.push("lang");
      mod.translationMode[versionKey] = modes;

    }
  }

  const usedVersionLabels = new Set();
  for (const mod of mods) {
    for (const version of EXPANSION_VERSION_DEFINITIONS) {
      if (Array.isArray(mod?.[version.key]) && mod[version.key].length) {
        usedVersionLabels.add(version.label);
      }
    }
  }
  payload.versions = EXPANSION_VERSION_DEFINITIONS
    .filter((version) => usedVersionLabels.has(version.label))
    .map((version) => ({ ...version }));
  payload.mods = mods;
  payload.siteStats = {
    primaryModCount: Number(payload.stats?.modCount) || originalMods.length,
    directoryModCount: mods.length,
    expansionProjectCount: Number(expansion.emittedProjects) || projects.length,
    expansionOnlyProjectCount,
    profileCount: Number(expansion.profileCount) || 0,
    profileKeyOccurrences: Number(expansion.installedProfileKeyOccurrences) || 0,
    languageFiles: Number(expansion.languageFiles) || 0,
  };
  return payload;
}

// MODの並びは名前順。英字で始まる名前を先に、数字や記号で始まる名前を後に置く
function byName(a, b) {
  const [x, y] = [String(a?.name || ""), String(b?.name || "")];
  return /^[a-z]/i.test(y) - /^[a-z]/i.test(x) || NAME_COLLATOR.compare(x, y);
}

function landingKey(versionKey, loaderCode = "") {
  return `${versionKey}\u0000${loaderCode}`;
}

function versionTranslationKeys(mod, versionKey, versions, loaderCode = "") {
  if (
    loaderCode &&
    Number.isFinite(mod?.translationKeysByProfile?.[versionKey]?.[loaderCode])
  ) {
    return mod.translationKeysByProfile[versionKey][loaderCode];
  }
  if (Number.isFinite(mod?.translationKeysByVersion?.[versionKey])) {
    return mod.translationKeysByVersion[versionKey];
  }
  if (!Number.isFinite(mod?.translationKeys)) return null;

  // translationKeys は全バージョン共通の総数として記録されている行が多い。
  // 複数Minecraft版に対応するMODへ同じ値を各版の件数として複製すると、
  // 個別ページと版別集計の両方で誤認を生む。単一版対応のときだけ版別値へ流用する。
  let supportedCount = 0;
  let supportedKey = "";
  for (const version of versions || []) {
    if (!version?.key) continue;
    const codes = Array.isArray(mod?.[version.key]) ? mod[version.key] : [];
    if (!codes.length) continue;
    supportedCount++;
    supportedKey = version.key;
    if (supportedCount > 1) return null;
  }
  return supportedCount === 1 && supportedKey === versionKey ? mod.translationKeys : null;
}

export function buildDerivedData(payload) {
  const mods = Array.isArray(payload.mods) ? payload.mods : [];
  const versions = (Array.isArray(payload.versions) ? payload.versions : []).filter((version) => version?.key);
  const modsById = new Map();
  const versionByLabel = new Map();
  const modsByVersion = new Map();
  const modsByVersionLoader = new Map();
  const supportedLoadersByVersion = new Map();
  const landingStats = new Map();
  const relatedProfiles = [];

  for (const version of versions) {
    versionByLabel.set(String(version.label || ""), version);
    modsByVersion.set(version.key, []);
    supportedLoadersByVersion.set(version.key, new Set());
  }

  const addStats = (key, mod, versionKey, loaderCode = "") => {
    let stats = landingStats.get(key);
    if (!stats) {
      stats = { count: 0, keyCount: 0, keyCountUnknownMods: 0, hardcodedCount: 0 };
      landingStats.set(key, stats);
    }
    stats.count++;
    const versionKeys = versionTranslationKeys(mod, versionKey, versions, loaderCode);
    if (Number.isFinite(versionKeys)) stats.keyCount += versionKeys;
    else stats.keyCountUnknownMods++;
    if (modModesForVersion(mod, versionKey).includes("hardcoded")) stats.hardcodedCount++;
  };

  for (const mod of mods) {
    if (!mod) continue;
    if (mod.id) modsById.set(String(mod.id), mod);

    const relatedName = String(mod.name || "").toLowerCase();
    relatedProfiles.push({ mod, name: relatedName });

    for (const version of versions) {
      const codes = Array.isArray(mod?.[version.key]) ? mod[version.key] : [];
      if (!codes.length) continue;
      modsByVersion.get(version.key).push(mod);
      addStats(landingKey(version.key), mod, version.key);

      for (const code of new Set(codes)) {
        supportedLoadersByVersion.get(version.key).add(code);
        const key = landingKey(version.key, code);
        let list = modsByVersionLoader.get(key);
        if (!list) {
          list = [];
          modsByVersionLoader.set(key, list);
        }
        list.push(mod);
        addStats(key, mod, version.key, code);
      }
    }
  }

  // The per-project manifest claims can overlap when files are merged.  Use the
  // post-merge installedPayloadKeys values for environment landing totals so
  // the public number exactly matches the embedded profile ZIPs.
  const versionProfileTotals = new Map();
  const resourcePacks = Array.isArray(payload?.release?.top500Expansion?.resourcePacks)
    ? payload.release.top500Expansion.resourcePacks
    : [];
  for (const pack of resourcePacks) {
    const installedKeys = Number(pack?.installedPayloadKeys);
    if (!Number.isFinite(installedKeys) || installedKeys < 0) continue;
    const labels = Array.isArray(pack.minecraft) ? pack.minecraft : [];
    const loaderSlugs = Array.isArray(pack.loaders) ? pack.loaders : [];
    for (const label of labels) {
      const versionKey = VERSION_KEY_BY_LABEL.get(String(label));
      if (!versionKey) continue;
      versionProfileTotals.set(
        versionKey,
        (versionProfileTotals.get(versionKey) || 0) + installedKeys,
      );
      for (const loaderSlug of loaderSlugs) {
        const loaderCode = LOADER_CODE_BY_SLUG[String(loaderSlug).toLowerCase()];
        if (!loaderCode) continue;
        const loaderStats = landingStats.get(landingKey(versionKey, loaderCode));
        if (loaderStats) {
          loaderStats.keyCount = installedKeys;
          loaderStats.keyCountUnknownMods = 0;
        }
      }
    }
  }
  for (const [versionKey, installedKeys] of versionProfileTotals) {
    const versionStats = landingStats.get(landingKey(versionKey));
    if (versionStats) {
      versionStats.keyCount = installedKeys;
      versionStats.keyCountUnknownMods = 0;
    }
  }

  // C1: ここで全リストをソートすると毎回 約6.3ms かかるが、使うのは
  // /minecraft/<version>/<loader>/ だけ。実際に要求されたときに一度だけ並べる。
  return {
    modsById,
    versionByLabel,
    modsByVersion,
    modsByVersionLoader,
    supportedLoadersByVersion,
    landingStats,
    relatedProfiles,
    relatedCache: new Map(),
    sortedLists: new WeakSet(),
    sitemap: null,
  };
}

// C1: 対象のリストを初回アクセス時だけ並べ、以後は使い回す。
function getLandingMods(derived, versionKey, loaderCode) {
  if (!derived) return [];
  const map = loaderCode ? derived.modsByVersionLoader : derived.modsByVersion;
  const key = loaderCode ? landingKey(versionKey, loaderCode) : versionKey;
  const list = map?.get(key);
  if (!list) return [];
  if (!derived.sortedLists.has(list)) {
    list.sort(byName);
    derived.sortedLists.add(list);
  }
  return list;
}

function headOnly(response) {
  return new Response(null, {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
  });
}

function htmlResponse(html, status = 200, extraHeaders = {}) {
  const headers = new Headers({
    "content-type": "text/html; charset=UTF-8",
    "cache-control": `public, max-age=0, s-maxage=${PAGE_CACHE_TTL}`,
    "x-jtrans-worker": "1",
    "x-jtrans-ssr": "1",
    "x-jtrans-ssr-engine": "dynamic-seo-v2-indexed",
    ...SECURITY_HEADERS,
    ...extraHeaders,
  });
  return new Response(html, { status, headers });
}

function jsonResponse(payload, status = 200, extraHeaders = {}) {
  const headers = new Headers({
    "content-type": "application/json; charset=UTF-8",
    "cache-control": `public, max-age=${RELEASE_DATA_TTL}, s-maxage=${RELEASE_DATA_TTL}`,
    "x-jtrans-worker": "1",
    ...SECURITY_HEADERS,
    ...extraHeaders,
  });
  return new Response(JSON.stringify(payload), { status, headers });
}

function dynamicUnavailable(label, stage) {
  const html = renderShell({
    title: `${label} | jtrans`,
    description: "jtransの最新対応データを取得できませんでした。",
    canonical: "https://jtrans.aoiserver.com/",
    robots: "noindex,nofollow",
    body: `<main class="page"><div class="panel"><h1>${escapeHTML(label)}</h1><p class="lead">最新の対応データを取得できませんでした。時間を置いて再読み込みしてください。</p><p class="muted">stage: ${escapeHTML(stage || "unknown")}</p><a class="button" href="/">トップへ戻る</a></div></main>`,
  });
  return htmlResponse(html, 503, { "cache-control": "no-store", "retry-after": "300" });
}

function notFoundPage(message, url) {
  const html = renderShell({
    title: `404 | jtrans`,
    description: message,
    canonical: null,
    robots: "noindex,follow",
    body: `<main class="page"><div class="panel"><h1>${escapeHTML(message)}</h1><p class="lead">お探しのページは移動したか、削除された可能性があります。</p><a class="button" href="/#supportedMods">対応MOD一覧へ</a></div></main>`,
  });
  return htmlResponse(html, 404, { "cache-control": "public, max-age=60" });
}

function safeDecodeURIComponent(value) {
  try { return decodeURIComponent(value); } catch (_) { return value; }
}

function safeExternalURL(value) {
  try {
    const url = new URL(String(value || ""));
    return url.protocol === "https:" ? url.href : "";
  } catch (_) {
    return "";
  }
}

function applySecurityHeaders(headers) {
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
    headers.set(name, value);
  }
}

function isSSRPage(pathname) {
  return pathname === "/" || pathname === "/index.html";
}

function debugHeaders(stage) {
  return {
    "content-type": "text/plain; charset=UTF-8",
    "cache-control": "no-store",
    "x-jtrans-worker": "1",
    "x-jtrans-ssr": "0",
    "x-jtrans-ssr-stage": stage,
    ...SECURITY_HEADERS,
  };
}

function cloneWithDebug(response, stage) {
  const headers = new Headers(response.headers);
  headers.set("x-jtrans-worker", "1");
  headers.set("x-jtrans-ssr", "0");
  headers.set("x-jtrans-ssr-stage", stage);
  applySecurityHeaders(headers);
  headers.delete("content-length");
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function htmlFallback(assetResponse, html, stage) {
  const headers = new Headers(assetResponse.headers);
  headers.set("content-type", "text/html; charset=UTF-8");
  headers.set("cache-control", "no-store");
  headers.set("x-jtrans-worker", "1");
  headers.set("x-jtrans-ssr", "0");
  headers.set("x-jtrans-ssr-stage", stage);
  applySecurityHeaders(headers);
  headers.delete("content-length");
  return new Response(html, {
    status: assetResponse.status,
    statusText: assetResponse.statusText,
    headers,
  });
}

function formatInteger(value) {
  return String(Math.trunc(Number(value) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

function formatDate(value) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value || ""));
  return m ? `${m[1]}.${m[2]}.${m[3]}` : "";
}

function loaderSlug(label, code) {
  const normalized = String(label || code || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return normalized || String(code || "loader").toLowerCase();
}

function canonicalModURL(mod) {
  return `https://jtrans.aoiserver.com/mods/${encodeURIComponent(mod.id)}/`;
}

// 検索に出すMODページを、検索の実績があるものに絞る（src/seo-index-mods.json）。
// 2026-10末、ほぼ同じ形のMODページが4,000件を超えたあと、サイト全体（トップ含む）が
// Google検索から外された。薄いページを大量に索引させないため、残りは noindex にする。
let INDEX_ALLOWLIST = null;
export function setIndexAllowlist(ids) {
  INDEX_ALLOWLIST = Array.isArray(ids) ? new Set(ids) : null;
}

// MODごとの翻訳例と翻訳の内訳（src/mod-samples.json。scripts/mod-samples/ で jar から生成）。
// このMODにしかない中身なので、検索に出すMODページはこれがあるものに限る。
let MOD_SAMPLES = null;
const MIN_INDEX_SAMPLES = 5;
export function setModSamples(map) {
  MOD_SAMPLES = map && typeof map === "object" ? map : null;
}
let MODPACK_SAMPLES = null;
export function setModpackSamples(map) {
  MODPACK_SAMPLES = map && typeof map === "object" ? map : null;
}
function modpackList(payload) {
  return (Array.isArray(payload?.modpacks) ? payload.modpacks : []).filter((pack) => pack?.id && pack?.name && /^[a-z0-9_-]+$/i.test(pack.id));
}
function modpackURL(pack) {
  return `https://jtrans.aoiserver.com/modpacks/${encodeURIComponent(pack.id)}/`;
}
function asList(value) {
  return Array.isArray(value) ? value : value ? String(value).split(/\s*\/\s*/) : [];
}
// 訳がごく少ないパック（数件の画面文言だけ等）は薄いページになるので検索には出さない
function isIndexableModpack(pack) {
  const data = MODPACK_SAMPLES?.[pack.id];
  const total = data?.total || (pack.questLanguageKeys || 0) + (pack.questTextOccurrences || 0) + (pack.uiSourceStrings || 0);
  return total >= 50;
}
function modpackLoaders(payload, pack) {
  return asList(pack.loaders).map((code) => payload.loaders?.[code]?.label || code).filter((v, i, a) => a.indexOf(v) === i);
}

// 翻訳例に並べる原文と訳（src/mod-pairs.json。scripts/mod-samples/make_pairs.py で作る）
let MOD_PAIRS = {};
export function setModPairs(map) {
  MOD_PAIRS = map || {};
}

function modSamples(mod) {
  return MOD_SAMPLES?.[mod?.id] || null;
}

function isIndexableMod(mod) {
  if (!mod || !mod.id || !mod.name) return false;
  if (INDEX_ALLOWLIST && !INDEX_ALLOWLIST.has(mod.id)) return false;
  if (MOD_SAMPLES && (modSamples(mod)?.samples?.length || 0) < MIN_INDEX_SAMPLES) return false;
  let signals = 0;
  if (Number.isFinite(mod.translationKeys) || (mod.translationKeysByVersion && Object.values(mod.translationKeysByVersion).some(Number.isFinite))) signals++;
  if ((Array.isArray(mod.namespaces) && mod.namespaces.length) || (mod.namespacesByVersion && Object.values(mod.namespacesByVersion).some((v) => Array.isArray(v) && v.length))) signals++;
  if (mod.translationMode && Object.values(mod.translationMode).some((v) => Array.isArray(v) && v.length)) signals++;
  if (mod.source && typeof mod.source === "object" && Object.keys(mod.source).length) signals++;
  if (Array.isArray(mod.notes) && mod.notes.length) signals++;
  // Avoid flooding the index with legacy rows that contain little more than a
  // name/version flag. They remain accessible and crawlable via noindex pages.
  return signals >= 2;
}

function getVersionEntry(payload, label) {
  return (Array.isArray(payload.versions) ? payload.versions : []).find(
    (version) => String(version?.label || "") === String(label || ""),
  );
}

function resolveMinecraftLanding(payload, versionLabel, loaderSlugValue, derived) {
  const version = derived?.versionByLabel?.get(String(versionLabel || "")) || getVersionEntry(payload, versionLabel);
  if (!version) return null;
  if (!loaderSlugValue) return { version, loaderCode: "", loader: null };
  const supported = derived?.supportedLoadersByVersion?.get(version.key);
  for (const [code, loader] of Object.entries(payload.loaders || {})) {
    if (loaderSlug(loader?.label, code) === loaderSlugValue.toLowerCase()) {
      if (!supported || supported.has(code)) return { version, loaderCode: code, loader };
      return null;
    }
  }
  return null;
}

function buildSitemapData(payload, derived) {
  if (derived?.sitemap) return derived.sitemap;
  const releaseDate = /^\d{4}-\d{2}-\d{2}/.test(String(payload.release?.date || ""))
    ? String(payload.release.date).slice(0, 10)
    : "";
  const urls = new Set([
    "https://jtrans.aoiserver.com/",
    "https://jtrans.aoiserver.com/guide/minecraft-mod-japanese/",
    "https://jtrans.aoiserver.com/guide/troubleshooting/",
    "https://jtrans.aoiserver.com/check/",
    "https://jtrans.aoiserver.com/shaders/",
  ]);
  for (const version of Array.isArray(payload.versions) ? payload.versions : []) {
    if (!version?.label || !version?.key) continue;
    // ローダー別ページは noindex なので載せない（renderMinecraftLanding を参照）。
    urls.add(`https://jtrans.aoiserver.com/minecraft/${encodeURIComponent(version.label)}/`);
  }
  if (modpackList(payload).length) {
    urls.add("https://jtrans.aoiserver.com/modpacks/");
    for (const pack of modpackList(payload)) if (isIndexableModpack(pack)) urls.add(modpackURL(pack));
  }
  // lastmod はリリースごとに中身が変わる一覧系ページにだけ付ける。
  // MODページ全件に同じ日付を付けると、Googleが lastmod 自体を信用しなくなる。
  const listingURLs = new Set(urls);
  for (const mod of payload.mods || []) {
    if (isIndexableMod(mod)) urls.add(canonicalModURL(mod));
  }
  const rows = Array.from(urls).map((loc) =>
    `  <url>\n    <loc>${escapeXML(loc)}</loc>${releaseDate && listingURLs.has(loc) ? `\n    <lastmod>${releaseDate}</lastmod>` : ""}\n  </url>`,
  );
  const data = {
    xml: `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${rows.join("\n")}\n</urlset>\n`,
    urlCount: urls.size,
  };
  if (derived) derived.sitemap = data;
  return data;
}

function sitemapResponse(payload, derived) {
  const sitemap = buildSitemapData(payload, derived);
  return new Response(sitemap.xml, {
    status: 200,
    headers: {
      "content-type": "application/xml; charset=UTF-8",
      "cache-control": `public, max-age=0, s-maxage=${PAGE_CACHE_TTL}`,
      "x-jtrans-worker": "1",
      "x-jtrans-sitemap-urls": String(sitemap.urlCount),
      ...SECURITY_HEADERS,
    },
  });
}

function escapeXML(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function modKeyCountText(payload, mod) {
  if (Number.isFinite(mod?.translationKeys)) return `${formatInteger(mod.translationKeys)}件`;
  const byVersion = mod?.translationKeysByVersion;
  if (byVersion && typeof byVersion === "object") {
    const bits = (payload.versions || [])
      .map((version) => Number.isFinite(byVersion?.[version.key])
        ? `${version.label} ${formatInteger(byVersion[version.key])}件`
        : null)
      .filter(Boolean);
    if (bits.length) return bits.join(" / ");
  }
  return "未集計";
}

function modNamespacesForVersion(mod, versionKey) {
  const byVersion = mod?.namespacesByVersion?.[versionKey];
  if (Array.isArray(byVersion) && byVersion.length) return byVersion;
  return Array.isArray(mod?.namespaces) ? mod.namespaces : [];
}

function modModesForVersion(mod, versionKey) {
  return Array.isArray(mod?.translationMode?.[versionKey]) ? mod.translationMode[versionKey] : [];
}

function sourceLinks(mod) {
  const out = [];
  const cf = mod?.source?.curseforge;
  if (cf) {
    const projects = Array.isArray(cf.projects)
      ? cf.projects
      : cf.projectId != null ? [{ projectId: cf.projectId }] : [];
    for (const project of projects) {
      if (project?.projectId == null) continue;
      out.push({
        // 複数プロジェクトのときだけIDを添えて区別する
        label: projects.length > 1 ? `CurseForge（ID ${project.projectId}）` : "CurseForge",
        href: `https://www.curseforge.com/projects/${encodeURIComponent(project.projectId)}`,
      });
    }
  }
  const mr = mod?.source?.modrinth;
  if (mr?.projectId) {
    out.push({
      label: "Modrinth",
      href: `https://modrinth.com/mod/${encodeURIComponent(mr.projectId)}`,
    });
  }
  const maven = mod?.source?.maven;
  if (maven?.repository) {
    const repository = safeExternalURL(maven.repository);
    if (repository) out.push({ label: "公式Maven / 配布元", href: repository });
  }
  return out;
}

function relatedMods(derived, mod, limit = 8) {
  if (!derived || !mod) return [];
  const cacheKey = `${mod.id || mod.name || ""}\u0000${limit}`;
  const cached = derived.relatedCache.get(cacheKey);
  if (cached) return cached;

  const currentName = String(mod.name || "").toLowerCase();
  const words = currentName.split(/[^a-z0-9]+/).filter((word) => word.length >= 4);
  const base = currentName.split(/[:\-]/)[0].trim();
  const top = [];
  const compare = (a, b) => b.score - a.score || String(a.mod.name || "").localeCompare(String(b.mod.name || ""));

  for (const profile of derived.relatedProfiles) {
    const candidate = profile.mod;
    if (!candidate?.id || candidate.id === mod.id) continue;
    let score = base.length >= 4 && profile.name.startsWith(base) ? 8 : 0;
    for (const word of words) if (profile.name.includes(word)) score += 2;
    if (score <= 0) continue;

    const entry = { mod: candidate, score };
    let at = top.length;
    for (let i = 0; i < top.length; i++) {
      if (compare(entry, top[i]) < 0) {
        at = i;
        break;
      }
    }
    top.splice(at, 0, entry);
    if (top.length > limit) top.pop();
  }

  const result = top.map((entry) => entry.mod);
  derived.relatedCache.set(cacheKey, result);
  return result;
}

function modeLabel(modes) {
  return modes.map((mode) => mode === "lang" ? "言語ファイル" : mode === "hardcoded" ? "ハードコード" : mode).join("、");
}
function crumbs(...items) {
  const links = [["jtrans", "/"], ...items];
  return `<nav class="crumbs" aria-label="パンくず">${links.map(([label, href]) => href ? `<a href="${href}">${escapeHTML(label)}</a>` : `<span aria-current="page">${escapeHTML(label)}</span>`).join('<span aria-hidden="true">/</span>')}</nav>`;
}
function linkRows(entries) {
  return `<ul class="rows">${entries.map(([name, href, side = ""]) => `<li><a class="row" href="${href}"><b>${escapeHTML(name)}</b>${side ? `<span>${escapeHTML(side)}</span>` : ""}</a></li>`).join("")}</ul>`;
}
// 英語の原文と訳を左右に並べる表。MODページとMODパックのページで共通
function pairTable(entries) {
  return `<table class="pairs"><thead><tr><th>英語</th><th>日本語</th></tr></thead><tbody>${entries.map((entry) => `<tr><td lang="en">${escapeHTML(entry.en)}</td><td lang="ja">${escapeHTML(entry.ja)}</td></tr>`).join("")}</tbody></table>`;
}
function breakdownList(items) {
  return `<dl class="breakdown">${items.map(([label, value]) => `<div><dt>${label}</dt><dd>${escapeHTML(String(value))}</dd></div>`).join("")}</dl>`;
}

function renderModPage(payload, mod, derived) {
  const versions = Array.isArray(payload.versions) ? payload.versions : [];
  const loaders = payload.loaders || {};
  const supportRows = versions
    .map((version) => {
      const codes = Array.isArray(mod?.[version.key]) ? mod[version.key] : [];
      // 対応LoaderがないMinecraft版は表に出さない。global namespace は
      // 対応版で共通利用するためのfallbackであり、未対応版を増やす根拠ではない。
      if (!codes.length) return "";
      const modes = modModesForVersion(mod, version.key);
      const versionKeys = versionTranslationKeys(mod, version.key, versions);
      const perVersionKeys = Number.isFinite(versionKeys)
        ? `${formatInteger(versionKeys)}件`
        : "未集計";
      const loaderText = codes.map((code) => loaders?.[code]?.label || code).join("、");
      const versionURL = `/minecraft/${encodeURIComponent(version.label)}/`;
      return `<tr><th><a href="${versionURL}">${escapeHTML(version.label)}</a></th><td data-label="MODローダー">${escapeHTML(loaderText)}</td><td data-label="翻訳方式">${escapeHTML(modeLabel(modes) || "未記録")}</td><td data-label="翻訳項目">${escapeHTML(perVersionKeys)}</td></tr>`;
    })
    .filter(Boolean)
    .join("");
  const source = sourceLinks(mod);
  const related = relatedMods(derived, mod);
  const versionText = versions
    .filter((version) => Array.isArray(mod?.[version.key]) && mod[version.key].length)
    .map((version) => version.label)
    .join(" / ") || "対応バージョン未記録";
  const canonical = canonicalModURL(mod);
  const releaseVersion = payload.release?.version ? `v${payload.release.version}` : "最新版";
  const supportedVersions = versions.filter((version) => Array.isArray(mod?.[version.key]) && mod[version.key].length);
  // 「a〜b」は間のバージョンが全部対応しているときだけ使う（飛び飛びなら並べる）
  const indexes = supportedVersions.map((version) => versions.indexOf(version));
  const contiguous = indexes.every((value, i) => i === 0 || value === indexes[i - 1] + 1);
  const labels = supportedVersions.map((version) => version.label);
  const versionRange = labels.length <= 1
    ? labels[0] || ""
    : contiguous
      ? `${labels[0]}〜${labels[labels.length - 1]}`
      : labels.length <= 3 ? labels.join(" / ") : "";
  // タイトル用：飛び飛びで4つ以上なら数だけ
  const titleRange = versionRange ? `Minecraft ${versionRange} 対応` : labels.length ? `Minecraft ${labels.length}バージョン対応` : "";
  const loaderNames = Array.from(new Set(supportedVersions.flatMap((version) => mod[version.key].map((code) => loaders?.[code]?.label || code))));
  const modName = normalizeJtransBrand(mod.name);
  // 検索結果に出る説明文：何をすれば日本語になるか → 対応環境 → このページで分かること
  const disableNs = Array.from(new Set(versions.flatMap((version) => modNamespacesForVersion(mod, version.key)))).filter((ns) => ns && ns !== "minecraft").join(",");
  const sampleData = modSamples(mod);
  const samples = Array.isArray(sampleData?.samples) ? sampleData.samples : [];
  // 原文との組みが作れない（少なすぎる）MODは、日本語だけを載せる
  const pairs = (MOD_PAIRS[mod.id] || []).map(([en, ja]) => ({ en, ja }));
  // 検索結果に出る説明文。実際の訳を入れて、ページごとに中身が違うようにする。件数は対応環境の表のいちばん多い版に合わせる
  const count = Math.max(0, ...supportedVersions.map((version) => versionTranslationKeys(mod, version.key, versions) || 0)) || mod.translationKeys || sampleData?.keys;
  const brief = pairs.filter((pair) => pair.en.length <= 34 && pair.ja.length <= 18 && !/[「」]/.test(pair.ja)).slice(0, 2);
  const names = samples.filter((entry) => entry.kind !== "説明文" && entry.ja.length <= 24).slice(0, 2);
  // 検索結果では120文字ほどで切れるので、大事なことを先に書き、訳の例は最後に置く
  const where = labels.length ? `（Minecraft ${versionRange || `${labels[0]}〜${labels[labels.length - 1]}のうち${labels.length}バージョン`}に対応）` : "";
  const shown = brief.length
    ? `たとえば${brief.map((pair) => `「${pair.en}」は「${pair.ja}」`).join("、")}と訳しています。`
    : names.length ? `${names.map((entry) => `「${entry.ja}」`).join("")}などの訳を収録しています。` : "";
  const description = `${modName}の日本語化${where}。翻訳MOD「jtrans」を一緒に入れると、${count > 1 ? `${formatInteger(count)}件の英語` : "表示"}が日本語になります。${shown}`;
  const examples = pairs.length && pairs.length >= Math.min(3, samples.length) ? pairTable(pairs) : `<ul class="examples">${samples.map((entry) => `<li>${escapeHTML(entry.ja)}</li>`).join("")}</ul>`;
  // 種類が分からない訳が半分を超えるときは、内訳を見せても役に立たないので出さない
  const kinds = Array.isArray(sampleData?.breakdown) ? sampleData.breakdown : [];
  const breakdown = (kinds.find(([label]) => label === "その他")?.[1] || 0) > sampleData?.keys / 2 ? [] : kinds;
  const samplesHTML = samples.length || pairs.length
    ? `<section class="panel"><div class="section-head"><h2>翻訳例</h2></div>${examples}${breakdown.length ? breakdownList(breakdown.map(([label, count]) => [escapeHTML(label), formatInteger(count)])) : ""}</section>`
    : "";
  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebPage",
        "@id": canonical,
        "url": canonical,
        "name": `${normalizeJtransBrand(mod.name)} 日本語化 | jtrans`,
        "description": description,
        "inLanguage": "ja",
        "isPartOf": { "@id": "https://jtrans.aoiserver.com/#website" },
        "dateModified": payload.release?.date || undefined,
      },
      {
        "@type": "BreadcrumbList",
        "itemListElement": [
          { "@type": "ListItem", "position": 1, "name": "jtrans", "item": "https://jtrans.aoiserver.com/" },
          { "@type": "ListItem", "position": 2, "name": "対応MOD", "item": "https://jtrans.aoiserver.com/#supportedMods" },
          { "@type": "ListItem", "position": 3, "name": normalizeJtransBrand(mod.name), "item": canonical },
        ],
      },
    ],
  };
  const notes = Array.isArray(mod.notes) ? mod.notes : [];
  const body = `${crumbs(["対応MOD", "/#supportedMods"], [mod.name])}
    <div class="page-head"><h1>${escapeHTML(mod.name)}の日本語化</h1><p class="lede">jtransを一緒に入れると、${escapeHTML(mod.name)}の表示が日本語になります。<a class="keep" href="/guide/minecraft-mod-japanese/">入れ方を見る</a></p></div>
    ${samplesHTML}
    <section class="panel"><div class="section-head"><h2>対応環境</h2>${mod.addedIn ? `<p>jtrans v${escapeHTML(mod.addedIn)}で追加</p>` : ""}</div><table class="support"><thead><tr><th>バージョン</th><th>MODローダー</th><th>翻訳方式</th><th>翻訳項目</th></tr></thead><tbody>${supportRows}</tbody></table>${disableNs ? `<details><summary>このMODだけ翻訳を止める</summary>${disableSteps(mod.name)}<p>設定ファイルで止める場合は、<code>config/jtrans/translation-control.properties</code> に <code>disabledMods=${escapeHTML(disableNs)}</code> と書きます。</p></details>` : ""}</section>
    ${source.length ? `<section class="panel"><div class="section-head"><h2>配布元</h2></div><div class="sources">${source.map((entry) => `<a class="button" href="${escapeURL(entry.href)}" target="_blank" rel="noopener noreferrer">${escapeHTML(entry.label)}</a>`).join("")}</div></section>` : ""}
    ${notes.length ? `<section class="panel"><div class="section-head"><h2>対応メモ</h2></div><ul class="notes">${notes.map((note) => `<li>${escapeHTML(note)}</li>`).join("")}</ul></section>` : ""}
    ${related.length ? `<section class="panel"><div class="section-head"><h2>関連する対応MOD</h2></div>${linkRows(related.map((entry) => [entry.name, `/mods/${encodeURIComponent(entry.id)}/`]))}</section>` : ""}`;
  return renderShell({
    title: `${modName} 日本語化${titleRange ? ` | ${titleRange}` : ""} - jtrans`,
    description,
    canonical,
    body,
    jsonLd,
    robots: isIndexableMod(mod) ? "index,follow" : "noindex,follow",
  });
}

// 左の列に並べるバージョンの数字。トップとバージョン別ページで共通
function versionLinks(payload, derived, currentKey, withMark = false) {
  return payload.versions.map((version) => `<a class="ver" href="/minecraft/${encodeURIComponent(version.label)}/" data-version="${escapeHTML(version.label)}"${version.key === currentKey ? ' aria-current="true"' : ""}>${withMark && version.key === currentKey ? `<img class="mark" src="${ASSETS.jtransMon}" width="40" height="40" alt="">` : ""}<b>${escapeHTML(version.label)}</b>${formatInteger(derived.modsByVersion.get(version.key)?.length || 0)} MOD</a>`).join("");
}

function renderMinecraftLanding(payload, resolved, derived) {
  const { version, loaderCode, loader } = resolved;
  const mods = getLandingMods(derived, version.key, loaderCode);
  const loaderLabel = loaderCode ? (loader?.label || loaderCode) : "全Loader";
  const pageName = loaderCode
    ? `Minecraft ${version.label} ${loaderLabel} MOD 日本語化`
    : `Minecraft ${version.label} MOD 日本語化`;
  const canonical = `https://jtrans.aoiserver.com/minecraft/${encodeURIComponent(version.label)}/${loaderCode ? loaderSlug(loader?.label, loaderCode) + "/" : ""}`;
  const list = linkRows(mods.map((mod) => [
    mod.name,
    `/mods/${encodeURIComponent(mod.id)}/`,
    (mod[version.key] || []).map((code) => payload.loaders?.[code]?.label || code).join("、"),
  ]));
  const base = `/minecraft/${encodeURIComponent(version.label)}/`;
  const supported = derived?.supportedLoadersByVersion?.get(version.key);
  const tabs = [["", "すべて", base], ...Object.entries(payload.loaders || {})
    .filter(([code]) => !supported || supported.has(code))
    .map(([code, item]) => [code, item?.label || code, `${base}${loaderSlug(item?.label, code)}/`])]
    .map(([code, label, href]) => `<a class="tab" href="${href}"${code === (loaderCode || "") ? ' aria-current="page"' : ""}>${escapeHTML(label)}</a>`)
    .join("");
  const description = `${pageName}の対応一覧。jtransで日本語化できる${formatInteger(mods.length)}件のMODと、それぞれのMODローダーを確認できます。`;
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    "name": pageName,
    "url": canonical,
    "description": description,
    "inLanguage": "ja",
    "dateModified": payload.release?.date || undefined,
  };
  const body = `${crumbs(loaderCode ? [`Minecraft ${version.label}`, base] : [`Minecraft ${version.label}`], ...(loaderCode ? [[loaderLabel]] : []))}
    <div class="page-head"><h1>${escapeHTML(pageName)}</h1></div>
    <div class="landing">
      <nav class="vers" aria-label="Minecraftのバージョン">${versionLinks(payload, derived, version.key, true)}</nav>
      <section><form class="find" action="/#supportedMods" role="search"><input type="hidden" name="mc" value="${escapeHTML(version.label)}">${loaderCode ? `<input type="hidden" name="loader" value="${escapeHTML(loaderLabel)}">` : ""}<input class="search" type="search" name="q" placeholder="${escapeHTML(version.label)}のMODを検索" aria-label="${escapeHTML(version.label)}のMODを検索" autocomplete="off" enterkeyhint="search" required><button class="button" type="submit">検索</button></form><nav class="tabs" aria-label="MODローダー">${tabs}</nav><h2 class="sr-only">対応MOD一覧</h2>${list}</section>
    </div>`;
  // ローダー別ページ（/minecraft/1.20.1/forge/ など）はバージョン別ページの部分集合で、
  // ほぼ同じMOD一覧の繰り返しになるため noindex にしてサイトマップからも外す（2026-12-04）。
  return renderShell({ title: `${pageName} | jtrans`, description, canonical, body, jsonLd, script: ASSETS.landingJs, robots: loaderCode ? "noindex,follow" : "index,follow" });
}

function renderModpackPage(payload, pack) {
  const data = MODPACK_SAMPLES?.[pack.id] || null;
  const samples = Array.isArray(data?.samples) ? data.samples : [];
  const mc = asList(pack.minecraft);
  const loaders = modpackLoaders(payload, pack);
  const canonical = modpackURL(pack);
  const name = String(pack.name);
  const stats = [];
  const questCount = data?.counts?.find(([k]) => k === "クエスト")?.[1] || pack.questTextOccurrences || pack.questLanguageKeys;
  const uiCount = data?.counts?.find(([k]) => k === "画面・メニュー")?.[1] || pack.uiSourceStrings;
  if (questCount) stats.push(["クエスト文", `${formatInteger(questCount)}件`]);
  if (uiCount) stats.push(["独自画面・メニュー", `${formatInteger(uiCount)}件`]);
  if (pack.standardLangKeys) stats.push(["同梱MODの追加訳", `${formatInteger(pack.standardLangKeys)}件`]);
  if (pack.packVersion) stats.push(["対応パック版", String(pack.packVersion)]);
  const chapters = pack.questChapters && typeof pack.questChapters === "object" ? Object.entries(pack.questChapters).filter(([, n]) => Number.isFinite(n)) : [];
  const what = [questCount ? "クエスト" : "", uiCount ? "独自の画面" : ""].filter(Boolean).join("と") || "独自の表示";
  const description = `${name}を日本語化するには、翻訳MOD「jtrans」を入れるだけ。${what}の英語を日本語にします${questCount ? `（クエスト文${formatInteger(questCount)}件）` : ""}。Minecraft ${mc.join(" / ") || "—"}${loaders.length ? `（${loaders.join(" / ")}）` : ""}${pack.packVersion ? `・パック版 ${pack.packVersion}` : ""}に対応。`;
  const sampleHTML = samples.length
    ? `<section class="panel"><div class="section-head"><h2>翻訳例</h2></div>${pairTable(samples)}</section>`
    : "";
  const notes = (Array.isArray(pack.notes) ? pack.notes : []).filter((n) => typeof n === "string" && n.trim());
  const others = modpackList(payload).filter((other) => other.id !== pack.id);
  const facts = [["Minecraft", mc.join("、") || "—"], ...(loaders.length ? [["MODローダー", loaders.join("、")]] : []), ...stats];
  const body = `${crumbs(["MODパック", "/modpacks/"], [name])}
    <div class="page-head"><h1>${escapeHTML(name)}の日本語化</h1><p class="lede">jtransを入れると、${escapeHTML(name)}の${escapeHTML(what)}が日本語になります。<a class="keep" href="/guide/minecraft-mod-japanese/">入れ方を見る</a></p></div>
    ${sampleHTML}
    <section class="panel"><div class="section-head"><h2>対応内容</h2></div>${breakdownList(facts)}${notes.length ? `<ul class="notes">${notes.map((n) => `<li>${escapeHTML(n)}</li>`).join("")}</ul>` : ""}${chapters.length ? `<details><summary>クエストの章ごとの件数（${formatInteger(chapters.length)}章）</summary>${breakdownList(chapters.map(([id, n]) => [`<code>${escapeHTML(id)}</code>`, formatInteger(n)]))}</details>` : ""}${pack.settingsName ? `<p class="note">jtransの設定画面では「${escapeHTML(pack.settingsName)}」と表示されます。</p>` : ""}</section>
    <section class="panel"><div class="section-head"><h2>ほかの対応MODパック</h2></div>${linkRows(others.map((other) => [other.name, `/modpacks/${encodeURIComponent(other.id)}/`]))}</section>`;
  return renderShell({
    title: `${name} 日本語化 | MODパックのクエスト翻訳 - jtrans`,
    description,
    canonical,
    body,
    robots: isIndexableModpack(pack) ? "index,follow" : "noindex,follow",
    jsonLd: {
      "@context": "https://schema.org",
      "@graph": [
        { "@type": "WebPage", "@id": canonical, "url": canonical, "name": `${name} 日本語化 | jtrans`, "description": description, "inLanguage": "ja", "isPartOf": { "@id": "https://jtrans.aoiserver.com/#website" }, "dateModified": payload.release?.date || undefined },
        { "@type": "BreadcrumbList", "itemListElement": [
          { "@type": "ListItem", "position": 1, "name": "jtrans", "item": "https://jtrans.aoiserver.com/" },
          { "@type": "ListItem", "position": 2, "name": "MODパック", "item": "https://jtrans.aoiserver.com/modpacks/" },
          { "@type": "ListItem", "position": 3, "name": name, "item": canonical },
        ] },
      ],
    },
  });
}

function renderModpackIndex(payload) {
  const packs = modpackList(payload);
  const canonical = "https://jtrans.aoiserver.com/modpacks/";
  const cell = (label, value) => `<td data-label="${label}"${value ? "" : " data-empty"}>${escapeHTML(value ? String(value) : "—")}</td>`;
  const rows = packs.map((pack) => {
    const data = MODPACK_SAMPLES?.[pack.id];
    const quest = data?.counts?.find(([k]) => k === "クエスト")?.[1] || pack.questTextOccurrences || pack.questLanguageKeys || 0;
    const ui = data?.counts?.find(([k]) => k === "画面・メニュー")?.[1] || pack.uiSourceStrings || 0;
    return `<tr><th><a href="/modpacks/${encodeURIComponent(pack.id)}/">${escapeHTML(pack.name)}</a></th><td data-label="Minecraft">${escapeHTML(asList(pack.minecraft).join("、") || "—")}</td>${cell("パック版", pack.packVersion)}${cell("クエスト文", quest && `${formatInteger(quest)}件`)}${cell("独自画面", ui && `${formatInteger(ui)}件`)}</tr>`;
  }).join("");
  const description = `jtransが日本語化に対応しているMinecraftのMODパック${formatInteger(packs.length)}件の一覧。クエスト文や独自画面をどこまで翻訳しているか、対応しているパックの版を確認できます。`;
  const body = `${crumbs(["MODパック"])}
    <div class="page-head"><h1>MODパックの日本語化</h1><p class="lede">jtransは、パック独自のクエスト文や画面も日本語にします。<a class="keep" href="/guide/minecraft-mod-japanese/">入れ方を見る</a></p></div>
    <section class="panel"><div class="section-head"><h2>対応しているMODパック</h2><p>${formatInteger(packs.length)}件</p></div><table class="packs"><thead><tr><th>MODパック</th><th>Minecraft</th><th>パック版</th><th>クエスト文</th><th>独自画面</th></tr></thead><tbody>${rows}</tbody></table><p class="note">一覧にないパックでも、入っているMODの表示は、jtransが対応しているMODなら日本語になります。</p></section>`;
  return renderShell({
    title: "MODパックの日本語化 | 対応パック一覧 - jtrans",
    description,
    canonical,
    body,
    jsonLd: { "@context": "https://schema.org", "@type": "CollectionPage", "@id": canonical, "url": canonical, "name": "MODパックの日本語化 | jtrans", "description": description, "inLanguage": "ja" },
  });
}

// 設定画面を翻訳しているシェーダーパックの一覧。データは scripts/shaders/make_shaders.py が jar から作る
function renderShadersPage() {
  const canonical = "https://jtrans.aoiserver.com/shaders/";
  const total = SHADERS.reduce((sum, item) => sum + item.count, 0);
  const description = `jtransは、${SHADERS.length}種類のMinecraftシェーダーパックの設定画面を日本語にします。BSL ShadersやComplementary Shadersなど、対応シェーダーの一覧と翻訳例を載せています。`;
  const row = (item) => {
    const reading = readingOf(item.name, READINGS);
    const head = `<b>${escapeHTML(item.name)}</b><span>${formatInteger(item.count)}件</span>`;
    const link = item.url ? `<p class="note"><a href="${escapeURL(item.url)}" target="_blank" rel="noopener noreferrer">${item.url.includes("modrinth") ? "Modrinth" : "CurseForge"}で見る</a></p>` : "";
    const pairs = item.samples.length ? `<table class="pairs"><thead><tr><th>英語</th><th>日本語</th></tr></thead><tbody>${item.samples.map(([en, ja]) => `<tr><td lang="en">${escapeHTML(en)}</td><td lang="ja">${escapeHTML(ja)}</td></tr>`).join("")}</tbody></table>` : "";
    return `<li id="${escapeHTML(item.id)}"${reading ? ` data-reading="${escapeHTML(reading)}"` : ""}>${pairs || link ? `<details><summary class="row">${head}</summary>${pairs}${link}</details>` : `<div class="row">${head}</div>`}</li>`;
  };
  const body = `${crumbs(["シェーダー"])}
    <div class="page-head"><h1>シェーダーの日本語化</h1><p class="lede">jtransは、シェーダーパックの設定画面も日本語にします。項目名、選択肢、説明文が対象です。</p></div>
    <section class="panel"><div class="section-head"><h2>使い方</h2></div><p>IrisかOculusでシェーダーを使っている環境に、jtransを入れるだけです。シェーダーパックのファイルは変更しません。</p><ul class="notes"><li>OptiFineには対応していません。</li><li>シェーダーにもともと入っている日本語は、そのまま使います。</li><li>シェーダーの更新で英語の文が変わった項目は、次のjtransの更新まで英語で表示されます。</li></ul></section>
    <section class="panel"><div class="section-head"><h2>対応シェーダー</h2><p>${formatInteger(SHADERS.length)}種類、${formatInteger(total)}件の訳</p><p>名前を押すと、翻訳例を見られます</p></div>
      <div><input class="search" id="search" type="search" placeholder="シェーダー名で検索" aria-label="シェーダー名で検索" autocomplete="off" enterkeyhint="search">
      <p class="note" id="none" hidden>条件に合うシェーダーはありません</p>
      <ol class="rows shaders">${SHADERS.map(row).join("")}</ol></div>
    </section>`;
  return renderShell({
    title: `Minecraftシェーダーの設定画面を日本語化 | 対応${SHADERS.length}種類 - jtrans`,
    description, canonical, body, script: ASSETS.shadersJs,
    jsonLd: { "@context": "https://schema.org", "@type": "CollectionPage", "@id": canonical, "url": canonical, "name": "シェーダーの日本語化", "description": description, "inLanguage": "ja" },
  });
}

// modsフォルダを選ぶと、日本語になるMODを一覧にするページ。処理は src/assets/check.js
function renderCheckPage(payload) {
  const canonical = "https://jtrans.aoiserver.com/check/";
  const description = "modsフォルダを選ぶと、入れているMinecraftのMODのうち、jtransで日本語になるものを一覧で表示します。ファイルは送信せず、ブラウザの中だけで調べます。";
  const tabs = (id, label, items) => `<div class="tabs" id="${id}" role="group" aria-label="${label}">${items.map((item) => `<button class="tab" type="button" aria-pressed="false">${escapeHTML(item)}</button>`).join("")}</div>`;
  const body = `${crumbs(["まとめて調べる"])}
    <div class="page-head"><h1>MODをまとめて調べる</h1><p class="lede">modsフォルダを選ぶと、jtransで日本語になるMODを一覧にします。</p></div>
    <div id="check" data-latest="${escapeHTML(payload.release?.version || "")}" data-home="${DOWNLOAD}">
      <section class="panel"><div class="section-head"><h2>フォルダを選ぶ</h2></div>
        <div class="pick"><button class="button" id="folderButton" type="button">modsフォルダを選ぶ</button><button class="button" id="filesButton" type="button">jarファイルを選ぶ</button></div>
        <input id="folder" type="file" webkitdirectory multiple hidden><input id="files" type="file" accept=".jar" multiple hidden>
        <p class="note phone">modsフォルダのあるパソコンで、このページを開いてください。</p>
        <p class="note drop">フォルダをこのページにドラッグ＆ドロップしても調べられます。</p>
        <p class="note">ファイルはどこにも送信しません。ブラウザの確認画面に「アップロード」と出ることがありますが、中身を読むのはこのブラウザの中だけです。</p>
        <p class="state" id="state" role="status"></p>
      </section>
      <div id="result" tabindex="-1" hidden>
        <section class="panel"><div class="section-head"><h2>調べた環境</h2><p>違うときは選び直してください</p></div>
          ${tabs("versions", "Minecraftのバージョン", payload.versions.map((version) => version.label))}
          ${tabs("loaders", "MODローダー", Object.values(payload.loaders).map((loader) => loader.label))}
        </section>
        <section class="panel"><div class="section-head"><h2>結果</h2></div><p class="total" id="summary"></p><p class="note" id="jtrans" hidden><span></span> <a href="${DOWNLOAD}" target="_blank" rel="noopener noreferrer">CurseForgeでダウンロード</a></p><div id="groups"></div></section>
      </div>
      <noscript><p>このページを使うには、JavaScriptを有効にしてください。</p></noscript>
    </div>`;
  return renderShell({
    title: "入れているMODが日本語になるかまとめて調べる - jtrans",
    description, canonical, body, script: ASSETS.checkJs,
    jsonLd: { "@context": "https://schema.org", "@type": "WebPage", "@id": canonical, "url": canonical, "name": "MODをまとめて調べる", "description": description, "inLanguage": "ja" },
  });
}

// 導入ガイドの手順。ボタンの名前は2026-12に各アプリの公式の説明と翻訳ファイルで確認した
const JAR = '<a href="https://www.curseforge.com/minecraft/mc-mods/jtrans" target="_blank" rel="noopener noreferrer">CurseForge</a>から、最新のjtransをダウンロードする';
const INSTALL = [
  ["CurseForgeアプリ", [
    '<a href="https://www.curseforge.com/minecraft/mc-mods/jtrans" target="_blank" rel="noopener noreferrer">CurseForgeのjtransのページ</a>を開き、「Install」を押す',
    "アプリが開いたら、遊んでいるプロファイルを選ぶ",
    "「Play」を押して起動する",
  ], "配布されているMODパックに入れるときは、先に「Play」の横の「︙」→「Profile Options」を開き、「Allow content management for this profile」にチェックを入れます。チェックを入れている間は、MODパックを更新できません。"],
  ["Prism Launcher", [
    JAR,
    "遊んでいる起動構成を選び、「編集」（Edit）を押す",
    "「Mod」（Mods）の「ファイルを追加」（Add File）で、ダウンロードしたファイルを選ぶ",
    "起動する",
  ]],
  ["Modrinth App", [
    JAR,
    "遊んでいるインスタンスを開き、「Play」の横の「︙」→「フォルダーを開く」（Open folder）を押す",
    "<code>mods</code> フォルダに、ダウンロードしたファイルを入れる",
    "「Play」を押して起動する",
  ], "jtransはModrinthでは配布していないので、アプリの中で検索しても出てきません。"],
  ["Minecraft公式ランチャー", [
    JAR,
    "次のフォルダを開く<br>Windows：<kbd>Windows</kbd>＋<kbd>R</kbd> を押し、<code>%appdata%\\.minecraft</code> と入力してEnterを押す<br>Mac：Finderの「移動」→「フォルダへ移動」で、<code>~/Library/Application Support/minecraft</code> と入力する",
    "<code>mods</code> フォルダに、ダウンロードしたファイルを入れる。なければ <code>mods</code> という名前で作る",
    "ランチャーで、ForgeやFabricなどを入れた起動構成を選んで起動する",
  ], "起動構成でゲームディレクトリを変えているときは、そのフォルダの中の <code>mods</code> に入れます。"],
];

// jtransの設定画面で、MODごとに翻訳を止める手順。画面の文言は jar の com.jtrans.control.NativeGui に合わせる
function disableSteps(name = "") {
  const search = name ? `「${escapeHTML(name)}」と入力し` : "止めたいMODの名前を入力し";
  return `<ol class="steps"><li><span>Minecraftの「設定」を開き、「All Japanese Translate」を押します。</span></li><li><span>「MOD名・IDで検索」に${search}、右の「ON」を押して「OFF」にします。</span></li><li><span>「保存」を押し、Minecraftを再起動します。</span></li></ol>`;
}

function renderTroubleshootPage(payload) {
  const canonical = "https://jtrans.aoiserver.com/guide/troubleshooting/";
  const versions = (payload.versions || []).map((v) => v.label).filter(Boolean);
  const loaders = Object.values(payload.loaders || {}).map((l) => l?.label).filter(Boolean);
  const untranslated = (Array.isArray(payload.intentionallyUntranslated) ? payload.intentionallyUntranslated : []).filter((n) => typeof n === "string" && n.trim());
  const comments = "https://www.curseforge.com/minecraft/mc-mods/jtrans/comments";
  const description = "jtransを入れてもMinecraftのMODが日本語にならないときの確認ポイント。ゲームの言語設定、対応バージョン、英語が残る表示、特定のMODだけ翻訳を止める方法、誤訳の報告先をまとめています。";
  const body = `${crumbs(["導入ガイド", "/guide/minecraft-mod-japanese/"], ["日本語にならないとき"])}
    <div class="page-head"><h1>MODが日本語にならないとき</h1><p class="lede">jtransを入れても英語のままの表示があるときに、上から順に確かめてください。</p></div>
    <section class="panel"><div class="section-head"><h2>1. ゲームの言語を日本語にする</h2></div><p>jtransの翻訳は、Minecraftの言語が「日本語」のときに使われます。タイトル画面の「設定」→「言語」で日本語を選んでください。</p></section>
    <section class="panel"><div class="section-head"><h2>2. 遊んでいる環境に対応しているか</h2></div><p>jtransは1つのjarで、Minecraft ${escapeHTML(versions.join(" / "))}、${escapeHTML(loaders.join(" / "))}に対応しています（使えるMODローダーはバージョンによって違います）。また、どのMODをどこまで訳しているかはバージョンごとに違います。<a href="/">トップの検索</a>か、バージョン別の一覧（${versions.map((v) => `<a href="/minecraft/${encodeURIComponent(v)}/">${escapeHTML(v)}</a>`).join("・")}）で、遊んでいるMODとバージョンの組み合わせを確かめてください。</p></section>
    <section class="panel"><div class="section-head"><h2>3. 一部だけ英語が残る</h2></div><p>MODの作りによっては、言語ファイルを使わずにプログラムへ直接書かれた文章（ハードコード）や、その場で組み立てられる表示があります。ハードコードされた文章の翻訳はForge / NeoForgeのみ対応です。MODが更新されて文章が変わった場合も、次のjtransの更新までは英語に戻ることがあります。</p>${untranslated.length ? `<p>次のものは、意図して英語のままにしています。</p><ul class="notes">${untranslated.map((n) => `<li>${escapeHTML(normalizeJtransBrand(n))}</li>`).join("")}</ul>` : ""}</section>
    <section class="panel"><div class="section-head"><h2>4. 特定のMODだけ翻訳を止めたい</h2></div><p>ゲーム内の設定画面から、MODごとに止められます。jtransの翻訳だけが止まり、MOD本来の表示に戻ります。</p>${disableSteps()}<details><summary>設定ファイルで止める</summary><p><code>config/jtrans/translation-control.properties</code> の <code>disabledMods=</code> の後ろに、MODのIDをカンマ区切りで書き、Minecraftを再起動します。このファイルは、jtransを入れて一度起動すると作られます。</p><pre><code>disabledMods=cataclysm,obscure_api</code></pre></details></section>
    <section class="panel"><div class="section-head"><h2>5. MODパックのクエストが英語のまま</h2></div><p>クエスト文や独自の画面の翻訳は、jtransが対応しているMODパックだけです。<a href="/modpacks/">対応MODパックの一覧</a>で、パックの名前と版を確かめてください。一覧にないパックでも、同梱されたMODの表示はjtransの対応範囲で日本語になります。</p></section>
    <section class="panel"><div class="section-head"><h2>6. 誤訳・未翻訳を報告する</h2></div><p>直してほしい訳や、対応してほしいMODは、CurseForgeのコメント欄へお願いします。MOD名・Minecraftのバージョン・該当の文章があると確認が早くなります。</p><a class="button" href="${comments}" target="_blank" rel="noopener noreferrer">コメント欄を開く</a></section>
`;
  return renderShell({
    title: "Minecraft MODが日本語にならないときの確認ポイント - jtrans",
    description,
    canonical,
    body,
    jsonLd: {
      "@context": "https://schema.org",
      "@type": "Article",
      "headline": "MODが日本語にならないとき",
      "description": description,
      "mainEntityOfPage": canonical,
      "inLanguage": "ja",
      "dateModified": payload.release?.date || undefined,
      "author": { "@type": "Person", "name": "aoityou" },
    },
  });
}

function renderGuidePage(payload) {
  const modCount = Number.isFinite(payload.stats?.modCount) ? payload.stats.modCount : (payload.mods || []).length;
  const versions = (payload.versions || []).map((v) => v.label).filter(Boolean);
  const canonical = "https://jtrans.aoiserver.com/guide/minecraft-mod-japanese/";
  const description = `Minecraft MODを日本語化する方法を、CurseForgeアプリ、Prism Launcher、Modrinth App、公式ランチャーごとに説明します。翻訳MOD「jtrans」を入れると、対応する${formatInteger(modCount)}件のMODが日本語になります。`;
  const download = "https://www.curseforge.com/minecraft/mc-mods/jtrans";
  const comments = "https://www.curseforge.com/minecraft/mc-mods/jtrans/comments";
  const samples = [
    ["Applied Energistics 2 のガイド画面", ASSETS.translationBefore, ASSETS.translationAfter, 1920, 1080],
    ["Sodium Extras の設定画面", ASSETS.translationSample06Before, ASSETS.translationSample06After, 1920, 1080],
    ["TerraMining の進行ガイド", ASSETS.translationSample07Before, ASSETS.translationSample07After, 1919, 1078],
  ].filter(([, before, after]) => before && after);
  const compare = samples.map(([name, before, after, w, h]) => `<figure class="compare"><div class="compare-stage" style="--split:50%"><img src="${escapeURL(before)}" alt="${escapeHTML(name)}（導入前・英語）" width="${w}" height="${h}" loading="lazy" decoding="async"><div class="compare-after"><img src="${escapeURL(after)}" alt="${escapeHTML(name)}（jtrans導入後・日本語）" width="${w}" height="${h}" loading="lazy" decoding="async"></div><span class="compare-line" aria-hidden="true"></span><input class="compare-range" type="range" min="0" max="100" value="50" aria-label="${escapeHTML(name)}：導入前と導入後の境目"></div><figcaption>${escapeHTML(name)}<span>左：導入前 / 右：導入後</span></figcaption></figure>`).join("");
  const untranslated = (Array.isArray(payload.intentionallyUntranslated) ? payload.intentionallyUntranslated : [])
    .filter((note) => typeof note === "string" && note.trim());
  const body = `${crumbs(["導入ガイド"])}
    <div class="page-head"><h1>Minecraft MODを日本語化する方法</h1></div>
    <section class="panel"><div class="section-head"><h2>入れ方</h2><p>使っているアプリを選んでください</p></div><div class="apps">${INSTALL.map(([app, steps, note], i) => `<details${i ? "" : " open"}><summary>${app}</summary><ol class="steps">${steps.map((step) => `<li><span>${step}</span></li>`).join("")}</ol>${note ? `<p class="note">${note}</p>` : ""}</details>`).join("")}</div><p class="note">どの手順でも、入れるファイルは同じです。jtransは1つのファイルで、対応しているすべてのバージョンとMODローダーに使えます。</p></section>
    <section class="panel"><div class="section-head"><h2>jtransのほかに必要なもの</h2></div><p>jtransは翻訳だけを入れるMODです。遊びたいMOD本体と、その前提MODは別に入れてください。</p><p>Fabricで使うときは、Fabric APIも必要です。</p></section>
    <section class="panel"><div class="section-head"><h2>起動したら</h2></div><p>タイトル画面の「設定」→「言語」で、日本語を選んでください。jtrans側の設定はいりません。</p><p>日本語にならないときは、<a href="/guide/troubleshooting/">確認ポイント</a>を見てください。</p></section>
    ${compare ? `<section class="panel"><div class="section-head"><h2>翻訳の前後比較</h2></div><div>${compare}</div></section>` : ""}
    <section class="panel"><div class="section-head"><h2>報告・要望</h2></div><p>誤訳・未翻訳の報告や、対応してほしいMODの要望は、CurseForgeのコメント欄へ。MOD名・Minecraftのバージョン・該当の文章があると確認が早くなります。元のMOD作者への問い合わせはご遠慮ください。</p><a class="button" href="${comments}" target="_blank" rel="noopener noreferrer">コメント欄を開く</a>${untranslated.length ? `<details><summary>意図的に翻訳していないもの</summary><ul class="notes">${untranslated.map((note) => `<li>${escapeHTML(normalizeJtransBrand(note))}</li>`).join("")}</ul></details>` : ""}</section>
    <section class="panel"><div class="section-head"><h2>よくある質問</h2></div><dl class="faq"><dt>一覧にない環境でも使えますか？</dt><dd>言語ファイルの翻訳は、一覧にない環境でも反映される場合があります。ただしMOD側の更新で一部が英語に戻ることがあり、ハードコードされた文章の翻訳はForge / NeoForgeのみ対応です。</dd><dt>すべての英語が日本語になりますか？</dt><dd>MODの作りによっては、独自の画面や動的な表示に英語が残る場合があります。</dd><dt>MODパックのクエストも日本語になりますか？</dt><dd>対応しているMODパックでは、クエスト文や独自の画面も日本語になります。<a href="/modpacks/">対応MODパックの一覧</a>から確認できます。</dd><dt>対応MODを探すには？</dt><dd><a href="/">トップの検索</a>か、バージョン別の一覧（${versions.map((v) => `<a href="/minecraft/${encodeURIComponent(v)}/">${escapeHTML(v)}</a>`).join("・")}）から確認できます。</dd></dl></section>`;
  return renderShell({
    title: "Minecraft MODを日本語化する方法 | アプリ別の入れ方 - jtrans",
    description,
    canonical,
    body,
    script: ASSETS.guideJs,
    jsonLd: {
      "@context": "https://schema.org",
      "@type": "Article",
      "headline": "Minecraft MODを日本語化する方法",
      "description": description,
      "mainEntityOfPage": canonical,
      "inLanguage": "ja",
      "dateModified": payload.release?.date || undefined,
      "author": { "@type": "Person", "name": "aoityou" },
    },
  });
}

const DOWNLOAD = "https://www.curseforge.com/minecraft/mc-mods/jtrans";
const MENU = '<a href="/check/">まとめて調べる</a><a href="/modpacks/">MODパック</a><a href="/shaders/">シェーダー</a><a href="/guide/minecraft-mod-japanese/">導入ガイド</a>';
// トップは紋が冒頭にあるので、上部には置かない（withMark = false）。
// 幅がせまいときは上部の帯にリンクが入らないので、すぐ下の .menu に並べる
function siteHeader(withMark) {
  return `<header class="mast"><div class="wrap"><a class="brand" href="/">${withMark ? `<img src="${ASSETS.jtransMon}" width="30" height="30" alt="">` : ""}All Japanese Translate</a><nav aria-label="メニュー">${MENU}<a class="download" href="${DOWNLOAD}" target="_blank" rel="noopener noreferrer"><span class="long">CurseForgeで</span>ダウンロード</a></nav></div></header><nav class="menu wrap" aria-label="ページ一覧">${MENU}</nav>`;
}
function siteFooter() {
  return `<footer class="foot"><div class="wrap"><p>各MODとは独立した非公式の翻訳MODです。<span>© 2026 aoityou</span></p><nav aria-label="フッター">${MENU}<a href="/guide/troubleshooting/">日本語にならないとき</a><a href="${DOWNLOAD}/files/all" target="_blank" rel="noopener noreferrer">更新履歴</a><a href="${DOWNLOAD}/comments" target="_blank" rel="noopener noreferrer">報告・要望</a><a href="https://github.com/AOITYOU/jtrans-data" target="_blank" rel="noopener noreferrer">対応データ</a></nav></div></footer>`;
}

function renderShell({ title, description, canonical, body, jsonLd = null, robots = "index,follow", script = "" }) {
  const structured = jsonLd ? `<script type="application/ld+json">${escapeScriptJSON(JSON.stringify(jsonLd))}</script>` : "";
  return `<!doctype html>
<html lang="ja"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHTML(title)}</title><meta name="description" content="${escapeHTML(description)}"><meta name="robots" content="${escapeHTML(robots)}">${canonical ? `<link rel="canonical" href="${escapeURL(canonical)}">` : ""}
<meta name="theme-color" content="#ffffff"><meta property="og:type" content="website"><meta property="og:site_name" content="All Japanese Translate"><meta property="og:title" content="${escapeHTML(title)}"><meta property="og:description" content="${escapeHTML(description)}">${canonical ? `<meta property="og:url" content="${escapeURL(canonical)}">` : ""}<meta property="og:image" content="https://jtrans.aoiserver.com/og-image-5.png"><meta property="og:locale" content="ja_JP"><meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${escapeHTML(title)}"><meta name="twitter:description" content="${escapeHTML(description)}"><meta name="twitter:image" content="https://jtrans.aoiserver.com/og-image-5.png">
<link rel="icon" href="/favicon.ico?v=2" sizes="any"><link rel="apple-touch-icon" href="/apple-touch-icon.png?v=2">${structured}
${FONT_LINKS}<link rel="stylesheet" href="${ASSETS.base}"><link rel="stylesheet" href="${ASSETS.pages}">${script ? `<script src="${script}" defer${script === ASSETS.landingJs ? ' blocking="render"' : ""}></script>` : ""}</head><body><a class="skip" href="#main">本文へ</a>${siteHeader(true)}<main class="wrap" id="main" tabindex="-1">${body}</main>${siteFooter()}</body></html>`;
}

function escapeScriptJSON(value) {
  return String(value).replace(/</g, "\\u003c");
}


function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function normalizeJtransBrand(value) {
  return String(value).replace(/jtrans/gi, "jtrans");
}

function escapeMarkup(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function escapeHTML(value) {
  // A2: ここでブランド正規化をしない。表示名（例: "JTrans Internal ..."）が
  // 書き換わってしまうため、正規化は title / description / JSON-LD の生成箇所で
  // 明示的に normalizeJtransBrand() を呼ぶ。
  return escapeMarkup(value);
}

function escapeURL(value) {
  return escapeMarkup(value);
}


// ---------------------------------------------------------------------------
// v7 prerender: build.mjs から呼ばれ、公開する全ページを文字列で返す。
// 中身は v6 の Worker が各リクエストで返していたものと同一になるようにしてある
// （同じ関数を同じ順で呼ぶ）。違いは「いつ作るか」だけ。
// ---------------------------------------------------------------------------

// バッジ（jtrans-badge Worker）用の小さな集計。バッジは5MBの release-data を
// 毎回 JSON.parse するとそれだけで無料プランのCPU上限を超えうるため、
// 必要な値だけをここで先に計算しておく。形はバッジ側の既存コード
// （stats / siteStats / release / loaders / versions / mods）がそのまま読める
// ようにし、mods はバージョンごとの対応ローダーを1行にまとめた要約にする。
export function buildBadgeStats(payload) {
  const versions = (Array.isArray(payload.versions) ? payload.versions : [])
    .filter((version) => version?.key && version?.label)
    .map((version) => ({ key: version.key, label: version.label }));
  const summary = {};
  for (const version of versions) {
    const codes = new Set();
    for (const mod of payload.mods || []) {
      const list = mod?.[version.key];
      if (Array.isArray(list)) for (const code of list) codes.add(code);
    }
    if (codes.size) summary[version.key] = [...codes];
  }
  const loaders = {};
  for (const [code, loader] of Object.entries(payload.loaders || {})) {
    loaders[code] = { label: loader?.label };
  }
  return {
    schema: "jtrans-badge-stats/1",
    generatedFrom: DATA_URL,
    release: { version: payload.release?.version ?? null, date: payload.release?.date ?? null },
    stats: {
      modCount: payload.stats?.modCount ?? null,
      translationKeyCount: payload.stats?.translationKeyCount ?? null,
    },
    siteStats: { directoryModCount: payload.siteStats?.directoryModCount ?? null },
    loaders,
    versions,
    mods: [summary],
  };
}

// release-data の reason は作業用の記録なので、見る人に向けた文に置き換える
function excludedReason(reason = "") {
  if (/通常langなし/.test(reason)) return "言語ファイルのないMODです。";
  if (/元MODのMinecraft要求/.test(reason)) return "jtransが対応しているMinecraftのバージョンでは使えないMODです。";
  if (/表示テキストを持たない/.test(reason)) return "翻訳する文章がないか、もともと日本語に対応しているMODです。";
  if (/ライブラリ/.test(reason)) return "ほかのMODを動かすための土台になるMODです。";
  return "まだ翻訳していません。";
}

// トップの一覧（検索・絞り込み）が読む軽いデータ。/api/release-data.json は5MBあるので使わない。
// mods の1件: [名前, id, 対応, 名前以外の検索語]。対応はバージョンごとに1文字で、
// 対応するMODローダー（loaders の順）を16進の1桁で表す。
export function buildModIndex(payload) {
  const versions = payload.versions;
  const codes = Object.keys(payload.loaders);
  if (codes.length > 4) throw new Error("mods.json: MODローダーが5つ以上あるので1桁で表せません");
  const mods = payload.mods.filter((mod) => mod?.id && mod?.name).sort(byName).map((mod) => {
    const support = versions.map((version) => codes.reduce((bits, code, i) => bits | ((mod[version.key] || []).includes(code) ? 1 << i : 0), 0).toString(16)).join("");
    const words = [mod.modId, ...asList(mod.aliases), ...asList(mod.namespaces), ...Object.values(mod.namespacesByVersion || {}).flat()];
    const extra = [...new Set(words)].filter((word) => word && word !== mod.id).join(" ");
    const row = [mod.name, mod.id, support, extra, readingOf(mod.name, READINGS)];
    return isFresh(mod, payload) ? [...row, 1] : row;
  });
  // 一部のバージョンだけ対象外のMODは、対応MODとして一覧にあるので出さない
  const plain = (name) => name.toLowerCase().replace(/\s/g, "");
  const listed = new Set([...mods.map((mod) => plain(mod[0])), "examplemod"]);
  const excluded = (payload.excludedMods || []).filter((item) => item?.name && !listed.has(plain(item.name))).map((item) => [item.name, excludedReason(item.reason)]);
  return { versions: versions.map((version) => version.label), loaders: codes.map((code) => payload.loaders[code].label), mods, excluded, shaders: SHADERS.map((item) => [item.name, item.id, readingOf(item.name, READINGS)]) };
}

let READINGS = {};
export function setWordReadings(table) {
  READINGS = table;
}

// 最新のjtransで対応したMODか
const isFresh = (mod, payload) => Boolean(mod.addedIn) && mod.addedIn === payload.release?.version;

let SHADERS = [];
export function setShaders(shaders) {
  SHADERS = shaders;
}

let HERO = null;
export function setHeroPhrases(phrases) {
  HERO = phrases;
}
// 冒頭に並べる原文と訳。どちらの層にも両方の文を置き、同じ位置に重なるようにする
function heroField(mods) {
  const names = new Map(mods.map((mod) => [mod.id, mod.name]));
  const cell = (item) => {
    if (!names.has(item.mod)) throw new Error(`hero-phrases.json のMODがありません: ${item.mod}`);
    return `<span data-mod="${escapeHTML(names.get(item.mod))}"${item.tour ? ` data-tour="${item.tour}"` : ""}><b>${escapeHTML(item.en)}</b><i>${escapeHTML(item.ja)}</i></span>`;
  };
  const lines = HERO.rows.map((row) => `<div class="line" style="--o:${row.offset}em">${row.items.map(cell).join("")}</div>`).join("");
  return `<div class="en">${lines}</div><div class="ja"><div style="opacity:0">${lines.replace(/ data-(mod|tour)="[^"]*"/g, "")}</div></div>`;
}
function heroPair(mods) {
  const first = HERO.rows.flatMap((row) => row.items).find((item) => item.tour === 1);
  return `<span>${escapeHTML(first.en)}</span><b>${escapeHTML(first.ja)}</b><i>${escapeHTML(mods.find((mod) => mod.id === first.mod).name)}</i>`;
}

const HOME_ROWS = 50;
function renderHomeHTML(payload, derived, template) {
  const versions = payload.versions;
  // 最初に選んでおくのは、対応MODがいちばん多いバージョン
  const current = versions.reduce((best, version) => derived.modsByVersion.get(version.key).length > derived.modsByVersion.get(best.key).length ? version : best);
  const ordered = payload.mods.filter((mod) => mod?.id && mod?.name).sort(byName);
  const rows = ordered.filter((mod) => mod[current.key]?.length).slice(0, HOME_ROWS);
  const supported = derived.supportedLoadersByVersion.get(current.key);
  const all = `<a class="ver" href="/#supportedMods"><b>すべて</b>${formatInteger(ordered.length)} MOD</a>`;
  const parts = {
    FONTS: FONT_LINKS,
    HEADER: siteHeader(false),
    PHRASES: heroField(payload.mods),
    PAIR: heroPair(payload.mods),
    VERSIONS: all + versionLinks(payload, derived, current.key),
    LOADERS: `<button class="tab" type="button" aria-pressed="true">すべて</button>${Object.entries(payload.loaders).map(([code, loader]) => `<button class="tab" type="button" aria-pressed="false" data-loader="${escapeHTML(loader.label)}"${supported.has(code) ? "" : " disabled"}>${escapeHTML(loader.label)}</button>`).join("")}`,
    FRESH: ordered.some((mod) => isFresh(mod, payload)) ? `<button class="tab" id="fresh" type="button" aria-pressed="false">jtrans ${escapeHTML(payload.release.version)}で追加</button>` : "",
    ROWS: rows.map((mod) => `<li><a class="row" href="/mods/${encodeURIComponent(mod.id)}/"><b>${escapeHTML(mod.name)}</b><span>${escapeHTML(mod[current.key].map((code) => payload.loaders[code]?.label || code).join("、"))}</span></a></li>`).join(""),
    FOOTER: siteFooter(),
  };
  let html = template;
  for (const [name, value] of Object.entries(parts)) {
    if (!html.includes(`<!--${name}-->`)) throw new Error(`index.html に <!--${name}--> がありません`);
    html = html.replace(`<!--${name}-->`, () => value);
  }
  // 構造化データに最新版の番号と日付を入れる
  return html.replace(/(<script type="application\/ld\+json" id="ldJson">)([\s\S]*?)(<\/script>)/, (_, open, source, close) => {
    const data = JSON.parse(source);
    data.softwareVersion = payload.release?.version;
    data.datePublished = data.dateModified = payload.release?.date;
    return `${open}${escapeScriptJSON(JSON.stringify(data))}${close}`;
  });
}

function render404HTML() {
  return renderShell({
    title: "ページが見つかりません - jtrans",
    description: "ページが見つかりません",
    canonical: null,
    robots: "noindex,follow",
    body: `<div class="page-head"><h1>ページが見つかりません</h1><p class="lede">お探しのページは移動したか、削除された可能性があります。</p></div><a class="button" href="/#supportedMods">対応MOD一覧へ</a>`,
  });
}

// 安全なファイルパスだけを出す（Windows でも書ける名前・大文字小文字の衝突なし）。
function assertSafeSegment(segment, kind) {
  if (!/^[A-Za-z0-9._-]+$/.test(segment) || /^\.+$/.test(segment) || /\.$/.test(segment)) {
    throw new Error(`prerender: unsafe ${kind} path segment: ${JSON.stringify(segment)}`);
  }
  return segment;
}

/**
 * @param {object} payload  jtrans-release-data.json を JSON.parse したもの（書き換えられる）
 * @param {string} homeTemplateHTML  build.mjs が作った dist/index.html
 * @returns {{ files: Map<string,string>, counts: object }}  key は dist/ からの相対パス
 */
export function prerenderSite(payload, homeTemplateHTML) {
  if (!payload || !Array.isArray(payload.mods) || !payload.mods.length) {
    throw new Error("prerender: release-data payload is invalid (mods is empty)");
  }
  normalizeReleaseData(payload);
  const derived = buildDerivedData(payload);
  const files = new Map();
  const counts = { mods: 0, landings: 0 };
  const seenLower = new Set();
  const put = (relPath, body) => {
    const lower = relPath.toLowerCase();
    if (seenLower.has(lower)) throw new Error(`prerender: duplicate path (case-insensitive): ${relPath}`);
    seenLower.add(lower);
    files.set(relPath, body);
  };

  // v6 と同じ順: normalize → derived → JSON.stringify
  put("api/release-data.json", JSON.stringify(payload));
  put("api/badge-stats.json", JSON.stringify(buildBadgeStats(payload)));
  put("api/mods.json", JSON.stringify(buildModIndex(payload)));
  put("sitemap.xml", buildSitemapData(payload, derived).xml);
  put("guide/minecraft-mod-japanese/index.html", renderGuidePage(payload));
  put("guide/troubleshooting/index.html", renderTroubleshootPage(payload));
  put("check/index.html", renderCheckPage(payload));
  put("shaders/index.html", renderShadersPage());
  put("index.html", renderHomeHTML(payload, derived, homeTemplateHTML));
  put("404.html", render404HTML());
  if (modpackList(payload).length) {
    put("modpacks/index.html", renderModpackIndex(payload));
    for (const pack of modpackList(payload)) {
      put(`modpacks/${assertSafeSegment(pack.id, "modpack id")}/index.html`, renderModpackPage(payload, pack));
    }
  }

  for (const version of Array.isArray(payload.versions) ? payload.versions : []) {
    if (!version?.label || !version?.key) continue;
    const label = String(version.label);
    const resolved = resolveMinecraftLanding(payload, label, "", derived);
    if (!resolved) continue;
    const dir = `minecraft/${assertSafeSegment(label, "version")}`;
    put(`${dir}/index.html`, renderMinecraftLanding(payload, resolved, derived));
    counts.landings++;
    for (const [code, loader] of Object.entries(payload.loaders || {})) {
      const slug = loaderSlug(loader?.label, code);
      const resolvedLoader = resolveMinecraftLanding(payload, label, slug, derived);
      if (!resolvedLoader) continue;
      put(`${dir}/${assertSafeSegment(slug, "loader")}/index.html`, renderMinecraftLanding(payload, resolvedLoader, derived));
      counts.landings++;
    }
  }

  for (const [id, mod] of derived.modsById) {
    put(`mods/${assertSafeSegment(id, "mod id")}/index.html`, renderModPage(payload, mod, derived));
    counts.mods++;
  }

  return { files, counts };
}
