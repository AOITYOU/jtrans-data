#!/usr/bin/env python3
"""まだ手書きのない漢字の仮の字を、サイトで使う分だけ static/fonts/ にまとめ、src/assets/kanji.css を作る。

使い方（site/ で、npm run build のあとに実行し、もう一度ビルドする）:
  python3 scripts/fonts/make_kanji.py <punoji リポジトリのフォルダ>

- 元の字は punoji の public/kanji/。1つ目に多くのページに出る字、2つ目にトップで使う残りの字、
  そのあとは多くのページに出る字から順に分ける。
- 手書きの字ができたら、そちらが先に使われる。ここは作り直さなくてよい。
- ここにない漢字は、ぷ.com の仮の字で出る。
"""
import collections, glob, hashlib, html, io, os, re, shutil, sys, urllib.request, json
from fontTools import subset
from fontTools.merge import Merger
from fontTools.ttLib import TTFont

SITE = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
KANJI = os.path.join(sys.argv[1], "public", "kanji")
OUT = os.path.join(SITE, "static", "fonts")
FIRST, REST = 130, 90   # 1つ目に入れる字数と、2つ目からの字数


def get(path):
    return urllib.request.urlopen(urllib.request.Request("https://xn--39j.com/" + path, headers={"User-Agent": "AOITYOU/jtrans-data"}), timeout=60).read()


def letters(page):
    text = re.sub(r"<(script|style|head)\b.*?</\1>", " ", open(page, encoding="utf-8").read(), flags=re.S)
    return set(map(ord, html.unescape(re.sub(r"<[^>]+>", " ", text))))


def main():
    version = json.loads(get("api/versions/latest"))["version"]
    written = set(TTFont(io.BytesIO(get(f"fonts/font-v{version}.woff2"))).getBestCmap())
    source = {}
    for path in sorted(glob.glob(KANJI + "/**/*.woff2", recursive=True)):
        for code in TTFont(path).getBestCmap():
            source.setdefault(code, path)
    pages = collections.Counter()
    for page in glob.glob(os.path.join(SITE, "dist", "**", "*.html"), recursive=True):
        pages.update(letters(page))
    need = [c for c, _ in sorted(pages.items(), key=lambda t: (-t[1], t[0])) if 0x3400 <= c <= 0x9FFF and c not in written and c in source]
    home = letters(os.path.join(SITE, "dist", "index.html"))
    top = [c for c in need[FIRST:] if c in home]
    rest = [c for c in need[FIRST:] if c not in home]
    parts = [need[:FIRST], top] + [rest[i:i + REST] for i in range(0, len(rest), REST)]
    shutil.rmtree(OUT, ignore_errors=True); os.makedirs(OUT)
    css, total = [], 0
    for n, part in enumerate(parts):
        by = collections.defaultdict(list)
        for c in part: by[source[c]].append(c)
        files = []
        for path, codes in by.items():
            font = TTFont(path); o = subset.Options(notdef_outline=True, hinting=False, layout_features=[], name_IDs=[1, 2], drop_tables=["GSUB", "GPOS", "GDEF", "gasp"])
            s = subset.Subsetter(o); s.populate(unicodes=codes); s.subset(font); font.flavor = None
            name = f"/tmp/kanji-{len(files)}.ttf"; font.save(name); files.append(name)
        font = Merger().merge(files) if len(files) > 1 else TTFont(files[0])
        assert set(font.getBestCmap()) >= set(part)
        font.flavor = "woff2"; b = io.BytesIO(); font.save(b); b = b.getvalue(); total += len(b)
        name = f"kanji-{n}.{hashlib.sha256(b).hexdigest()[:10]}.woff2"
        open(os.path.join(OUT, name), "wb").write(b)
        css.append(f'@font-face{{font-family:"Puno Kanji";src:url(/fonts/{name}) format("woff2");font-display:block;unicode-range:{",".join(f"U+{c:x}" for c in sorted(part))}}}')
    open(os.path.join(SITE, "src", "assets", "kanji.css"), "w", encoding="utf-8").write("/* scripts/fonts/make_kanji.py で作る。手で直さない */\n" + "\n".join(css) + "\n")
    print(f"v{version} にない漢字 {len(need)}字、{len(parts)}ファイル、合計 {total // 1024}KB、1つ目 {os.path.getsize(glob.glob(OUT + '/kanji-0.*')[0]) // 1024}KB")


main()
