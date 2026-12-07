// Central de Estudos: roteador e página inicial.
//
// Cada ferramenta é um módulo em static/js/. Para adicionar uma nova:
//   1. crie o módulo exportando uma função render(main, ...params);
//   2. registre a rota em ROUTES e, se quiser, um item em NAV e um cartão em TOOLS.
import { h, icon, iconBtn, plural, store, setStatus } from "./core.js";
import { getLibrary, recentBooks, progressOf, readerHref } from "./books.js";
import { renderLibrary, bookCard, coverEl } from "./library.js";

const main = document.getElementById("app");

// Ferramentas da central (aparecem na página inicial).
const TOOLS = [
  {
    id: "biblioteca",
    name: "Biblioteca",
    desc: "Seus livros em PDF e EPUB, organizados por pastas.",
    icon: "book",
    href: "#/biblioteca",
    stat: async () => {
      const lib = await getLibrary();
      return plural(lib.books.length, "livro", "livros");
    },
  },
];

const ROUTES = [
  { match: /^\/?$/, nav: "home", render: renderHome },
  {
    match: /^\/biblioteca(?:\/(.*))?$/,
    nav: "biblioteca",
    render: (m, rest, q) => renderLibrary(m, rest ? rest.split("/").map(decodeURIComponent).join("/") : "", { query: q }),
  },
  {
    match: /^\/ler\/(.+)$/,
    nav: null,
    reader: true,
    render: async (m, path) => (await import("./reader.js")).renderReader(m, decodeURIComponent(path)),
  },
];

let cleanup = null; // telas como o leitor devolvem uma função de limpeza

async function route() {
  const raw = location.hash.slice(1) || "/";
  const [path, qs] = raw.split("?");
  const q = new URLSearchParams(qs || "").get("q") || "";
  const r = ROUTES.find((r) => r.match.test(path)) || ROUTES[0];
  const params = path.match(r.match)?.slice(1) || [];

  if (cleanup) {
    try {
      await cleanup();
    } catch {}
    cleanup = null;
  }
  main.ondragover = main.ondragleave = main.ondrop = null;
  main.classList.remove("drop-books");
  document.body.classList.toggle("reading", !!r.reader);
  document.querySelectorAll("[data-nav]").forEach((a) => a.classList.toggle("active", a.dataset.nav === r.nav));
  window.scrollTo(0, 0);
  const result = await r.render(main, ...params, q);
  if (typeof result === "function") cleanup = result;
}

// ---------- início ----------

async function renderHome(m) {
  m.replaceChildren(h("p", { class: "empty" }, "Carregando…"));
  try {
    await getLibrary();
  } catch {}
  const recent = recentBooks(8);
  const hour = new Date().getHours();
  const hello = hour < 5 ? "Boa madrugada" : hour < 12 ? "Bom dia" : hour < 18 ? "Boa tarde" : "Boa noite";

  const nodes = [h("h1", null, hello), h("p", { class: "muted subtitle" }, "O que vamos estudar hoje?")];

  if (recent.length) {
    const [first, ...rest] = recent;
    const p = progressOf(first.path);
    nodes.push(
      h("h2", { class: "section-title" }, "Continuar lendo"),
      h(
        "a",
        { class: "hero-book", href: readerHref(first.path) },
        coverEl(first),
        h(
          "div",
          { class: "hero-info" },
          h("div", { class: "hero-kicker" }, icon("bookOpen", 14), "Último livro aberto"),
          h("div", { class: "hero-title" }, first.name),
          first.path.includes("/") ? h("div", { class: "muted hero-folder" }, icon("folder", 13), first.path.slice(0, first.path.lastIndexOf("/"))) : null,
          h("div", { class: "progress big" }, h("div", { class: "progress-fill", style: { width: `${p * 100}%` } })),
          h("div", { class: "muted" }, `${Math.round(p * 100)}% lido`),
          h("span", { class: "btn primary" }, "Continuar", icon("chevronRight"))
        )
      )
    );
    if (rest.length) {
      nodes.push(
        h(
          "div",
          { class: "book-grid small" },
          rest.map((b) =>
            bookCard(b, {
              extra: iconBtn(
                "x",
                "Tirar de “Continuar lendo”",
                (e) => {
                  e.preventDefault();
                  store.data.books[b.path].hideRecent = true;
                  store.save({ quiet: true });
                  renderHome(m);
                },
                "card-dismiss"
              ),
            })
          )
        )
      );
    }
  }

  nodes.push(h("h2", { class: "section-title" }, "Ferramentas"));
  const toolGrid = h("div", { class: "tool-grid" });
  for (const t of TOOLS) {
    const stat = h("span", { class: "tool-stat muted" });
    t.stat?.().then((s) => (stat.textContent = s)).catch(() => {});
    toolGrid.append(h("a", { class: "tool-card", href: t.href }, h("span", { class: "tool-icon" }, icon(t.icon, 22)), h("span", { class: "tool-name" }, t.name), h("span", { class: "tool-desc muted" }, t.desc), stat));
  }
  toolGrid.append(h("div", { class: "tool-card soon" }, h("span", { class: "tool-icon" }, icon("plus", 22)), h("span", { class: "tool-name" }, "Em breve"), h("span", { class: "tool-desc muted" }, "Novas ferramentas entram aqui.")));
  nodes.push(toolGrid);
  m.replaceChildren(...nodes);
}

// ---------- inicialização ----------

store
  .load()
  .then(() => {
    window.addEventListener("hashchange", route);
    route();
  })
  .catch(() => {
    main.replaceChildren(
      h("div", { class: "empty" }, h("h1", null, "Servidor desligado"), h("p", null, "Rode ", h("code", null, "python3 server.py"), " (ou o atalho do app) e recarregue a página."))
    );
    setStatus("Sem conexão", true);
  });

if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});

// animação de abertura
(function splash() {
  const el = document.getElementById("splash");
  if (!el) return;
  const close = () => el.classList.add("done");
  el.addEventListener("click", close);
  document.addEventListener("keydown", close, { once: true });
  el.addEventListener("animationend", (e) => {
    if (e.target === el && e.animationName === "splash-out") el.remove();
  });
})();

