/* バージョン別の一覧：下へ進むと続きが出る */
import { endless } from "./endless.js";

(() => {
  // 一覧まで進んでからほかのバージョンに移ったときは、移った先でも一覧の位置から始める
  const PLACE = "jtrans-list", landing = document.querySelector(".landing");
  const start = () => landing.getBoundingClientRect().top + scrollY - document.querySelector(".mast").offsetHeight;
  try {
    const inside = document.referrer.startsWith(`${location.origin}/minecraft/`);
    if (inside && sessionStorage.getItem(PLACE) && performance.getEntriesByType("navigation")[0]?.type === "navigate") {
      // 文字の読み込みで高さが変わることがあるので、そのあとにも合わせ直す
      const place = () => scrollTo(0, start());
      place();
      document.fonts?.ready.then(() => requestAnimationFrame(() => { if (Math.abs(scrollY - start()) < 300) place(); }));
    }
    addEventListener("pagehide", () => (scrollY >= start() - 1 ? sessionStorage.setItem(PLACE, "1") : sessionStorage.removeItem(PLACE)));
  } catch { /* 保存できない環境 */ }

  // 長いので最初は一部だけ見せ、下へ進んだら続きを出す。戻ってきたときは、出していた件数から始める
  const STEP = 100, list = landing.querySelector(".rows"), items = [...list.children];
  let shown = Math.max(STEP, history.state?.n || 0);
  if (items.length <= shown) return;
  items.slice(shown).forEach((item) => { item.hidden = true; });
  endless(list, () => {
    items.slice(shown, shown += STEP).forEach((item) => { item.hidden = false; });
    return shown < items.length;
  })();
  addEventListener("pagehide", () => history.replaceState({ n: shown }, ""));
})();
