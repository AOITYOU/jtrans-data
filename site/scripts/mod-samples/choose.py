"""MODページに載せる翻訳例を選ぶ。原文と訳の組みから、訳の良さが伝わるものを決まった規則で選ぶ。

- 文（説明・由来・進捗の条件など）を優先し、見出し（進捗の題名など）と名前（アイテム・ブロックなど）を添える
- 設定・操作・コマンドの文、記号や差し込みのある文、カタカナに置き換えただけの訳は避ける
- 原文と訳が食い違っていそうな組み（match.py）は使わない
- 例が少ないMODだけは、設定や操作の文からも補う
- 同じ組みからは毎回同じ結果になる
"""
import collections, hashlib, re

LIMITS = {"text": 4, "title": 2, "name": 2}
TOTAL, FEW = 8, 4
CODE = re.compile(r"§.|[\ue000-\uf8ff\u200b-\u200f]|&[0-9a-fk-or](?=\S)|&#[0-9a-fA-F]{6}")
MARK = re.compile(r"[%{}$<>\\|_\[\]#*=~^]|https?:|\d{3,}|\b(?:RF|FE|mB|ticks?|NBT|JSON|config|GUI|Shift|SHIFT|Ctrl|click|Click|TODO|WIP|dev|debug)\b|クリック|キー|右ク|tick")
SKIP = re.compile(r"config|option|command|(^|\.)key\.|keybind|gui\.|screen|button|debug|test|message|error|warn|jei|rei|emi|subtitle|sound|narrat|_comment|itemgroup|creative|category|stat\.|setting|toast\.system|death|damage|patreon|update|credit|trim_material|painting.*author", re.I)
TEXT = re.compile(r"desc|lore|flavou?r|quote|tooltip|info|summary|hint|tip|book|guide|page|entry|chapter|text|landing|advancement|quest|codex|journal|story", re.I)
TITLE = re.compile(r"advancement.*(title|name|\.[a-z0-9_]+$)|(^|\.)title$|headline|tagline|painting\..*title", re.I)
# 誰が見る例にもふさわしくない語
AVOID = re.compile(r"\b(trans|gay|lesbian|pride|hell|damn|f+u+c+k\w*|shit\w*|ass|sex\w*|nazi|drugs?|suicide|kill yourself|rape\w*|god|jesus|trump|politic\w*)\b", re.I)
NAME = re.compile(r"^(item|block|entity|effect|enchantment|biome|mob_effect)\.[a-z0-9_-]+\.[a-z0-9_/]+$")
PLAIN = re.compile(r"\b(Slab|Stairs|Wall|Fence|Gate|Planks?|Door|Trapdoor|Button|Pressure|Plate|Sign|Log|Wood|Leaves|Sapling|Ore|Ingot|Nugget|Block|Bricks?|Tiles?|Spawn Egg|Bucket|Helmet|Chestplate|Leggings|Boots|Sword|Pickaxe|Axe|Shovel|Hoe|Seeds?|Dye|White|Orange|Magenta|Yellow|Lime|Pink|Gray|Cyan|Purple|Blue|Brown|Green|Red|Black|Polished|Cut|Stripped|Potted|Template|Dust|Raw|Upgrade|Tier|Creative)\b")
HIRA, KATA, KANJI = re.compile(r"[ぁ-ん]"), re.compile(r"[ァ-ヶー]"), re.compile(r"[一-龯々]")
RICH = re.compile(r"[ぬず][。！…]?$|べし|べから|なかれ|ごとく|まい[。！]?$|[！？…]|でしょう|かもしれ|だろう|そっと|まるで|思わ|ふさわし|ひと|々|[一-龯]{4}")


def clean(text):
    return re.sub(r"\s+", " ", CODE.sub("", str(text)).replace("\\n", " ")).strip()


def score(kind, key, en, ja):
    kana, kata, kanji = len(HIRA.findall(ja)), len(KATA.findall(ja)), len(KANJI.findall(ja))
    words = len(en.split())
    value = 3 * min(kanji, 6) / 6 - 5 * max(0, kata / len(ja) - 0.3) - 6 * len(re.findall(r"[A-Za-z]", ja)) / len(ja)
    value += 1.5 if RICH.search(ja) else 0
    if kind == "text":
        value += 2 if re.search(r"lore|flavou?r|quote|desc", key, re.I) else 0
        value += 1.5 if 8 <= words <= 18 else 0
        value += 1 if 0.35 <= kana / len(ja) <= 0.72 else -1
        value -= 1.5 if re.match(r"(Craft|Obtain|Get|Make|Kill|Use|Place|Collect|Find|Allows?|Increases?|Decreases?|Used|When|Grants?|Gives?) ", en) else 0
        value -= 0.5 * len(re.findall(r"\d", en))
    elif kind == "title":
        value += 1 if 2 <= words <= 6 else -1
    elif kind == "other":
        value += 2 if 4 <= words <= 16 else 0
    else:
        value += 1.5 if 2 <= words <= 4 else -1
        value -= 4 if PLAIN.search(en) else 0
    return value


def kind_of(key, en, ja):
    if en == ja or not re.search(r"[A-Za-z]{2}", en) or not (HIRA.search(ja) or KATA.search(ja) or KANJI.search(ja)) or MARK.search(en + " " + ja) or AVOID.search(en) or not 0.15 < len(ja) / len(en) < 1.3:
        return None
    if en[0].islower() or re.match(r"[-+•・.,:;)]", en) or en[-1] in ":,;(-" or ja[-1] in "：、（":
        return None
    if NAME.match(key):
        return "name" if len(en) <= 40 and len(ja) <= 20 and " " in en else None
    if SKIP.search(key):
        return None
    sentence = en[-1] in ".!?…\"'" and ja[-1] in "。！？!?…」』"
    if TEXT.search(key) and 24 <= len(en) <= 130 and len(ja) <= 75 and (sentence or re.search(r"desc", key, re.I) and en[-1].isalpha() and ja[-1] not in "はがをにのでとも"):
        return "text"
    if TITLE.search(key) and 5 <= len(en) <= 45 and len(ja) <= 24 and not re.search(r"desc", key, re.I):
        return "title"
    return None


def spare(en, ja):
    """設定や操作の文。例が少ないMODで使う。"""
    ok = (en != ja and re.search(r"[A-Za-z]{3}", en) and (HIRA.search(ja) or KANJI.search(ja)) and not re.search(r"[%{}$<>\\|_\[\]#*=~^]|https?:", en + ja) and not AVOID.search(en)
          and 6 <= len(en) <= 120 and len(ja) <= 70 and 0.15 < len(ja) / len(en) < 1.3 and en[0].isupper() and en[-1] not in ":,;(-" and ja[-1] not in "：、（")
    return "other" if ok else None


def differs(en, ja, matcher):
    """訳が別の文のままになっていそうか（または例に向かない書き方か）。"""
    if "\ufffd" in en + ja or set(re.findall(r"[a-z]{4,}", ja.lower())) - set(re.findall(r"[a-z]{4,}", en.lower())):
        return True
    if re.search(r"[一-龯々][(（][ぁ-ん]+[)）]", ja):   # ふりがなの入った訳は読みにくい
        return True
    known, missing = matcher.missing(en, ja) if matcher else (0, [])
    return len(missing) > 0.55 * known


def choose(mod_id, pairs, matcher=None):
    """pairs は (キー, 原文, 訳) の並び。載せる順に [{"en","ja"}] を返す。"""
    pools = {"text": [], "title": [], "name": [], "other": []}
    for key, en, ja in pairs:
        en, ja = clean(en), clean(ja)
        kind = en and ja and (kind_of(key, en, ja) or spare(en, ja))
        if kind and not differs(en, ja, matcher):
            order = hashlib.sha1(f"{mod_id}\0{key}".encode()).hexdigest()
            pools[kind].append((-round(score(kind, key, en, ja), 1), order, key, en, ja))
    picked, seen, stems, tails = {kind: [] for kind in pools}, set(), set(), collections.Counter()

    def take(kind, limit, least=1.5):
        for value, _, key, en, ja in sorted(pools[kind]):
            stem = re.sub(r"\.(title|desc\w*|name|lore\w*|tooltip\w*|\d+)$", "", key)
            head = " ".join(en.split()[:2]).lower()   # 似た書き出しの文が続かないようにする
            if len(picked[kind]) >= limit:
                break
            if en in seen or ja in seen or stem in stems or (kind != "name" and head in seen) or -value < {"name": least, "other": -9}.get(kind, 0):
                continue
            tail = en.split()[-1].lower().strip("()")   # 「◯◯のベッド」のような色や素材違いは2つまで
            if kind in ("name", "other") and " " in en and en[-1] not in ".!?" and tails[tail] >= 2 and least > 0:
                continue
            tails[tail] += 1
            seen.update((en, ja, head))
            stems.add(stem)
            picked[kind].append({"en": en, "ja": ja})

    for kind, limit in LIMITS.items():
        take(kind, limit)
    for kind in ("text", "title", "name"):   # 足りないぶんを補う
        rest = TOTAL - sum(map(len, picked.values()))
        if rest > 0:
            take(kind, len(picked[kind]) + rest)
    if sum(map(len, picked.values())) < FEW:
        take("name", FEW, least=-9)
        take("other", FEW - sum(map(len, picked.values())))
    return picked["title"] + picked["text"] + picked["other"] + picked["name"]
