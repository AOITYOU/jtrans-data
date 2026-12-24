/* シェーダーの一覧：名前で絞り込む。/shaders/#ID で開いたときは、そのシェーダーを開いておく */
(() => {
  const search = document.getElementById("search"), none = document.getElementById("none");
  const items = [...document.querySelectorAll(".shaders > li")];
  const key = (text) => text.normalize("NFKC").toLowerCase().replace(/[\s'’:\-_.]/g, "");
  const names = items.map((item) => key(`${item.querySelector("b").textContent} ${item.id} ${item.dataset.reading || ""}`));
  const draw = () => {
    const word = key(search.value);
    let shown = 0;
    items.forEach((item, i) => {
      item.hidden = !names[i].includes(word);
      if (!item.hidden) shown += 1;
    });
    none.hidden = shown > 0;
  };
  const open = () => {
    const item = document.getElementById(decodeURIComponent(location.hash.slice(1))), box = item?.querySelector("details");
    if (!box) return;
    if (item.hidden) {
      search.value = "";
      draw();
    }
    box.open = true;
    item.scrollIntoView({ block: "center" });
  };
  search.addEventListener("input", draw);
  addEventListener("hashchange", open);
  if (search.value) draw();
  open();
})();
