#!/usr/bin/env python3
"""jtrans の jar から、対応シェーダーの一覧（src/shaders.json）を作る。

使い方: python3 scripts/shaders/make_shaders.py jtrans-X.Y.Z.jar
jar の META-INF/jtrans/data/shaderpacks/*.tsv（キー・英語・日本語）から、項目数と訳の例を取り出す。
名前と配布元は Modrinth で引く。見つからないものは前回の名前を残し、新しいものはファイル名から仮の名前を付けるので、手で直す。
"""
import json, pathlib, re, sys, urllib.parse, urllib.request, zipfile

OUT = pathlib.Path(__file__).resolve().parents[2] / "src" / "shaders.json"
DIR = "META-INF/jtrans/data/shaderpacks/"
AGENT = {"User-Agent": "AOITYOU/jtrans-data (https://jtrans.aoiserver.com)"}
SAMPLES = 6


def clean(text):
    # §は色の指定。「。. 」の「. 」は、設定画面で改行する位置の印
    text = re.sub(r"§.", "", text)
    text = re.sub(r"([。！？])\s*\.\s*", r"\1", text)
    text = re.sub(r"\s+", " ", re.sub(r"\s*\[[-+*!]\]\s*", " ", text)).strip()
    return re.sub(r"([。！？]) (?=[^\x00-\x7f])", r"\1", text)


def samples(rows):
    names, notes, seen = [], [], set()
    for key, en, ja in rows:
        en, ja = clean(en), clean(ja)
        if en.lower() in seen or not re.search(r"[ぁ-んァ-ヶ一-龯]", ja) or re.search(r"[%\\<>{}|]|https?:", en + ja):
            continue
        seen.add(en.lower())
        if key.endswith(".comment"):
            if 30 <= len(en) <= 120 and re.search(r"[.!]$", en) and ja.endswith(("。", "！")):
                notes.append((en, ja))
        elif key.startswith(("option.", "screen.")) and 2 <= len(en.split()) <= 5 and re.fullmatch(r"[A-Za-z' -]+", en) and not re.search(r"[A-Za-z]{3}", ja):
            names.append((en, ja))

    def spread(items, n):   # 全体から等間隔に選ぶ
        return [items[i * len(items) // n] for i in range(min(n, len(items)))] if len(items) >= n else items

    picked = spread(names, SAMPLES // 2) + spread(notes, SAMPLES // 2)
    rest = [item for item in names + notes if item not in picked]
    return (picked + rest)[:SAMPLES]


def modrinth(slugs):
    found = {}
    for i in range(0, len(slugs), 60):
        url = "https://api.modrinth.com/v2/projects?ids=" + urllib.parse.quote(json.dumps(slugs[i:i + 60]))
        with urllib.request.urlopen(urllib.request.Request(url, headers=AGENT), timeout=60) as res:
            for item in json.load(res):
                found[item["slug"]] = (item["title"].strip(), f"https://modrinth.com/{item['project_type']}/{item['slug']}")
    return found


jar = zipfile.ZipFile(sys.argv[1])
packs = {}
for path in jar.namelist():
    if path.startswith(DIR) and path.endswith(".tsv"):
        lines = jar.read(path).decode("utf-8").splitlines()
        packs[path[len(DIR):-4]] = [row for row in (line.split("\t") for line in lines if not line.startswith("#")) if len(row) == 3]
before = {item["id"]: item for item in json.loads(OUT.read_text("utf-8"))["shaders"]} if OUT.exists() else {}
online = modrinth(sorted(packs))
out = []
for slug, rows in packs.items():
    name, url = online.get(slug) or (before.get(slug, {}).get("name"), before.get(slug, {}).get("url"))
    if not name:
        name = slug.replace("-", " ").title()
        print("名前を確認:", slug, "→", name)
    item = {"id": slug, "name": name, "count": len(rows), "samples": [list(pair) for pair in samples(rows)]}
    if url:
        item["url"] = url
    out.append(item)
out.sort(key=lambda item: item["name"].lower())
body = ",\n".join("  " + json.dumps(item, ensure_ascii=False) for item in out)
OUT.write_text('{\n "source": %s,\n "shaders": [\n%s\n ]\n}\n' % (json.dumps(pathlib.Path(sys.argv[1]).name), body), "utf-8")
print(len(out), "種", sum(item["count"] for item in out), "項目")
