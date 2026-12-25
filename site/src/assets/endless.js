/* 一覧の続きを、下端が近づいたら自動で足していく。home.js と landing.js で使う。
   load は続きを足し、まだ残りがあれば true を返す */
export const endless = (list, load) => {
  const end = document.createElement("div");
  end.setAttribute("aria-hidden", "true");
  list.after(end);
  const watch = new IntersectionObserver((entries) => {
    if (!entries.at(-1).isIntersecting) return;
    watch.unobserve(end);
    if (load()) watch.observe(end);   // 足しても画面が埋まらなければ、続けてもう一度足す
  }, { rootMargin: "0px 0px 1500px" });
  // 一覧を作り直したときに、もう一度見張りを始める
  return () => {
    watch.unobserve(end);
    watch.observe(end);
  };
};
