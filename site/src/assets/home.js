/* トップページ：検索・バージョン切り替え・一覧と、冒頭の紋の動き。
   一覧のデータは /api/mods.json（ビルド時に作る軽い一覧）。 */
import { endless } from "./endless.js";
import { press, refresh } from "./tabs.js";

(() => {
  const $ = (id) => document.getElementById(id);
  const el = (tag, cls, text) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text != null) node.textContent = text;
    return node;
  };

  /* ---------- 一覧 ---------- */
  const PAGE = 50, STEP = 100;   // はじめに出す件数と、下へ進むたびに足す件数
  const STORE = "jtrans-env";
  const vers = [...document.querySelectorAll(".ver")];
  const tabs = [...document.querySelectorAll(".filters .tabs .tab")];
  const versions = vers.slice(1).map((ver) => ver.dataset.version);
  const loaders = tabs.slice(1).map((tab) => tab.dataset.loader);
  const search = $("search"), rows = $("rows"), none = $("none"), near = $("near"), excluded = $("excluded");
  const others = $("others"), otherRows = $("otherRows"), shaders = $("shaders"), shaderRows = $("shaderRows"), fresh = $("fresh"), live = $("live");
  // v・l は並び順の番号。-1 は「すべて」
  const state = { q: "", v: vers.findIndex((ver) => ver.hasAttribute("aria-current")) - 1, l: -1, fresh: false, n: PAGE };
  let data = null, back = null, hits = [];
  let turn = 0;

  // カタカナの書き方の違い（ディライト／デライト、メイド／メード、ヴ／ブ、っ・ーの有無など）をそろえる
  const kana = (text) => text
    .replace(/[ぁ-ゖ]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 96))
    .replace(/[ッー]/g, "")
    .replace(/ヴ/g, "ブ").replace(/ブァ/g, "バ").replace(/ブィ/g, "ビ").replace(/ブェ/g, "ベ").replace(/ブォ/g, "ボ")
    .replace(/ディウ/g, "ジウ").replace(/ティ/g, "テ").replace(/ディ/g, "デ").replace(/トゥ/g, "ト").replace(/ドゥ/g, "ド")
    .replace(/[ァィゥェォャュョ]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 1))
    .replace(/([エケセテネヘメレゲゼデベペ])イ/g, "$1").replace(/([オコソトノホモヨロゴゾドボポ])ウ/g, "$1")
    .replace(/ヂ/g, "ジ").replace(/ヅ|ズ/g, "ス");
  const key = (text) => {
    const plain = String(text).normalize("NFKC").toLowerCase().replace(/[\s'’`:：_\-・.,!()[\]]/g, "");
    return /[ぁ-ヶ]/.test(plain) ? kana(plain) : plain;
  };
  // text の中で word にいちばん似た部分との違い（文字数）。limit を超えたら打ち切る
  const gap = (word, text, limit) => {
    let prev = new Array(text.length + 1).fill(0);
    for (let i = 1; i <= word.length; i += 1) {
      const next = [i];
      let least = i;
      for (let j = 1; j <= text.length; j += 1) {
        next[j] = Math.min(prev[j] + 1, next[j - 1] + 1, prev[j - 1] + (word[i - 1] === text[j - 1] ? 0 : 1));
        if (next[j] < least) least = next[j];
      }
      if (least > limit) return Infinity;
      prev = next;
    }
    return Math.min(...prev);
  };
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
    press(tabs, state.l + 1);
    fresh?.setAttribute("aria-pressed", String(state.fresh));
  };
  const save = () => {
    const mc = state.v < 0 ? "all" : versions[state.v];
    const url = new URL(location.href);
    const put = (name, value) => (value ? url.searchParams.set(name, value) : url.searchParams.delete(name));
    put("q", state.q.trim());
    put("mc", mc);
    put("loader", state.l < 0 ? "" : loaders[state.l]);
    put("new", state.fresh ? "1" : "");
    history.replaceState(history.state, "", url);
    try { localStorage.setItem(STORE, mc); } catch { /* 保存できない環境 */ }
  };

  const extend = endless(rows, () => {
    rows.append(...hits.slice(state.n, state.n + STEP).map((mod) => row(mod, state.v, state.l)));
    state.n = Math.min(state.n + STEP, Math.max(hits.length, PAGE));
    return state.n < hits.length;
  });

  const draw = () => {
    mark();
    if (!data) return;
    const word = key(state.q);
    const out = word ? data.excluded.filter((item) => key(item[0]).includes(word)) : [];
    const shader = word ? data.shaders.filter((item) => item.key.includes(word)) : [];
    let found = data.mods, close = false;
    if (word) {
      // 名前順のまま。検索した言葉と同じ名前のMODだけ先頭に置く
      const same = (mod) => mod.name === word || mod.reading === word;
      found = found.filter((mod) => mod.key.includes(word) || mod.reading.includes(word));
      found = [...found.filter(same), ...found.filter((mod) => !same(mod))];
      if (!found.length && !out.length && !shader.length && word.length > 3) {
        // 見つからないときは、綴りや読みが近いMODを近い順に出す
        const limit = word.length > 7 ? 2 : 1;
        found = data.mods.map((mod) => [Math.min(gap(word, mod.name, limit), gap(word, mod.reading, limit)), mod])
          .filter((pair) => pair[0] <= limit).sort((a, b) => a[0] - b[0] || a[1].name.length - b[1].name.length).map((pair) => pair[1]);
        close = found.length > 0;
      }
    }
    if (state.fresh) found = found.filter((mod) => mod[5]);
    const hit = found.filter((mod) => has(mod, state.v, state.l));
    hits = hit;
    rows.replaceChildren(...hit.slice(0, state.n).map((mod) => row(mod, state.v, state.l)));
    extend();

    // 選んだバージョンやMODローダーにないものは、別枠で出す
    const rest = word || state.fresh ? found.filter((mod) => !has(mod, state.v, state.l)) : [];
    otherRows.replaceChildren(...rest.slice(0, state.fresh ? undefined : 12).map((mod) => row(mod, -1, -1)));
    others.hidden = !rest.length;

    excluded.replaceChildren(...out.map(([name, reason]) => el("p", "", `${name}は対象外です。${reason}`)));
    excluded.hidden = !out.length;

    shaderRows.replaceChildren(...shader.slice(0, 12).map(([name, id]) => {
      const item = el("li"), link = el("a", "row");
      link.href = `/shaders/#${encodeURIComponent(id)}`;
      link.append(el("b", "", name), el("span", "", "設定画面"));
      item.append(link);
      return item;
    }));
    shaders.hidden = !shader.length;

    near.hidden = !close || !hit.length;
    none.hidden = hit.length > 0 || out.length > 0 || (!rest.length && shader.length > 0);
    none.firstElementChild.textContent = rest.length ? "選んだ環境に対応するMODはありません" : "条件に合う対応MODはありません";
    live.textContent = `${hit.length.toLocaleString("en-US")} MOD`;
    tabs.forEach((tab, i) => { tab.disabled = i > 0 && !data.mods.some((mod) => has(mod, state.v, i - 1)); });
  };
  const change = (next) => {
    Object.assign(state, next, { n: PAGE });
    draw();
    save();
    if (!("q" in next)) refresh(rows, otherRows);
  };

  const params = new URLSearchParams(location.search);
  let mc = params.get("mc");
  if (!mc) { try { mc = localStorage.getItem(STORE); } catch { /* 読めない環境 */ } }
  if (mc === "all") state.v = -1;
  else if (versions.includes(mc)) state.v = versions.indexOf(mc);
  state.l = loaders.indexOf(params.get("loader"));
  state.fresh = Boolean(fresh) && params.get("new") === "1";
  state.q = search.value = params.get("q") || "";
  // MODのページから戻ったときは、出していた件数とスクロール位置も戻す
  if (history.state?.n) {
    state.n = history.state.n;
    back = history.state.y;
  }
  addEventListener("pagehide", () => history.replaceState({ n: state.n, y: scrollY }, ""));
  mark();

  let timer = 0;
  search.addEventListener("input", () => {
    clearTimeout(timer);
    timer = setTimeout(() => change({ q: search.value }), 80);
  });
  tabs.forEach((tab, i) => tab.addEventListener("click", () => change({ l: i - 1 })));
  fresh?.addEventListener("click", () => change({ fresh: !state.fresh }));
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
      json.mods.forEach((mod) => {
        mod.key = [mod[0], mod[1], ...mod[3].split(" ")].map(key).join(" ");
        mod.name = key(mod[0].replace(/^the /i, ""));
        mod.reading = key(mod[4]);
      });
      json.shaders.forEach((item) => { item.key = `${key(item[0])} ${key(item[2])}`; });
      data = json;
      draw();
      if (back && Math.abs(scrollY - back) > 2) window.scrollTo(0, back);
    })
    .catch(() => { $("failed").hidden = false; });

  /* ---------- 紋 ----------
     紋は画面に一つだけ。冒頭ではのぞき穴、スクロールすると選んだバージョンの印になる。
     居場所は「冒頭」か「印」のどちらかで、途中では止まらない（pass が 0 か 1 に落ち着く）。
     冒頭での大きさは field の文字の大きさ（em）で決める。 */
  const field = $("field"), ja = field.querySelector(".ja"), jaText = ja.firstElementChild, all = $("all"), pair = $("pair");
  const mon = $("mon"), lens = mon.querySelector("g"), disc = mon.querySelector(".disc"), ring = mon.querySelector(".ring"), petal = mon.querySelector(".petal");
  const wide = matchMedia("(min-width: 900px)"), still = matchMedia("(prefers-reduced-motion: reduce)");
  const REST = 2.95, OPEN = 3.72;   // 輪の内側の半径（em）。閉じたとき・開いたとき
  const STOPS = 5, BREAK = 4;       // 何もしないときに見せる文の数と、そのあと休む秒数
  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  const smooth = (v) => { v = clamp(v); return v * v * (3 - 2 * v); };
  const mix = (a, b, k) => a + (b - a) * k;

  // 速さを保ったまま目標へ寄せる。time はおおよその所要時間（秒）。動き出しも止まり際も急に変わらない
  const spring = (v = 0) => ({ v, d: 0, to: v });
  const pull = (s, to, time, dt) => {
    s.to = to;
    if (still.matches || (Math.abs(s.v - to) < 1e-3 && Math.abs(s.d) < 1e-3)) {
      s.v = to;
      s.d = 0;
      return to;
    }
    const w = 2 / time, gap = s.v - to, t = (s.d + w * gap) * dt, e = Math.exp(-w * dt);
    s.d = (s.d - w * t) * e;
    s.v = to + (gap + t) * e;
    return s.v;
  };

  /* 文の位置（field の左上が基準） */
  let em = 0, W = 0, H = 0, words = [], tour = [], shown = null;
  const measure = () => {
    const box = field.getBoundingClientRect();
    em = parseFloat(getComputedStyle(field).fontSize);
    W = box.width;
    H = box.height;
    words = [...field.querySelectorAll(".en span")].map((node) => {
      const area = node.getBoundingClientRect(), text = node.lastElementChild;
      const range = document.createRange();
      range.selectNodeContents(text);
      return {
        node, left: area.left - box.left, right: area.right - box.left, y: (area.top + area.bottom) / 2 - box.top,
        long: range.getBoundingClientRect().width, order: Number(node.dataset.tour || 0),
      };
    });
    tour = words.filter((word) => word.order && word.left > -0.1 * em && word.left + word.long < W)
      .sort((a, b) => a.order - b.order).slice(0, STOPS);
    if (!shown) caption(tour[0]);
  };
  const wordAt = (cx, cy) => {
    const line = Math.min(...words.map((word) => Math.abs(word.y - cy)));
    const off = (word) => Math.max(word.left - cx, cx - word.right, 0);
    return words.filter((word) => Math.abs(word.y - cy) < line + 1).reduce((best, word) => (off(word) < off(best) ? word : best));
  };
  const caption = (word) => {
    if (!word || word === shown) return;
    shown = word;
    const [en, text, name] = pair.children;
    en.textContent = word.node.firstElementChild.textContent;
    text.textContent = word.node.lastElementChild.textContent;
    name.textContent = word.node.dataset.mod;
  };
  // 訳の端から端までを、輪の中に収めながら読む
  const readFrom = (word) => word.left + Math.min(2.4 * em, word.long / 2);
  const readTo = (word) => word.left + Math.max(word.long - 2.4 * em, word.long / 2);

  const x = spring(), y = spring(), open = spring(), grow = spring(), rel = spring(), rot = spring(), pass = spring();
  let ready = false, whole = false, over = false, docked = false, mouse = [0, 0], follow = 0;
  let wait = 0, stop = 0, held = 0, start = null, last = 0, raf = 0;

  const frame = (now) => {
    raf = 0;
    if (start === null) start = last = now;
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (!em) measure();
    const box = field.getBoundingClientRect();
    // 冒頭がほぼ隠れるか、選んだバージョンの数字が画面に入ったら、印のほうへ移る
    if (wide.matches) {
      const target = vers[state.v + 1].getBoundingClientRect(), y0 = box.top + scrollY - document.querySelector(".mast").offsetHeight;
      const gone = (scrollY - y0) / H;
      docked = docked ? gone > 0.7 || (gone > 0.25 && target.top < innerHeight) : gone > 0.7 || (gone > 0.35 && target.bottom < innerHeight - 8);
    } else docked = false;
    const hidden = box.bottom <= 0;
    if (hidden) Object.assign(grow, { v: whole ? 1 : 0, d: 0, to: whole ? 1 : 0 });   // 見えていない間に切り替えたときは、動きを省く
    const full = grow.v > 0.995;                                   // 全体が日本語になっている
    const moving = (!full && grow.v > 0.02) || whole !== full;       // 全体を切り替えている途中
    // 冒頭を触っている間と切り替えの途中は、冒頭にいる
    const goal = docked && !hidden && (moving || (over && !full)) ? 0 : docked ? 1 : 0;
    if (!ready) Object.assign(pass, { v: goal, d: 0, to: goal });
    const p = clamp(pull(pass, goal, goal ? 0.32 : 0.26, dt));
    // 少しスクロールしているときは、上部の帯に隠れていない範囲を使う
    const top = Math.max(0, document.querySelector(".mast").offsetHeight - box.top);
    const home = [(wide.matches ? 0.7 : 0.6) * W, top > 0 ? Math.min(Math.max(0.5 * H, top + 3 * em), H - 2 * em) : 0.5 * H];
    if (!ready) {
      [x.v, y.v] = home;
      ready = true;
    }

    // 行き先
    let tx = home[0], ty = home[1], to = 0, time = 0.75;
    if (over) {
      // 追い始めはゆっくり寄り、追いついたら遅れずについていく
      follow = Math.min(1, follow + dt / 0.45);
      [tx, ty, to, time] = [mouse[0] - box.left, mouse[1] - box.top, 1, mix(0.32, 0.05, smooth(follow))];
      if (open.v > 0.3) caption(wordAt(tx, ty));
    } else {
      follow = 0;
      if (whole) [tx, ty, to] = [x.v, y.v, 1];
      else if (tour.length && (still.matches || wait > 1.4) && p < 0.05) {
        while (!still.matches && stop < tour.length && !held && tour[stop].y < top + 0.6 * em) stop += 1;
        const word = tour[still.matches ? 0 : stop];
        if (still.matches) {
          [tx, ty, to] = [readFrom(word), word.y, 1];
          caption(word);
        } else if (word) {
          const near = Math.hypot(x.v - readFrom(word), y.v - word.y) < 0.7 * em || held > 0;
          if (near) {
            held += dt;
            caption(word);
          }
          const from = readFrom(word), length = readTo(word) - from, sweep = length / (3.4 * em);
          tx = from + length * smooth((held - 0.9) / Math.max(sweep, 0.01));
          [ty, to] = [word.y, 1];
          if (held > 0.9 + sweep + 1.3) {
            held = 0;
            stop += 1;
          }
        } else {
          held += dt;
          if (held > BREAK) held = stop = 0;
        }
      } else wait += document.documentElement.classList.contains("wait") ? 0 : dt;
    }
    if (grow.v > 0.02) to = 1;   // 輪が大きいうちは紋を閉じない
    to *= clamp(1 - p * 3);
    pull(x, tx, time, dt);
    pull(y, ty, time, dt);
    pull(open, to, p > 0 ? 0.16 : over ? 0.3 : 0.6, dt);
    if (p < 0.02 || !moving) pull(grow, whole ? 1 : 0, whole ? 0.75 : 0.5, dt);   // 印から冒頭へ戻ってから広げる
    const done = grow.v > 0.995;
    field.classList.toggle("whole", done);

    // 全体を開くときは、いちばん遠い角まで届く大きさにする
    const far = Math.hypot(Math.max(x.v, W - x.v), Math.max(y.v, H - y.v)) * 1.04;
    const opened = Math.max(clamp(open.v), smooth(grow.v * 6)), size = mix(REST, OPEN, opened) * em;
    let r = mix(size, far, clamp(grow.v));
    let w = mix(REST * em * 0.217, Math.max(4, OPEN * em * 0.03), opened);
    let cx = box.left + x.v, cy = box.top + y.v, alpha = done ? 0 : 1;
    if (wide.matches) {
      const column = vers[0].getBoundingClientRect(), target = vers[state.v + 1].getBoundingClientRect().top - column.top;
      if (p < 1) Object.assign(rel, { v: target, d: 0, to: target });
      else pull(rel, target, 0.22, dt);
      pull(rot, turn, 0.3, dt);
      cx = mix(cx, column.left + 20, smooth(p * 1.9));
      cy = mix(cy, column.top + rel.v + column.height / 2, p);
      w = mix(w / r, 0.217, p);
      r *= Math.pow(16.4 / r, p);
      w *= r;
      if (done) alpha = clamp((p - 0.6) / 0.4);
    }

    ja.style.clipPath = done ? "none" : `circle(${(r + w / 2).toFixed(1)}px at ${(cx - box.left).toFixed(1)}px ${(cy - box.top).toFixed(1)}px)`;
    jaText.style.opacity = done ? 1 : (clamp((opened - 0.15) / 0.6) * clamp(1 - p * 8)).toFixed(3);
    const o = done ? (p > 0 ? 0 : 1) : opened;
    disc.setAttribute("r", r.toFixed(1));
    disc.setAttribute("opacity", clamp(1 - o * 4).toFixed(3));
    ring.setAttribute("r", (r + w / 2).toFixed(2));
    ring.setAttribute("stroke-width", w.toFixed(2));
    petal.setAttribute("transform", `rotate(${(o * 120 + rot.v).toFixed(1)}) scale(${((Math.min(r, size) / 474) * Math.max(0, 1 - o * 1.12)).toFixed(5)})`);
    petal.style.visibility = o > 0.88 ? "hidden" : "visible";
    lens.setAttribute("transform", `translate(${cx.toFixed(1)} ${cy.toFixed(1)})`);
    lens.setAttribute("opacity", alpha.toFixed(3));
    // 下の見出しに輪が重ならないよう、冒頭の下端で切る。印へ移り始めたら切るのをやめる
    const cut = (innerHeight - box.bottom) * (1 - smooth(p * 8));
    mon.style.clipPath = cut > 0.5 ? `inset(0 0 ${cut.toFixed(1)}px 0)` : "none";
    mon.style.visibility = "visible";

    // 冒頭が見えている間と、印が動いている間だけ描く
    const seen = box.bottom > 0 && p < 1 && (!still.matches || over || whole) && !(done && !over && open.v > 0.999);
    if (seen || [rot, rel, open, grow, pass].some((s) => s.v !== s.to)) wake();
  };
  function wake() {
    if (raf) return;
    raf = requestAnimationFrame((now) => {
      if (now - last > 200) last = now - 16;   // 止まっていた間の時間は進めない
      frame(now);
    });
  }

  const move = (event) => {
    mouse = [event.clientX, event.clientY];
    over = true;
    wait = held = stop = 0;
    clearTimeout(release);
    wake();
  };
  const leave = () => {
    over = false;
    wait = held = stop = 0;
    wake();
  };
  const toggle = () => {
    whole = !whole;
    all.setAttribute("aria-pressed", String(whole));
    all.textContent = whole ? "英語に戻す" : "すべて日本語にする";
    wake();
  };
  // マウスは乗せるとのぞき、クリックで全体を切り替える。指は触れた文をのぞき、離しても少しの間そこに残す
  let release = 0, finger = false;
  field.addEventListener("pointermove", move);
  field.addEventListener("pointerdown", (event) => {
    finger = event.pointerType === "touch";
    move(event);
  });
  const lift = () => {
    clearTimeout(release);
    if (finger) release = setTimeout(leave, 4000);
    else leave();
  };
  field.addEventListener("pointerleave", lift);
  field.addEventListener("pointercancel", lift);
  field.addEventListener("click", () => { if (!finger) toggle(); });
  all.addEventListener("click", toggle);
  addEventListener("scroll", () => {
    if (finger) leave();
    wake();
  }, { passive: true });
  const again = () => {
    em = 0;
    shown = null;
    if (!over) ready = false;
    wake();
  };
  addEventListener("resize", again);
  // 書体はあとから届き、字も書き足される。横幅が変わったときだけ測り直す
  let width = 0, due = 0;
  const line = field.querySelector(".line") ?? field;
  const refit = () => { due = 0; const now = line.scrollWidth; if (now !== width) { width = now; again(); } };
  document.fonts?.ready.then(refit);
  document.fonts?.addEventListener("loadingdone", () => { due ||= setTimeout(refit, 120); });
  wake();
})();
