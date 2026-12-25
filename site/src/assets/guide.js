/* 翻訳の前後比較：つまみで境目を動かす。初めて見えたときに一度だけ、英語の画面から境目を滑らせる */
(() => {
  const still = matchMedia("(prefers-reduced-motion: reduce)");
  document.querySelectorAll(".compare-range").forEach((range) => {
    const stage = range.closest(".compare-stage"), images = [...stage.querySelectorAll("img")];
    let raf = 0;
    // 隠れている側の画像は、見える前に読んでおく
    const load = () => Promise.all(images.map((image) => {
      image.loading = "eager";
      return image.decode().catch(() => {});
    }));
    const show = (value) => stage.style.setProperty("--split", `${value}%`);
    const stop = () => {
      cancelAnimationFrame(raf);
      show(range.value);
    };
    range.addEventListener("input", stop);
    show(range.value);
    if (still.matches || !("IntersectionObserver" in window)) return;
    const watch = new IntersectionObserver(async ([entry]) => {
      if (!entry.isIntersecting) return;
      watch.disconnect();
      await load();
      const start = performance.now(), from = 100, to = Number(range.value);
      const step = (now) => {
        const t = Math.min(1, Math.max(0, now - start - 350) / 1100), k = t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2;
        show(from + (to - from) * k);
        if (t < 1) raf = requestAnimationFrame(step);
      };
      raf = requestAnimationFrame(step);
      range.addEventListener("pointerdown", stop, { once: true });
    }, { threshold: 0.6 });
    const near = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      near.disconnect();
      load();
    }, { rootMargin: "600px" });
    show(100);
    near.observe(stage);
    watch.observe(stage);
  });
})();
