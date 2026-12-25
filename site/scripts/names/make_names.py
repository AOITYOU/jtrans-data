#!/usr/bin/env python3
"""つながって読みにくいMOD名（Bakingdelight など）を、Modrinth の正式名に置き換える表を作る。

使い方（site/ で実行）: python3 scripts/names/make_names.py
出力: src/mod-names.json（MOD ID → 表示名）。release-data の名前は変えず、サイトの表示だけに使う。

綴りが同じで、区切りや大文字だけが違うものに限る。別のMODの名前を付けてしまうことはない。
"""
import json, os, re, time, urllib.parse, urllib.request

SITE = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
AGENT = {"User-Agent": "AOITYOU/jtrans-data (https://jtrans.aoiserver.com)"}


def letters(name):
    return re.sub(r"[^a-z0-9]", "", name.lower())


def better(name, title):
    """title のほうが読みやすいか。"""
    if letters(name) != letters(title) or not title.isascii() or title == title.lower() or re.search(r"[\[\]()|]", title):
        return False
    mixed = r"[a-z][A-Z]"
    if "'" in title and "'" not in name and len(title.split()) >= len(name.split()):
        return True
    if re.search(mixed, name):
        return False
    return len(title.split()) > len(name.split()) or (" " not in name and bool(re.search(mixed, title)))


def main():
    mods = json.load(open(os.path.join(SITE, "..", "jtrans-release-data.json"), encoding="utf-8"))["mods"]
    project = lambda mod: str(((mod.get("source") or {}).get("modrinth") or {}).get("projectId") or mod["id"])
    ids, titles = sorted({project(mod) for mod in mods}), {}
    for i in range(0, len(ids), 150):
        url = "https://api.modrinth.com/v2/projects?ids=" + urllib.parse.quote(json.dumps(ids[i:i + 150]))
        with urllib.request.urlopen(urllib.request.Request(url, headers=AGENT), timeout=60) as r:
            for item in json.load(r):
                titles[item["id"]] = titles[item["slug"]] = " ".join(item["title"].split())
        time.sleep(0.3)
    names = {mod["id"]: titles[project(mod)] for mod in mods if project(mod) in titles and better(mod["name"].strip(), titles[project(mod)])}
    with open(os.path.join(SITE, "src", "mod-names.json"), "w", encoding="utf-8") as f:
        json.dump(names, f, ensure_ascii=False, indent=0, sort_keys=True)
        f.write("\n")
    print(f"{len(names)}件")


if __name__ == "__main__":
    main()
