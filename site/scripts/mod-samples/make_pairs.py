#!/usr/bin/env python3
"""MODページの「翻訳例」（英語の原文と日本語の対訳）を src/mod-pairs.json に作る。

使い方（site/ で実行）:
    python3 scripts/mod-samples/make_pairs.py jtrans-X.Y.Z.jar [MODのjarを入れたフォルダ]

英語の原文は jtrans の jar に入っていないので、各MODの配布ファイル（Modrinth）から言語ファイルだけを読む。
フォルダを指定すると、Modrinth の代わりにその中の jar を使う（CurseForge にしかないMOD用）。
読んだ原文は .cache/originals/ に残し、次からは足りないMODだけを取りに行く。
選び方は choose.py、訳が古いままの組みの見つけ方は match.py。
"""
import collections, concurrent.futures, gzip, io, json, os, re, sys, tempfile, threading, time, urllib.error, urllib.parse, urllib.request, zipfile

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from choose import choose, clean
from make_mod_samples import RELEASE, SITE, expand, merged
from match import Matcher

OUT = os.path.join(SITE, "src", "mod-pairs.json")
CACHE = os.path.join(SITE, ".cache", "originals")
AGENT = {"User-Agent": "AOITYOU/jtrans-data (https://jtrans.aoiserver.com)"}
# 翻訳例を選ぶ優先順。原文と同じバージョンの訳を使う（訳がないキーは、ほかのバージョンの訳で補う）
VERSIONS = {"1.20.1": ("v20", ["jtrans_1201"]), "1.21.1": ("v21", ["jtrans_1211"]), "1.19.2": ("v1192", ["jtrans_1192_fabric"]),
            "1.18.2": ("v1182", ["jtrans_1182_fabric"]), "1.21.11": ("v12111", ["jtrans_12111_neoforge", "jtrans_12111_fabric"]),
            "26.3": ("v263", ["jtrans_263_neoforge", "jtrans_263_fabric"]), "1.16.5": ("v1165", []), "1.12.2": ("v1122", ["jtrans_1122_forge"])}
ENOUGH, TRIES = 8, 3   # 例がこの数そろったら終わり。だめなら次のバージョンを、この回数まで見る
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


def cached(name, make):
    """make() の結果（キー→原文）を保存しておき、2回目からはそれを使う。取得に失敗したら None。"""
    path = os.path.join(CACHE, name + ".json.gz")
    if os.path.exists(path):
        with gzip.open(path, "rt", encoding="utf-8") as f:
            return json.load(f)
    table = make()
    if table is not None:
        with gzip.open(path + ".tmp", "wt", encoding="utf-8") as f:
            json.dump(table, f, ensure_ascii=False)
        os.replace(path + ".tmp", path)
    return table


def from_modrinth(mod, mc, wanted):
    """対応する版の配布ファイルから、訳のあるキーの原文を読む。Modrinth になければ空。"""
    project = ((mod.get("source") or {}).get("modrinth") or {}).get("projectId") or mod["id"]
    status, body = get(f"https://api.modrinth.com/v2/project/{urllib.parse.quote(str(project))}/version?include_changelog=false&game_versions={urllib.parse.quote(json.dumps([mc]))}")
    if status != 200:
        return {} if status in (404, 410) else None
    for v in json.loads(body):
        f = next((f for f in v.get("files", []) if f.get("primary")), (v.get("files") or [None])[0])
        if not f or not f["filename"].endswith(".jar"):
            continue
        try:
            return {k: en.encode("utf-8", "ignore").decode() for k, en in lang(zipfile.ZipFile(Remote(f["url"], f["size"]))).items() if k in wanted}
        except (zipfile.BadZipFile, NotImplementedError, KeyError, ValueError):
            return {}
        except OSError:
            return None
    return {}


def main():
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    os.makedirs(CACHE, exist_ok=True)
    release = json.load(open(RELEASE, encoding="utf-8"))["mods"]
    with tempfile.TemporaryDirectory() as tmp:
        data = expand(sys.argv[1], tmp)
    by_ns = collections.defaultdict(list)
    for profile, ns in data:
        by_ns[ns].append(profile)
    done = json.load(open(OUT, encoding="utf-8")) if os.path.exists(OUT) else {}

    folder = {}   # 手元の jar：namespace → 原文
    if len(sys.argv) > 2:
        for root, _, names in os.walk(sys.argv[2]):
            for name in names:
                if not name.endswith(".jar"):
                    continue
                try:
                    z = zipfile.ZipFile(os.path.join(root, name))
                    table = lang(z)
                except (zipfile.BadZipFile, OSError):
                    continue
                for n in z.namelist():
                    if hit := re.match(r"assets/([^/]+)/lang/en_us\.", n, re.I):
                        folder.setdefault(hit.group(1), {}).update(table)

    def japanese(mod, mc):
        out = {}
        for ns in namespaces(mod):
            out.update(merged(data, by_ns, ns))
            for profile in VERSIONS[mc][1]:
                out.update(data.get((profile, ns), {}))
        return {k: v for k, v in out.items() if isinstance(v, str)}

    def work(mod):
        found, failed = {}, False
        supported = [mc for mc in VERSIONS if mod.get(VERSIONS[mc][0])]
        for mc in supported[:TRIES]:
            ja = japanese(mod, mc)
            if not ja:
                continue
            if folder and any(ns in folder for ns in namespaces(mod)):
                en = {}
                for ns in namespaces(mod):
                    en.update(folder.get(ns, {}))
            else:
                en = cached(f"{mod['id']}@{mc}".replace("/", "_"), lambda: None if folder else from_modrinth(mod, mc, ja))
            if en is None:
                failed = not folder
                continue
            for k in ja:
                if k in en:
                    found.setdefault(k, (k, en[k], ja[k]))
            if len(choose(mod["id"], found.values())) >= ENOUGH:
                break
        return mod["id"], list(found.values()), failed

    todo = [m for m in release if namespaces(m)]
    found, failed, start = {}, [], time.time()
    with concurrent.futures.ThreadPoolExecutor(8) as pool:
        for i, (mod_id, pairs, bad) in enumerate(pool.map(work, todo), 1):
            if pairs:
                found[mod_id] = pairs
            if bad:
                failed.append(mod_id)
            if i % 200 == 0:
                print(f"{i}/{len(todo)} {time.time() - start:.0f}秒", flush=True)
    matcher = Matcher((clean(en), clean(ja)) for pairs in found.values() for _, en, ja in pairs if 3 < len(en) < 140)
    for mod_id, pairs in found.items():
        done[mod_id] = [[p["en"], p["ja"]] for p in choose(mod_id, pairs, matcher)]
    done = {k: v for k, v in done.items() if v}
    with open(OUT, "w", encoding="utf-8") as f:
        f.write("{\n" + ",\n".join(f"{json.dumps(k)}:{json.dumps(done[k], ensure_ascii=False, separators=(',', ':'))}" for k in sorted(done)) + "\n}\n")
    print(f"{len(done)} MOD（{sum(map(len, done.values()))}組）、取得に失敗 {len(failed)}: {failed[:20]}")


if __name__ == "__main__":
    main()
