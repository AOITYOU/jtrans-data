#!/usr/bin/env python3
"""MODとシェーダーの名前に出てくる英単語のカタカナ読みを src/word-readings.json に足す（検索用）。

使い方: pip install e2k && python3 scripts/readings/make_readings.py
すでに読みのある単語は変えない。読みが違うときは src/word-readings.json を直接直す。
e2k（https://pypi.org/project/e2k/）は公開ドメインのライセンス。
"""
import collections, functools, json, pathlib, subprocess
from e2k import C2K

SITE = pathlib.Path(__file__).resolve().parents[2]
OUT = SITE / "src" / "word-readings.json"
LIST = """
import { readFileSync } from "node:fs";
import { splitWords, isAcronym } from "./src/readings.mjs";
const { mods } = JSON.parse(readFileSync("../jtrans-release-data.json", "utf8"));
const table = JSON.parse(readFileSync("src/word-readings.json", "utf8"));
const { shaders } = JSON.parse(readFileSync("src/shaders.json", "utf8"));
const names = JSON.parse(readFileSync("src/mod-names.json", "utf8"));
mods.forEach((mod) => { mod.name = names[mod.id] || mod.name; });
const words = [...mods, ...shaders].flatMap((mod) => splitWords(mod.name, table)).filter((word) => /^[a-z']{2,}$/i.test(word) && !isAcronym(word));
console.log(JSON.stringify(words.map((word) => word.toLowerCase().replaceAll("'", ""))));
"""

words = json.loads(subprocess.run(["node", "--input-type=module", "-e", LIST], cwd=SITE, check=True, capture_output=True, text=True).stdout)
table = json.loads(OUT.read_text("utf-8"))
new = sorted({word for word in words if word not in table})

# 「betteranvil」のようにつながった語は、知っている単語に分けて読む
count = collections.Counter(words)
known = {word for word in table if len(word) > 3 and word not in new} | {word for word, n in count.items() if n > 2 and len(word) > 3}


@functools.cache
def parts(word):
    if word in known:
        return (word,)
    for i in range(len(word) - 4, 3, -1):
        if word[:i] in known and (rest := parts(word[i:])):
            return (word[:i], *rest)
    return None


read = C2K()
for word in new:
    table[word] = "".join(table.get(part) or read(part) for part in parts(word) or (word,))
OUT.write_text(json.dumps(dict(sorted(table.items())), ensure_ascii=False, indent=0) + "\n", "utf-8")
print(f"{len(new)}語を追加、合計{len(table)}語")
