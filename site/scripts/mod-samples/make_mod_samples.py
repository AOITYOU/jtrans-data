#!/usr/bin/env python3
"""MODページの「翻訳例」と「翻訳の内訳」を jtrans 本体 jar から作る。

使い方（site/ で実行）:
    python3 scripts/mod-samples/make_mod_samples.py path/to/jtrans-X.Y.Z.jar

やること:
  1. jar 内の ja_jp.json（多くは __jtrans_db_v1__ の参照だけが入っている）を、
     jar 自身の com.jtransdb.LanguageDatabase で展開する（Expand.java。要 JDK）。
  2. release-data の各MODの namespace から日本語訳を集め、
     名前（アイテム・ブロック等）と説明文を数件ずつ、決まった規則で選ぶ。
  3. src/mod-samples.json に書き出す。サイトのビルド（render.mjs）がこれを読む。

選び方は MOD ID と翻訳キーのハッシュで決めるので、同じ jar からは毎回同じ結果になる。
英語の原文は jar に入っていないため、原文側には翻訳キーのID部分を載せる。
"""
import collections, hashlib, json, os, re, subprocess, sys, tempfile, zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
SITE = os.path.dirname(os.path.dirname(HERE))
RELEASE = os.path.join(os.path.dirname(SITE), "jtrans-release-data.json")
OUT = os.path.join(SITE, "src", "mod-samples.json")
PACK_OUT = os.path.join(SITE, "src", "modpack-samples.json")
COLOR = re.compile(r"[&§][0-9a-z]", re.I)

# 同じ namespace が複数の版にあるときの優先順（翻訳が一番そろっている 1.20.1 から）
PROFILE_ORDER = ["jtrans_1201", "jtrans_1211", "root", "jtrans_1192_fabric", "jtrans_1182_fabric",
                 "jtrans_12111_neoforge", "jtrans_12111_fabric", "jtrans_263_neoforge", "jtrans_263_fabric",
                 "jtrans_2612_neoforge", "jtrans_1122_forge"]

JA = re.compile(r"[\u3040-\u30ff\u3400-\u9fff]")
BAD = re.compile(r"[%§{}$<>\\\n]|&[0-9a-fk-or]")
NAME_KINDS = {"item": "アイテム", "block": "ブロック", "entity": "エンティティ", "effect": "効果",
              "enchantment": "エンチャント", "biome": "バイオーム", "fluid": "液体", "fluid_type": "液体"}
JUNK = re.compile(r"place_?holder|debug|dummy|^test|_test|unused|missing", re.I)
TEXT_HINT = re.compile(r"(^|\.)(desc|description|tooltip|lore|info|tip|flavor|flavour)(\.|$|_|\d)", re.I)

BREAKDOWN = [
    ("アイテム", lambda k: k.startswith("item.")),
    ("ブロック", lambda k: k.startswith("block.")),
    ("エンティティ", lambda k: k.startswith("entity.")),
    ("効果・エンチャント", lambda k: k.startswith(("effect.", "enchantment."))),
    ("進捗", lambda k: k.startswith(("advancements.", "advancement."))),
    ("説明文・ツールチップ", lambda k: bool(TEXT_HINT.search(k))),
    ("画面・設定", lambda k: k.startswith(("gui.", "screen.", "config.", "key.", "text.autoconfig", "container.", "menu.", "options."))),
]


def expand(jar, workdir):
    """jar 内の ja_jp.json を {(profile, namespace): {key: value}} にして返す。"""
    z = zipfile.ZipFile(jar)
    refs, plain = [], {}
    for n in z.namelist():
        m = re.match(r"(?:resourcepacks/([^/]+)/)?assets/([^/]+)/lang/ja_jp\.json$", n)
        if not m:
            continue
        profile, ns = m.group(1) or "root", m.group(2)
        raw = z.read(n)
        if b"__jtrans_db_v1__" in raw[:64]:
            block, file = json.loads(raw)["__jtrans_db_v1__"].split("/")
            refs.append(f"{profile}__{ns}.json\t{block}\t{file}")
        else:
            try:
                plain[(profile, ns)] = json.loads(raw.decode("utf-8-sig"))
            except ValueError:
                pass
    tsv = os.path.join(workdir, "refs.tsv")
    with open(tsv, "w") as f:
        f.write("\n".join(refs) + "\n")
    classes = os.path.join(workdir, "classes")
    os.makedirs(classes, exist_ok=True)
    subprocess.run(["javac", "-cp", os.path.abspath(jar), "-d", classes, os.path.join(HERE, "Expand.java")], check=True)
    out = os.path.join(workdir, "out")
    # jtrans のクラスは起動時に ./config/jtrans を作るので、作業用フォルダで実行する
    subprocess.run(["java", "-cp", f"{os.path.abspath(jar)}{os.pathsep}{classes}", "Expand", tsv, out], check=True, cwd=workdir)
    data = dict(plain)
    for name in os.listdir(out):
        profile, ns = name[:-5].split("__", 1)
        with open(os.path.join(out, name), encoding="utf-8-sig") as f:
            try:
                data[(profile, ns)] = json.load(f)
            except ValueError:
                pass
    return data


def h(*parts):
    return hashlib.sha1("\0".join(parts).encode()).hexdigest()


def mod_namespaces(mod):
    s = set(mod.get("namespaces") or [])
    for v in (mod.get("namespacesByVersion") or {}).values():
        s.update(v or [])
    s.discard("minecraft")
    return sorted(s)


def merged(data, by_ns, ns):
    out = {}
    for profile in sorted(by_ns.get(ns, []), key=lambda p: PROFILE_ORDER.index(p) if p in PROFILE_ORDER else 99, reverse=True):
        out.update(data[(profile, ns)])  # 優先度の高い版で上書き
    return out


def pick(mod_id, entries):
    names, texts = collections.defaultdict(list), []
    for ns, key, ja in entries:
        if not isinstance(ja, str) or not JA.search(ja) or BAD.search(ja):
            continue
        parts = key.split(".")
        if len(parts) == 3 and parts[0] in NAME_KINDS and parts[1] == ns and re.fullmatch(r"[a-z0-9_/]+", parts[2]):
            if 2 <= len(ja) <= 24 and "_" not in ja and not JUNK.search(parts[2]):
                names[NAME_KINDS[parts[0]]].append((h(mod_id, key), parts[2], ja, ns, key))
        elif TEXT_HINT.search(key) and 14 <= len(ja) <= 72 and "_" not in ja:
            texts.append((h(mod_id, key), key, ja, ns))
    picked, used = [], set()
    queues = {k: sorted(v) for k, v in names.items()}
    order = [k for k in NAME_KINDS.values() if k in queues]
    order = list(dict.fromkeys(order))
    while len(picked) < 6 and any(queues.values()):
        for kind in order:
            if queues[kind] and len(picked) < 6:
                _, ident, ja, ns, key = queues[kind].pop(0)
                if ja in used:
                    continue
                used.add(ja)
                picked.append({"kind": kind, "id": ident, "ja": ja, "ns": ns, "key": key})
    seen = used
    for _, key, ja, ns in sorted(texts):
        if len([p for p in picked if p["kind"] == "説明文"]) >= 2:
            break
        if ja in seen:
            continue
        seen.add(ja)
        picked.append({"kind": "説明文", "id": key, "ja": ja, "ns": ns, "key": key})
    return picked


def clean(text):
    text = re.sub(r"&#[0-9a-fA-F]{6}", "", text.replace("\\u0020", " "))
    return re.sub(r"\s+", " ", COLOR.sub("", text)).strip()


def modpack_samples(jar, release):
    """modpack のクエスト文・独自画面の英日対訳から、件数と例を作る。"""
    z = zipfile.ZipFile(jar)
    rows = collections.defaultdict(list)
    text = z.read("META-INF/jtrans/data/control/modpack-text-v2.tsv").decode("utf-8")
    for line in text.splitlines():
        if not line or line.startswith("#"):
            continue
        cols = line.split("\t")
        if len(cols) < 5:
            continue
        pack, kind, en, ja = cols[0], cols[1], cols[3], cols[4]
        # QL（言語キー単位の訳）は1項目が丸ごと対応するので優先する。QS/QI は行単位で、改行位置がずれることがある
        rows[pack].append(("画面・メニュー" if kind == "UI" else "クエスト", en, ja, 0 if kind in ("QL", "UI") else 1))
    # MON SWAT は専用の表（L=完全一致の英日対訳）を使う
    try:
        for line in z.read("jtrans/monswat/data/hardcoded_ja_jp.tsv").decode("utf-8").splitlines():
            cols = line.split("\t")
            if len(cols) == 3 and cols[0] == "L":
                rows["jtrans_pack_mon_swat"].append(("画面・メニュー", cols[1], cols[2], 0))
    except KeyError:
        pass
    packs = {}
    for pack in release.get("modpacks", []):
        items = rows.get(f"jtrans_pack_{pack['id']}", [])
        if not items:
            continue
        uniq = {}
        for kind, en, ja, rank in sorted(items, key=lambda r: r[3]):
            uniq.setdefault(clean(en), (kind, clean(ja), rank))
        counts = collections.Counter(v[0] for v in uniq.values())
        cands = collections.defaultdict(list)
        for en, (kind, ja, rank) in uniq.items():
            if not (14 <= len(en) <= 110 and len(ja) <= 90 and JA.search(ja)):
                continue
            if re.search(r"[{}%\\<>]|\\n|http|^[-+•*🛈ⓘ]", en + " " + ja) or en.startswith(("-", "+", "•")):
                continue
            # 行の途中で切れた断片を避ける：文なら両方が句点で終わる、見出しなら両方とも句点なし
            sentence = en[-1] in ".!?" and ja[-1] in "。！？!?」）)"
            title = en[-1] not in ".!?:,;" and ja[-1] not in "。、：" and len(en) <= 50 and en[0].isupper()
            if sentence or title:
                cands[kind].append((rank, h(pack["id"], en), en, ja))
        picked = []
        for kind, limit in (("クエスト", 5), ("画面・メニュー", 2)):
            for _, _, en, ja in sorted(cands[kind])[:limit]:
                picked.append({"kind": kind, "en": en, "ja": ja})
        packs[pack["id"]] = {"counts": [[k, counts[k]] for k in ("クエスト", "画面・メニュー") if counts[k]],
                             "total": len(uniq), "samples": picked}
    return packs


def main():
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    jar = sys.argv[1]
    release = json.load(open(RELEASE, encoding="utf-8"))
    with tempfile.TemporaryDirectory() as tmp:
        data = expand(jar, tmp)
    by_ns = collections.defaultdict(list)
    for profile, ns in data:
        by_ns[ns].append(profile)
    mods = {}
    for mod in release.get("mods", []):
        entries, keys = [], {}
        for ns in mod_namespaces(mod):
            for key, ja in merged(data, by_ns, ns).items():
                entries.append((ns, key, ja))
                if isinstance(ja, str) and JA.search(ja):
                    keys[key] = ja
        if not keys:
            continue
        breakdown = collections.Counter()
        for key in keys:
            for label, test in BREAKDOWN:
                if test(key):
                    breakdown[label] += 1
                    break
            else:
                breakdown["その他"] += 1
        samples = pick(mod["id"], entries)
        mods[mod["id"]] = {
            "keys": len(keys),
            "breakdown": [[label, breakdown[label]] for label, _ in BREAKDOWN + [("その他", None)] if breakdown[label]],
            "samples": samples,
        }
    payload = {
        "_note": "scripts/mod-samples/make_mod_samples.py が生成。MODページの「翻訳例」「翻訳の内訳」に使う。手で編集しないこと。",
        "source": os.path.basename(jar),
        "release": release.get("release", {}).get("version"),
        "mods": mods,
    }
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False, separators=(",", ":"))
        f.write("\n")
    packs = modpack_samples(jar, release)
    with open(PACK_OUT, "w", encoding="utf-8") as f:
        json.dump({"_note": payload["_note"].replace("MODページ", "modpackページ"), "source": payload["source"],
                   "release": payload["release"], "modpacks": packs}, f, ensure_ascii=False, indent=1)
        f.write("\n")
    print(f"{PACK_OUT}: {len(packs)} modpack")
    with_samples = sum(1 for v in mods.values() if len(v["samples"]) >= 5)
    print(f"{OUT}: {len(mods)} MOD（翻訳例5件以上: {with_samples}）, {os.path.getsize(OUT)/1024/1024:.1f}MB")


if __name__ == "__main__":
    main()
