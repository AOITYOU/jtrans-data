"""原文と訳が食い違っていないかを調べる。

MODの更新で原文だけが変わると、同じキーでも訳が別の文のままになることがある。
全MODの対訳から「この英単語があれば、訳にはこの字が出やすい」という対応を数え、それがほとんど出てこない組みを見つける。
"""
import collections, re

WORD = re.compile(r"[a-z]{3,}")
STOP = set("the and for with you your are can will this that from when has have not all any into its was but out who per than then they them their there which while also only more most very been being does each other some such these those what where".split())


def words(en):
    return {re.sub(r"(?<=[a-z]{3})(ies|es|s|ing|ed)$", "", w) for w in WORD.findall(en.lower().replace("'s", ""))} - STOP


def grams(ja):
    ja = re.sub(r"[^ぁ-んァ-ヶー一-龯々]", " ", ja)
    out = {c for c in ja if "一" <= c <= "龯"}
    out.update(ja[i:i + 2] for i in range(len(ja) - 1) if " " not in ja[i:i + 2] and not re.fullmatch(r"[ぁ-ん]{2}", ja[i:i + 2]))
    return out


class Matcher:
    def __init__(self, pairs, least=8):
        pairs = [(words(en), grams(ja)) for en, ja in set(pairs)]
        self.count = collections.Counter(w for ws, _ in pairs for w in ws)
        chars, joint = collections.Counter(g for _, gs in pairs for g in gs), collections.defaultdict(collections.Counter)
        for ws, gs in pairs:
            for w in ws:
                if self.count[w] >= least:
                    joint[w].update(gs)
        self.table = {}
        for w, found in joint.items():
            top = sorted(((2 * n / (self.count[w] + chars[g]), n / self.count[w], g) for g, n in found.most_common(60)), reverse=True)[:8]
            # 訳が決まっている（どれかの字が半分以上の訳に出る）単語だけを手がかりにする
            if top and max(share for _, share, _ in top) >= 0.5 and top[0][0] >= 0.15:
                self.table[w] = {g for dice, share, g in top if share >= 0.04}

    def missing(self, en, ja):
        """手がかりになる単語の数と、そのうち訳に見当たらない単語。"""
        known, gs = [w for w in words(en) if w in self.table], grams(ja)
        return len(known), [w for w in known if not self.table[w] & gs]
