/* バージョン別の一覧：長いので最初は一部だけ見せ、ボタンで残りをすべて出す */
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

  const FIRST = 100;
  const list = document.querySelector(".landing .rows"), rest = [...list.children].slice(FIRST);
  if (rest.length < 20 || history.state?.all) return;
  rest.forEach((item) => { item.hidden = true; });
  const more = document.createElement("button");
  more.type = "button";
  more.className = "button more";
  more.textContent = `残りの${rest.length.toLocaleString("en-US")} MODを表示`;
  more.addEventListener("click", () => {
    rest.forEach((item) => { item.hidden = false; });
    more.remove();
    rest[0].firstElementChild.focus({ preventScroll: true });
    history.replaceState({ all: true }, "");
  });
  list.after(more);
})();
