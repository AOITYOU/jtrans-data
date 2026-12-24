"""トップの冒頭に並べる「英語の原文と訳」の組みを src/hero-phrases.json に書き出す。

英語の幅（em）をフォントから測り、訳を同じ幅に収める大きさ・字間を決めておく。
原文と訳は src/modpack-samples.json にあるものだけを使う。文を替えたら実行し直す。

使い方: pip install fonttools brotli
       python3 scripts/hero-phrases.py path/to/hanken-grotesk-latin-300-normal.woff2
       （フォントは npm の @fontsource/hanken-grotesk に入っている）
"""
import json, pathlib, sys
from fontTools.ttLib import TTFont

GAP = 1.2          # 文と文の間（em）
TRACK = -0.02      # 英語の字間（CSSの letter-spacing と同じ）
OFFSET = [-2, -0.67, -3.5, -0.33, -2.5, -1.17, -3.17]   # 行ごとの左へのはみ出し（em）
ROWS = [
    ["The Blessing Eternal", "Librarian Trading Contract", "Getting Started", "Florist Trading Contract"],
    ["Clean Platinum Slurry", "Drop the weapon and kneel down!", "Five times over", "Obtain Valkyrie Tools"],
    ["Located in the Yeti Cave", "Obtain a Nether Dragon Egg", "Red Titan Gateways!", "This mod has a villager."],
    ["The Hand that Shatters Miracles", "The Triad Mantle", "Kill a Ignited Revenant", "Press B to open your Backpack"],
    ["Beekeeper Trading Contract", "Collect Eternal Crystals", "Green Normal Gateways!", "Press U to Create a New Waypoint"],
    ["Found in Jungle Temples", "Engineer Trading Contract", "It will be loaded in due time", "Join us on Discord!"],
    ["Molten Shibuichi Bucket", "Craft a Diamond Magnum Torch", "Press M to open the World Map", "Player model preview failed"],
]

src = pathlib.Path(__file__).resolve().parent.parent / "src"
pairs = {}
for pack in json.loads((src / "modpack-samples.json").read_text("utf-8"))["modpacks"].values():
    for sample in pack.get("samples", []):
        pairs.setdefault(sample["en"], sample["ja"])

font = TTFont(sys.argv[1])
cmap, hmtx, upm = font.getBestCmap(), font["hmtx"], font["head"].unitsPerEm
out = []
for offset, row in zip(OFFSET, ROWS):
    items = []
    for en in row:
        ja = pairs[en]   # 一覧にない文は使わない（KeyErrorで止める）
        width = sum(hmtx[cmap[ord(c)]][0] / upm + TRACK for c in en)
        size = min(1.0, (width + GAP * 0.45) / len(ja))
        track = min(0.14, max(0.0, (width - len(ja) * size) / len(ja) / size))
        items.append({"en": en, "ja": ja, "width": round(width, 3), "size": round(size, 3), "track": round(track, 3)})
    out.append({"offset": offset, "items": items})
(src / "hero-phrases.json").write_text(json.dumps({"gap": GAP, "rows": out}, ensure_ascii=False, indent=1) + "\n", "utf-8")
print("rows:", [round(sum(i["width"] + GAP for i in r["items"]) + r["offset"], 1) for r in out], "em")
