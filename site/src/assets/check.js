/* MODをまとめて調べるページ。選んだ jar の目次とMODの情報だけをブラウザの中で読み、
   /api/mods.json の対応一覧と突き合わせる。ファイルはどこにも送らない。 */
(() => {
  const $ = (id) => document.getElementById(id);
  const el = (tag, cls, text) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text != null) node.textContent = text;
    return node;
  };
  const root = $("check"), result = $("result"), state = $("state"), summary = $("summary"), groups = $("groups"), jtrans = $("jtrans");
  const versionTabs = [...$("versions").children], loaderTabs = [...$("loaders").children];
  const versions = versionTabs.map((tab) => tab.textContent), loaders = loaderTabs.map((tab) => tab.textContent);
  const latest = root.dataset.latest;
  let jars = [], v = 0, l = 0, turn = 0;

  /* ---------- 対応一覧 ---------- */
  const plain = (text) => String(text).toLowerCase().replace(/[^a-z0-9]/g, "");
  const list = fetch("/api/mods.json").then((res) => (res.ok ? res.json() : Promise.reject(new Error(res.status)))).then(({ mods }) => {
    const index = { id: new Map(), loose: new Map() };
    const put = (map, word, mod) => word && (map.has(word) ? map.get(word).add(mod) : map.set(word, new Set([mod])));
    mods.forEach((mod) => {
      [mod[1], ...mod[3].split(" ")].forEach((word) => {
        put(index.id, word.toLowerCase(), mod);
        put(index.loose, plain(word), mod);
      });
      put(index.loose, plain(mod[0]), mod);
    });
    return index;
  });
  list.catch(() => {});
  const covers = (mod, i, j) => (parseInt(mod[2][i], 16) >> j) & 1;
  const find = (index, jar) => {
    const found = [
      ...jar.ids.map((id) => index.id.get(id.toLowerCase())),
      ...jar.ids.map((id) => index.loose.get(plain(id))),
      index.loose.get(plain(jar.name)),
    ].find(Boolean);
    if (!found) return null;
    // 同じIDのMODがいくつかあるときは、名前と環境が合うものを選ぶ
    const score = (mod) => (plain(mod[0]) === plain(jar.name) ? 4 : 0) + (covers(mod, v, l) ? 2 : 0) + (jar.ids.includes(mod[1]) ? 1 : 0);
    return [...found].reduce((best, mod) => (score(mod) > score(best) ? mod : best));
  };

  /* ---------- jar を読む ---------- */
  const META = {
    "META-INF/mods.toml": "Forge", "META-INF/neoforge.mods.toml": "NeoForge",
    "fabric.mod.json": "Fabric", "quilt.mod.json": "Quilt", "mcmod.info": "Forge",
  };
  const bytes = async (file, from, to) => new DataView(await file.slice(from, to).arrayBuffer());
  const utf8 = new TextDecoder();
  const entries = async (file) => {
    const from = Math.max(0, file.size - 65557), tail = await bytes(file, from, file.size);
    let end = tail.byteLength - 22;
    while (end >= 0 && tail.getUint32(end, true) !== 0x06054b50) end -= 1;
    if (end < 0) throw new Error("zipではありません");
    const size = tail.getUint32(end + 12, true), start = tail.getUint32(end + 16, true);
    const view = await bytes(file, start, start + size), out = [];
    for (let at = 0; at + 46 <= view.byteLength && view.getUint32(at, true) === 0x02014b50;) {
      const length = view.getUint16(at + 28, true);
      out.push({
        name: utf8.decode(new Uint8Array(view.buffer, at + 46, length)), method: view.getUint16(at + 10, true),
        size: view.getUint32(at + 20, true), at: view.getUint32(at + 42, true),
      });
      at += 46 + length + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
    }
    return out;
  };
  const text = async (file, entry) => {
    const head = await bytes(file, entry.at, entry.at + 30), from = entry.at + 30 + head.getUint16(26, true) + head.getUint16(28, true);
    const body = file.slice(from, from + entry.size);
    return entry.method ? new Response(body.stream().pipeThrough(new DecompressionStream("deflate-raw"))).text() : body.text();
  };
  const describe = (name, source) => {
    if (name.endsWith(".toml")) {
      // [[mods]] の中の modId と displayName だけを見る（[[dependencies.…]] にも modId がある）
      const blocks = source.replace(/^\s*#.*$/gm, "").split(/^\s*(?=\[)/m).filter((block) => /^\[\[\s*mods\s*\]\]/.test(block));
      const pick = (block, field) => block.match(new RegExp(`^\\s*${field}\\s*=\\s*(["'])(.*?)\\1`, "m"))?.[2];
      return { ids: blocks.map((block) => pick(block, "modId")), name: blocks.map((block) => pick(block, "displayName"))[0], version: pick(blocks[0] || "", "version") };
    }
    if (name === "mcmod.info") {
      return { ids: [...source.matchAll(/"modid"\s*:\s*"([^"]+)"/g)].map((hit) => hit[1]), name: source.match(/"name"\s*:\s*"([^"]+)"/)?.[1] };
    }
    const json = JSON.parse(source.replace(/[\u0000-\u001f]/g, " ")), mod = json.quilt_loader || json;
    return { ids: [mod.id, ...(Array.isArray(mod.provides) ? mod.provides : []).map((item) => item.id || item)], name: mod.metadata?.name || mod.name, version: mod.version };
  };
  const read = async (file) => {
    const jar = { file: file.name, ids: [], name: "", loaders: new Set(), text: false, ja: false, version: "" };
    try {
      for (const entry of await entries(file)) {
        const lang = entry.name.match(/^assets\/[^/]+\/lang\/(\w+)\.(?:json|lang)$/i)?.[1].toLowerCase();
        if (lang === "en_us") jar.text = true;
        if (lang === "ja_jp") jar.ja = true;
        const loader = META[entry.name];
        if (!loader) continue;
        jar.loaders.add(loader);
        const info = await text(file, entry).then((source) => describe(entry.name, source)).catch(() => null);
        if (!info) continue;
        jar.ids.push(...info.ids.filter((id) => typeof id === "string" && !jar.ids.includes(id)));
        jar.name ||= typeof info.name === "string" ? info.name.trim() : "";
        jar.version ||= String(info.version || "");
      }
    } catch { jar.failed = true; }
    // 情報のない古いMODは、ファイル名のバージョンより前を名前とみなす
    jar.name ||= file.name.replace(/\.jar$/i, "").replace(/[-_ ]*(?:\[?(?:mc|v|r)?\d).*$/i, "") || file.name;
    return jar;
  };

  /* ---------- 環境の見当をつける ---------- */
  const guess = () => {
    const count = (test) => jars.filter(test).length;
    const most = (scores, fallback) => (Math.max(...scores) ? scores.indexOf(Math.max(...scores)) : fallback);
    const hit = (label) => new RegExp(`(?<![\\d.])${label.replaceAll(".", "\\.")}(?![\\d]|\\.\\d)`);
    const short = (label) => label.replace(/^(1\.\d+)\.1$/, "$1");   // 「1.20」とだけ書くMODは 1.20.1 とみなす
    v = most(versions.map((label) => count((jar) => hit(label).test(jar.file)) * 3 + (short(label) === label ? 0 : count((jar) => hit(short(label)).test(jar.file)))), v);
    l = most(loaders.map((label) => count((jar) => jar.loaders.has(label)) + count((jar) => jar.loaders.has(label) && jar.loaders.size === 1)), l);
  };

  /* ---------- 結果 ---------- */
  const row = (jar, mod, note) => {
    const item = el("li"), line = el(mod ? "a" : "div", "row");
    if (mod) line.href = `/mods/${encodeURIComponent(mod[1])}/`;
    line.append(el("b", "", mod ? mod[0] : jar.name), el("span", "", note));
    item.append(line);
    return item;
  };
  const section = (title, lead, items, folded) => {
    if (!items.length) return;
    const box = el("section", "found"), rows = el("ol", "rows");
    rows.append(...items);
    if (folded) {
      const more = el("details");
      more.append(el("summary", "", `${title}（${items.length}）`), el("p", "note", lead), rows);
      box.append(more);
    } else {
      box.append(el("h2", "", title), el("p", "note", lead), rows);
    }
    groups.append(box);
  };
  const draw = async () => {
    const index = await list;
    versionTabs.forEach((tab, i) => tab.setAttribute("aria-pressed", String(i === v)));
    loaderTabs.forEach((tab, i) => tab.setAttribute("aria-pressed", String(i === l)));
    const own = jars.find((jar) => jar.ids.includes("jtrans"));
    const done = [], built = [], left = [], silent = [], failed = [];
    [...jars].sort((a, b) => a.name.localeCompare(b.name, "ja", { numeric: true })).forEach((jar) => {
      if (jar === own) return;
      const mod = jar.failed ? null : find(index, jar);
      if (jar.failed) failed.push(row({ name: jar.file }, null, ""));
      else if (mod && covers(mod, v, l)) done.push(row(jar, mod, ""));
      else if (jar.ja) built.push(row(jar, mod, ""));
      else if (!jar.text) silent.push(row(jar, mod, ""));
      else {
        const where = mod ? versions.filter((_, i) => parseInt(mod[2][i], 16) && (i !== v)).join("、") : "";
        const other = mod ? loaders.filter((_, j) => covers(mod, v, j)).join("、") : "";
        left.push(row(jar, mod, other ? `${other}で対応` : where ? `${where}で対応` : ""));
      }
    });
    const total = done.length + built.length + left.length;
    summary.textContent = total ? `${total}個のうち${done.length}個が、jtransで日本語になります` : "日本語にする文章のあるMODは見つかりませんでした";
    const current = own && (own.file.match(/(\d+\.\d+\.\d+)/)?.[1] || own.version);
    jtrans.hidden = Boolean(own) && current === latest;
    jtrans.firstElementChild.textContent = own ? `入っているjtransは${current}です。最新は${latest}です。` : "このフォルダにjtransは入っていません。";
    groups.replaceChildren();
    section("日本語にならないMOD", "選んだ環境では、jtransがまだ対応していません。", left);
    if (left.length) {
      const ask = el("a", "button", "CurseForgeで対応を要望する");
      ask.href = `${root.dataset.home}/comments`;
      groups.lastElementChild.append(ask);
    }
    section("jtransで日本語になるMOD", "名前を押すと、翻訳例を見られます。", done);
    section("MOD自体に日本語が入っているもの", "jtransの対応一覧にはありませんが、もともと日本語が用意されています。", built);
    section("翻訳する文章がないもの", "ほかのMODの土台になるMODなどです。言語ファイルが入っていません。", silent, true);
    section("読み取れなかったファイル", "壊れているか、MODではないファイルです。", failed, true);
    result.hidden = false;
  };

  const run = async (files) => {
    const mine = turn += 1;
    let picked = files.filter((file) => /\.jar$/i.test(file.name));
    // 起動構成のフォルダごと選ばれたときは、mods フォルダの中だけを見る
    const inMods = picked.filter((file) => /(^|\/)mods\/[^/]+$/i.test(file.path || file.webkitRelativePath || ""));
    if (inMods.length) picked = inMods;
    result.hidden = true;
    if (!picked.length) {
      state.textContent = "jarファイルが見つかりませんでした。modsフォルダを選んでください。";
      return;
    }
    const read1 = [];
    for (let i = 0; i < picked.length; i += 8) {
      state.textContent = `調べています（${i}／${picked.length}）`;
      read1.push(...await Promise.all(picked.slice(i, i + 8).map(read)));
      if (mine !== turn) return;
    }
    jars = read1;
    guess();
    try {
      await draw();
      state.textContent = "";
      result.focus({ preventScroll: true });
      result.scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    } catch {
      state.textContent = "対応一覧を読み込めませんでした。ページを再読み込みしてください。";
    }
  };

  for (const id of ["folder", "files"]) {
    const input = $(id);
    $(`${id}Button`).addEventListener("click", () => input.click());
    input.addEventListener("change", () => {
      if (input.files.length) run([...input.files]);
      input.value = "";
    });
  }
  // フォルダを選べないブラウザ（スマホなど）では、ファイル選択だけにする
  if (!("webkitdirectory" in $("folder"))) $("folderButton").hidden = true;
  versionTabs.forEach((tab, i) => tab.addEventListener("click", () => { v = i; draw(); }));
  loaderTabs.forEach((tab, i) => tab.addEventListener("click", () => { l = i; draw(); }));

  /* フォルダやファイルを落としたとき */
  const walk = async (entry, path = "") => {
    if (entry.isFile) {
      const file = await new Promise((ok, ng) => entry.file(ok, ng));
      file.path = `${path}${entry.name}`;
      return [file];
    }
    const reader = entry.createReader(), out = [];
    for (;;) {
      const part = await new Promise((ok, ng) => reader.readEntries(ok, ng));
      if (!part.length) break;
      for (const child of part) {
        if (child.isFile ? /\.jar$/i.test(child.name) : path.split("/").length < 4) out.push(...await walk(child, `${path}${entry.name}/`));
      }
    }
    return out;
  };
  let depth = 0;
  const drag = (event) => [...(event.dataTransfer?.types || [])].includes("Files");
  addEventListener("dragenter", (event) => { if (drag(event)) { depth += 1; root.classList.add("over"); } });
  addEventListener("dragleave", (event) => { if (drag(event) && (depth -= 1) <= 0) { depth = 0; root.classList.remove("over"); } });
  addEventListener("dragover", (event) => { if (drag(event)) event.preventDefault(); });
  addEventListener("drop", async (event) => {
    if (!drag(event)) return;
    event.preventDefault();
    depth = 0;
    root.classList.remove("over");
    const items = [...event.dataTransfer.items].map((item) => item.webkitGetAsEntry?.()).filter(Boolean);
    const files = [...event.dataTransfer.files];
    state.textContent = "調べています";
    run(items.length ? (await Promise.all(items.map((entry) => walk(entry).catch(() => [])))).flat() : files);
  });
})();
