// MOD名のカタカナ読みを、単語ごとの読み（word-readings.json）から組み立てる（検索用）
const key = (word) => word.toLowerCase().replace(/'/g, "");

// 「TaCZ」のようにひとまとまりで読みが決まっている語は分けず、「BetterEnd」は「Better」「End」に分ける
export function splitWords(name, table = {}) {
  const chunks = name.replace(/’/g, "'").replace(/(\d)'s\b/g, "$1").match(/[A-Za-zÀ-ÿ']+|\d+/g) || [];
  return chunks.flatMap((chunk) => (table[key(chunk)] ? [chunk]
    : chunk.replace(/[a-z](?=[A-Z])|[A-Z](?=[A-Z][a-z])/g, "$& ").split(" ")))
    .map((word) => word.replace(/^'+|'+$/g, "")).filter(Boolean);
}

// 略語（大文字だけの2〜5文字）は、表になければ英字のまま残す
export const isAcronym = (word) => /^[A-Z]{2,5}$/.test(word);

export function readingOf(name, table) {
  const words = splitWords(name.replace(/^the\s+/i, ""), table);
  const kana = words.map((word) => table[key(word)]);
  return kana.some(Boolean) ? words.map((word, i) => kana[i] || word).join("") : "";
}
