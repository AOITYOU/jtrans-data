/* 切り替えボタンの下線を、前に選んでいたところから滑らせる。home.js と check.js で使う */
const still = matchMedia("(prefers-reduced-motion: reduce)");

export const press = (tabs, index) => {
  const before = tabs.find((tab) => tab.getAttribute("aria-pressed") === "true"), after = tabs[index];
  tabs.forEach((tab) => tab.setAttribute("aria-pressed", String(tab === after)));
  if (still.matches || !before || !after || before === after || !after.animate) return;
  const a = before.getBoundingClientRect(), b = after.getBoundingClientRect();
  if (!b.width || Math.abs(a.top - b.top) > 1) return;
  after.animate(
    [{ transform: `translateX(${a.left - b.left}px) scaleX(${a.width / b.width})` }, { transform: "none" }],
    { duration: 280, easing: "cubic-bezier(.3, 0, .1, 1)", pseudoElement: "::after" },
  );
};

// 選び直した一覧の中身が入れ替わったことを、短い濃淡の変化で知らせる
export const refresh = (...nodes) => {
  if (still.matches) return;
  nodes.forEach((node) => node.animate?.([{ opacity: 0.25 }, { opacity: 1 }], { duration: 220, easing: "ease-out" }));
};
