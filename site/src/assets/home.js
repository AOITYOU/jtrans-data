/* トップページ：検索・バージョン切り替え・一覧と、冒頭の紋の動き。
   一覧のデータは /api/mods.json（ビルド時に作る軽い一覧）。 */
(() => {
  const $ = (id) => document.getElementById(id);
  const el = (tag, cls, text) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text != null) node.textContent = text;
    return node;
  };

  /* ---------- 一覧 ---------- */
  const PAGE = 50;
  const STORE = "jtrans-env";
  const vers = [...document.querySelectorAll(".ver")];
  const tabs = [...document.querySelectorAll(".main .tab")];
  const versions = vers.slice(1).map((ver) => ver.dataset.version);
  const loaders = tabs.slice(1).map((tab) => tab.dataset.loader);
  const search = $("search"), rows = $("rows"), more = $("more"), none = $("none"), excluded = $("excluded");
  const others = $("others"), otherRows = $("otherRows"), live = $("live");
  // v・l は並び順の番号。-1 は「すべて」
  const state = { q: "", v: vers.findIndex((ver) => ver.hasAttribute("aria-current")) - 1, l: -1, n: PAGE };
  let data = null;
  let turn = 0;

  const key = (text) => String(text).normalize("NFKC").toLowerCase().replace(/[\s'’`:：_\-・.,!()[\]]/g, "");
  // mod[2] はバージョンごとに1文字。対応するMODローダーを16進の1桁で表す
  const has = (mod, v, l) => (v < 0 ? [...mod[2]] : [mod[2][v]]).some((hex) => {
    const bits = parseInt(hex, 16);
    return l < 0 ? bits > 0 : (bits >> l) & 1;
  });
  const support = (mod, v, l) => (v < 0
    ? versions.filter((_, i) => has(mod, i, l))
    : loaders.filter((_, i) => has(mod, v, i))).join("、");
  const row = (mod, v, l) => {
    const item = el("li"), link = el("a", "row");
    link.href = `/mods/${encodeURIComponent(mod[1])}/`;
    link.append(el("b", "", mod[0]), el("span", "", support(mod, v, l)));
    item.append(link);
    return item;
  };

  const mark = () => {
    vers.forEach((ver, i) => (i - 1 === state.v ? ver.setAttribute("aria-current", "true") : ver.removeAttribute("aria-current")));
    tabs.forEach((tab, i) => tab.setAttribute("aria-pressed", String(i - 1 === state.l)));
  };
  const save = () => {
    const mc = state.v < 0 ? "all" : versions[state.v];
    const url = new URL(location.href);
    const put = (name, value) => (value ? url.searchParams.set(name, value) : url.searchParams.delete(name));
    put("q", state.q.trim());
    put("mc", mc);
    put("loader", state.l < 0 ? "" : loaders[state.l]);
    history.replaceState(history.state, "", url);
    try { localStorage.setItem(STORE, mc); } catch { /* 保存できない環境 */ }
  };

  const draw = () => {
    mark();
    if (!data) return;
    const word = key(state.q);
    let found = data.mods;
    if (word) {
      const rank = (mod) => {
        const name = key(mod[0].replace(/^the /i, ""));
        return name === word ? 0 : name.startsWith(word) ? 1 : name.includes(word) ? 2 : 3;
      };
      found = found.filter((mod) => mod.key.includes(word))
        .map((mod) => [rank(mod), mod])
        .sort((a, b) => a[0] - b[0] || a[1][0].length - b[1][0].length)
        .map((pair) => pair[1]);
    }
    const hit = found.filter((mod) => has(mod, state.v, state.l));
    rows.replaceChildren(...hit.slice(0, state.n).map((mod) => row(mod, state.v, state.l)));
    more.hidden = hit.length <= state.n;

    // 選んだバージョンやMODローダーにないものは、別枠で出す
    const rest = word ? found.filter((mod) => !has(mod, state.v, state.l)) : [];
    otherRows.replaceChildren(...rest.slice(0, 12).map((mod) => row(mod, -1, -1)));
    others.hidden = !rest.length;

    const out = word ? data.excluded.filter((item) => key(item[0]).includes(word)) : [];
    excluded.replaceChildren(...out.map(([name, reason]) => {
      const item = el("details");
      item.append(el("summary", "", `${name}は対象外です`), el("p", "", reason));
      return item;
    }));
    excluded.hidden = !out.length;

    none.hidden = hit.length > 0 || out.length > 0;
    none.firstElementChild.textContent = rest.length ? "選んだ環境に対応するMODはありません" : "条件に合う対応MODはありません";
    live.textContent = `${hit.length.toLocaleString("en-US")} MOD`;
    tabs.forEach((tab, i) => { tab.disabled = i > 0 && !data.mods.some((mod) => has(mod, state.v, i - 1)); });
  };
  const change = (next) => {
    Object.assign(state, next, { n: PAGE });
    draw();
    save();
  };

  const params = new URLSearchParams(location.search);
  let mc = params.get("mc");
  if (!mc) { try { mc = localStorage.getItem(STORE); } catch { /* 読めない環境 */ } }
  if (mc === "all") state.v = -1;
  else if (versions.includes(mc)) state.v = versions.indexOf(mc);
  state.l = loaders.indexOf(params.get("loader"));
  state.q = search.value = params.get("q") || "";
  mark();

  let timer = 0;
  search.addEventListener("input", () => {
    clearTimeout(timer);
    timer = setTimeout(() => change({ q: search.value }), 80);
  });
  tabs.forEach((tab, i) => tab.addEventListener("click", () => change({ l: i - 1 })));
  more.addEventListener("click", () => {
    state.n += PAGE;
    draw();
  });
  vers.forEach((ver, i) => ver.addEventListener("click", (event) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.button) return;
    event.preventDefault();
    const v = i - 1;
    if (v === state.v) return;
    turn += v > state.v ? 120 : -120;
    const lost = data && state.l >= 0 && !data.mods.some((mod) => has(mod, v, state.l));
    change({ v, l: lost ? -1 : state.l });
    if (wide.matches) window.scrollTo({ top: Math.min(scrollY, field.offsetHeight) });
    wake();
  }));

  fetch("/api/mods.json")
    .then((res) => (res.ok ? res.json() : Promise.reject(new Error(res.status))))
    .then((json) => {
      json.mods.forEach((mod) => { mod.key = key(`${mod[0]} ${mod[1]} ${mod[3] || ""}`); });
      data = json;
      draw();
    })
    .catch(() => { $("failed").hidden = false; });

  /* ---------- 紋 ----------
     紋は画面に一つだけ。冒頭ではのぞき穴、スクロールすると選んだバージョンの印になる。
     冒頭での大きさは field の文字の大きさ（em）で決める。 */
  const field = $("field"), ja = field.querySelector(".ja"), jaText = ja.firstElementChild, all = $("all");
  const mon = $("mon"), lens = mon.querySelector("g"), disc = mon.querySelector(".disc"), ring = mon.querySelector(".ring"), petal = mon.querySelector(".petal");
  const wide = matchMedia("(min-width: 900px)"), still = matchMedia("(prefers-reduced-motion: reduce)");
  const REST = 2.95, OPEN = 3.72;   // 輪の内側の半径。閉じたとき・開いたとき
  const STOPS = [[0.69, 0.43], [0.3, 0.57], [0.62, 0.64], [0.24, 0.43]];   // 何もしないときに見せる場所
  const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
  const smooth = (x) => { x = clamp(x); return x * x * (3 - 2 * x); };
  const mix = (a, b, k) => a + (b - a) * k;
  const near = (a, b, dt, speed) => (still.matches || Math.abs(a - b) < 1e-3 ? b : a + (b - a) * (1 - Math.exp(-dt * speed)));

  let x = null, y = 0, open = 0, grow = 0, whole = false, over = false, px = 0, py = 0;
  let idle = 0, rot = 0, rel = null, start = null, last = 0, raf = 0;

  const frame = (now) => {
    raf = 0;
    if (start === null) start = last = now;
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const box = field.getBoundingClientRect(), em = parseFloat(getComputedStyle(field).fontSize);
    const W = box.width, H = box.height;
    const p = wide.matches ? smooth(scrollY / (H * 0.78)) : 0;
    const home = [wide.matches ? 0.7 : 0.6, 0.5];
    if (!over && now - start > 1600) idle += dt;
    if (x === null) [x, y] = [home[0] * W, home[1] * H];

    // 行き先
    let tx = home[0] * W, ty = home[1] * H, to = 0;
    if (over || whole) [tx, ty, to] = over ? [px, py, 1] : [x, y, 1];
    else if (still.matches) [tx, ty, to] = [STOPS[0][0] * W, STOPS[0][1] * H, 1];
    else if (idle > 0.2) {
      const stop = STOPS[Math.floor((idle - 0.2) / 3.6) % 6];
      if (stop) [tx, ty, to] = [stop[0] * W, stop[1] * H, 1];
    }
    to *= clamp(1 - p * 3);
    x = near(x, tx, dt, over ? 16 : 2.6);
    y = near(y, ty, dt, over ? 16 : 2.6);
    open = near(open, to, dt, p > 0 ? 14 : over ? 9 : 3.2);
    grow = near(grow, whole ? 1 : 0, dt, whole ? 3 : 6);
    const done = grow > 0.985;   // 全体が日本語になった

    let r = mix(REST, OPEN, open) * em + (done ? 0 : grow * grow * W * 1.2);
    let w = mix(REST * em * 0.217, Math.max(4, OPEN * em * 0.03), open);
    let cx = box.left + x, cy = box.top + y, alpha = done ? 0 : 1;
    if (wide.matches) {
      const column = vers[0].getBoundingClientRect(), target = vers[state.v + 1].getBoundingClientRect().top - column.top;
      rel = rel === null || p < 1 ? target : near(rel, target, dt, 12);
      rot = near(rot, turn, dt, 9);
      cx = mix(cx, column.left + 20, smooth(p * 1.9));
      cy = mix(cy, column.top + rel + column.height / 2, p);
      w = mix(w / r, 0.217, p);
      r *= Math.pow(16.4 / r, p);
      w *= r;
      if (done) alpha = clamp((p - 0.6) / 0.4);
    }

    ja.style.clipPath = done ? "none" : `circle(${(r + w / 2).toFixed(1)}px at ${(cx - box.left).toFixed(1)}px ${(cy - box.top).toFixed(1)}px)`;
    jaText.style.opacity = done ? 1 : (clamp((open - 0.15) / 0.6) * clamp(1 - p * 8)).toFixed(3);
    const o = done ? (p > 0.5 ? 0 : 1) : open;
    disc.setAttribute("r", r.toFixed(1));
    disc.setAttribute("opacity", clamp(1 - o * 4).toFixed(3));
    ring.setAttribute("r", (r + w / 2).toFixed(2));
    ring.setAttribute("stroke-width", w.toFixed(2));
    petal.setAttribute("transform", `rotate(${(o * 120 + rot).toFixed(1)}) scale(${((r / 474) * Math.max(0, 1 - o * 1.12)).toFixed(5)})`);
    petal.style.visibility = o > 0.88 ? "hidden" : "visible";
    lens.setAttribute("transform", `translate(${cx.toFixed(1)} ${cy.toFixed(1)})`);
    lens.setAttribute("opacity", alpha.toFixed(3));
    mon.style.visibility = "visible";

    // 冒頭が見えている間と、印が動いている間だけ描く
    const shown = box.bottom > 0 && p < 1 && (!still.matches || over || whole);
    if (shown || Math.abs(rot - turn) > 0.05 || Math.abs(open - to) > 0.002) wake();
  };
  function wake() { if (!raf) raf = requestAnimationFrame(frame); }

  const move = (event) => {
    const box = field.getBoundingClientRect();
    px = event.clientX - box.left;
    py = event.clientY - box.top;
    over = true;
    idle = 0;
    wake();
  };
  const leave = () => {
    over = false;
    idle = 0;
    wake();
  };
  const toggle = () => {
    whole = !whole;
    all.setAttribute("aria-pressed", String(whole));
    all.textContent = whole ? "英語に戻す" : "すべて日本語にする";
    wake();
  };
  field.addEventListener("pointermove", move);
  field.addEventListener("pointerdown", move);
  field.addEventListener("pointerleave", leave);
  field.addEventListener("pointercancel", leave);
  field.addEventListener("click", toggle);
  all.addEventListener("click", toggle);
  addEventListener("scroll", wake, { passive: true });
  addEventListener("resize", () => {
    x = null;
    wake();
  });
  document.fonts?.ready.then(wake);
  wake();
})();
