/* ぷの字を、最初の表示に間に合わせる（<head> に直接書き込む）。
   ぷ.com の live.js を待たずに手書きのフォントを取りに行き、そろうまで文字を出さない。
   そのあとの書き足しと新しい版は live.js が受け持つ */
(() => {
  const root = "https://xn--39j.com/", html = document.documentElement, set = document.fonts;
  if (!set || !window.FontFace) return;
  let mine = 0;
  const use = (live) => {
    const names = ["punoji-now", live && live !== mine && `punoji-v${live}`, mine && `puno-v${mine}`, "Puno Kanji", "punoji-kanji", "punoji-more"];
    html.style.setProperty("--puno", names.filter(Boolean).map((name) => `"${name}"`).join());
  };
  const load = (version) => {
    if (!(version > 0)) throw 0;
    const face = new FontFace(`puno-v${mine = version}`, `url("${root}fonts/font-v${version}.woff2")`, { display: "block" });
    set.add(face);
    use();
    return face.load();
  };
  // live.js が新しい版に切り替えたら、それに合わせる
  new MutationObserver(() => {
    const live = Number(html.style.getPropertyValue("--punoji").match(/punoji-v(\d+)/)?.[1]);
    if (live && live !== seen) use(seen = live);
  }).observe(html, { attributes: true, attributeFilter: ["style"] });
  let seen = 0, kept = 0;
  try { kept = JSON.parse(localStorage.getItem("punoji-live")).v; } catch { /* はじめて開いた */ }

  html.classList.add("wait");
  const show = () => html.classList.remove("wait");
  setTimeout(show, 3000);   // つながらないときは、端末の書体で出す
  const parsed = new Promise((done) => (document.readyState === "loading" ? document.addEventListener("DOMContentLoaded", done) : done()));
  const hand = kept > 0 ? load(kept) : fetch(`${root}api/versions/latest`).then((r) => r.json()).then((d) => load(d.version));
  // 仮の漢字も、手書きのフォントと並べて取りに行く（見た目の指定が届いたあとの、最初の描画のとき）
  const kanji = () => set.load('16px "Puno Kanji"', document.body.innerText);
  parsed.then(() => requestAnimationFrame(kanji));
  Promise.all([hand, parsed]).then(kanji).then(show, show);
  // 同じフォントを二重に取りに行かないよう、live.js は手書きのフォントのあとに読み込む
  const live = () => {
    const script = document.createElement("script");
    script.src = `${root}live.js`;
    document.head.append(script);
  };
  hand.then(live, live);
})();
