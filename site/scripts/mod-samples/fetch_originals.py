#!/usr/bin/env python3
"""MODページの「翻訳例」に並べる英語の原文を、各MODの配布ファイルから集める。

使い方（site/ で実行。make_mod_samples.py のあと）:
    python3 scripts/mod-samples/fetch_originals.py            # Modrinth の配布ファイルから
    python3 scripts/mod-samples/fetch_originals.py フォルダ    # 手元にある jar から（CurseForge限定のMOD用）

やること:
  1. src/mod-samples.json の例と同じ翻訳キーを、MODの en_us.json（1.12.2 は en_us.lang）から探す。
  2. 見つかった原文を src/mod-originals.json に {MOD ID: {例のid: 原文}} で足していく。
     サイトのビルド（render.mjs）は、原文が見つかった例だけをページに出す。

キーが一致した原文だけを使うので、別のMODの文が混ざることはない。
jar は全体を落とさず、必要な部分だけを読む。途中で止めても、続きから再開できる。
"""
import concurrent.futures as cf, io, json, os, re, sys, threading, time, urllib.error, urllib.parse, urllib.request, zipfile

SITE = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
RELEASE = os.path.join(os.path.dirname(SITE), "jtrans-release-data.json")
SAMPLES = os.path.join(SITE, "src", "mod-samples.json")
OUT = os.path.join(SITE, "src", "mod-originals.json")
AGENT = {"User-Agent": "AOITYOU/jtrans-data (https://jtrans.aoiserver.com)"}
KINDS = {"アイテム": ["item"], "ブロック": ["block"], "エンティティ": ["entity"], "効果": ["effect"],
         "エンチャント": ["enchantment"], "バイオーム": ["biome"], "液体": ["fluid", "fluid_type"]}
VERSIONS = ["1.20.1", "1.21.1", "1.19.2", "1.18.2", "1.21.11", "26.3", "26.1.2", "1.16.5", "1.12.2"]   # 翻訳例を選ぶ優先順と同じ
KEYS = {"1.12.2": "v1122", "1.16.5": "v1165", "1.18.2": "v1182", "1.19.2": "v1192", "1.20.1": "v20", "1.21.1": "v21",
        "1.21.11": "v12111", "26.1.2": "v2612", "26.3": "v263"}
_lock, _next = threading.Lock(), [0.0]


def get(url, headers=None):
    for attempt in range(4):
        if "api.modrinth.com" in url:   # 1分300回の制限を超えない
            with _lock:
                wait = _next[0] - time.time()
                _next[0] = max(time.time(), _next[0]) + 0.22
            if wait > 0:
                time.sleep(wait)
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={**AGENT, **(headers or {})}), timeout=40) as r:
                return r.status, r.read()
        except urllib.error.HTTPError as e:
            if e.code in (404, 410):
                return e.code, b""
            time.sleep(5 * (attempt + 1))
        except OSError:
            time.sleep(3 * (attempt + 1))
    return 0, b""


class Remote(io.RawIOBase):
    """URL の先の jar を、必要な部分だけ読むファイルのように見せる。"""
    BLOCK = 1 << 17

    def __init__(self, url, size):
        self.url, self.size, self.pos, self.blocks = url, size, 0, {}

    def seekable(self): return True
    def readable(self): return True
    def tell(self): return self.pos

    def seek(self, offset, whence=0):
        self.pos = offset + (0 if whence == 0 else self.pos if whence == 1 else self.size)
        return self.pos

    def read(self, n=-1):
        end = self.size if n is None or n < 0 else min(self.size, self.pos + n)
        out = b""
        while self.pos < end:
            i = self.pos // self.BLOCK
            if i not in self.blocks:
                a, b = i * self.BLOCK, min(self.size, (i + 1) * self.BLOCK) - 1
                status, body = get(self.url, {"Range": f"bytes={a}-{b}"})
                if status not in (200, 206):
                    raise OSError(f"HTTP {status}")
                if status == 200 and len(body) == self.size:
                    for j in range(0, self.size, self.BLOCK):
                        self.blocks[j // self.BLOCK] = body[j:j + self.BLOCK]
                else:
                    self.blocks[i] = body
            part = self.blocks[i][self.pos - i * self.BLOCK:end - i * self.BLOCK]
            if not part:
                break
            out += part
            self.pos += len(part)
        return out


def parse(name, raw):
    text = raw.decode("utf-8-sig", "replace")
    if name.endswith(".lang"):
        return dict(line.split("=", 1) for line in text.splitlines() if "=" in line and not line.startswith("#"))
    try:
        data = json.loads(text, strict=False)
    except ValueError:
        return {k: json.loads(f'"{v}"', strict=False) for k, v in re.findall(r'"((?:[^"\\]|\\.)+)"\s*:\s*"((?:[^"\\]|\\.)*)"', text) if not re.search(r"\\[^\"\\/bfnrtu]", v)}
    return {k: v for k, v in data.items() if isinstance(v, str)} if isinstance(data, dict) else {}


def lang(z, depth=0):
    out = {}
    for n in z.namelist():
        if re.search(r"(^|/)assets/[^/]+/lang/en_us\.(json|lang)$", n, re.I):
            out.update(parse(n.lower(), z.read(n)))
        elif depth == 0 and re.match(r"META-INF/(jars|jarjar)/.+\.jar$", n) and z.getinfo(n).file_size < 12_000_000:
            try:
                out.update({k: v for k, v in lang(zipfile.ZipFile(io.BytesIO(z.read(n))), 1).items() if k not in out})
            except (zipfile.BadZipFile, OSError):
                pass
    return out


def namespaces(mod):
    s = set(mod.get("namespaces") or [])
    for v in (mod.get("namespacesByVersion") or {}).values():
        s.update(v or [])
    return sorted(s - {"minecraft"})


def match(mod, samples, table):
    """例の id（名前はキーの末尾だけ、説明文はキー全体）に合う原文を探す。"""
    out = {}
    for s in samples:
        keys = [s["id"]] if s["kind"] == "説明文" else [f"{p}.{ns}.{s['id']}" for p in KINDS[s["kind"]] for ns in namespaces(mod)]
        for key in keys:
            en = re.sub(r"\s+", " ", re.sub(r"§.", "", table.get(key, ""))).strip()
            if en and re.search(r"[A-Za-z]", en) and not re.search(r"[\u3040-\u30ff\u3400-\u9fff]", en):
                out[s["id"]] = en
                break
    return out


def from_modrinth(mod, samples):
    project = ((mod.get("source") or {}).get("modrinth") or {}).get("projectId") or mod["id"]
    supported = [v for v in VERSIONS if mod.get(KEYS[v])]
    status, body = get(f"https://api.modrinth.com/v2/project/{urllib.parse.quote(str(project))}/version?include_changelog=false&game_versions={urllib.parse.quote(json.dumps(supported))}")
    if status != 200:
        return {}, status in (404, 410)
    versions, found = json.loads(body), {}
    tried = 0
    for mc in supported:
        for v in versions:
            if mc not in v["game_versions"] or not v.get("files"):
                continue
            f = next((f for f in v["files"] if f.get("primary")), v["files"][0])
            if not f["filename"].endswith(".jar"):
                continue
            tried += 1
            try:
                for k, en in match(mod, samples, lang(zipfile.ZipFile(Remote(f["url"], f["size"])))).items():
                    found.setdefault(k, en)
            except (zipfile.BadZipFile, OSError, NotImplementedError, KeyError):
                pass
            break
        if len(found) == len(samples) or tried >= 4:
            break
    return found, True


def main():
    release = {m["id"]: m for m in json.load(open(RELEASE, encoding="utf-8"))["mods"]}
    samples = {i: m["samples"] for i, m in json.load(open(SAMPLES, encoding="utf-8"))["mods"].items() if m.get("samples") and i in release}
    done = json.load(open(OUT, encoding="utf-8")) if os.path.exists(OUT) else {}

    def save():
        with open(OUT + ".tmp", "w", encoding="utf-8") as f:
            json.dump({k: done[k] for k in sorted(done)}, f, ensure_ascii=False, indent=0)
        os.replace(OUT + ".tmp", OUT)

    if len(sys.argv) > 1:
        wanted = {}
        for i, s in samples.items():
            if len(done.get(i) or {}) < len(s):
                for ns in namespaces(release[i]):
                    wanted.setdefault(ns, []).append(i)
        for root, _, files in os.walk(sys.argv[1]):
            for name in files:
                if not name.endswith(".jar"):
                    continue
                try:
                    z = zipfile.ZipFile(os.path.join(root, name))
                    ids = {i for n in z.namelist() for m in [re.match(r"assets/([^/]+)/lang/en_us\.(json|lang)$", n, re.I)] if m for i in wanted.get(m[1], [])}
                    table = lang(z) if ids else {}
                except (zipfile.BadZipFile, OSError):
                    continue
                for i in ids:
                    done[i] = {**match(release[i], samples[i], table), **(done.get(i) or {})}
        save()
    else:
        todo = [i for i in samples if i not in done]
        with cf.ThreadPoolExecutor(8) as pool:
            jobs = {pool.submit(from_modrinth, release[i], samples[i]): i for i in todo}
            for n, job in enumerate(cf.as_completed(jobs), 1):
                try:
                    found, ok = job.result()
                except Exception as e:
                    print(jobs[job], repr(e)[:120], flush=True)
                    continue
                if ok:
                    done[jobs[job]] = found
                if n % 100 == 0:
                    save()
                    print(n, "/", len(todo), flush=True)
        save()
    full = sum(1 for i in samples if done.get(i))
    print(f"原文あり {full} / {len(samples)} MOD、{sum(len(v) for v in done.values())} / {sum(map(len, samples.values()))} 件")


if __name__ == "__main__":
    main()
