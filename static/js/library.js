// Módulo Biblioteca: navega pelas pastas de livros.
import { h, icon, iconBtn, plural, fmtSize, timeAgo, setStatus, store } from "./core.js";
import { getLibrary, progressOf, folderHref, readerHref, requestCover, cancelCovers, hue } from "./books.js";

const libSettings = () => store.settings("library", { sort: "name" });

// ---------- componentes reutilizados (a Início também usa) ----------

export function coverEl(book) {
  const box = h("div", { class: "cover", style: { "--h": hue(book.name) } });
  const fallback = () =>
    box.replaceChildren(h("div", { class: "cover-fallback" }, h("span", { class: "cover-title" }, book.name), h("span", { class: "cover-type" }, book.type.toUpperCase())));
  const showImg = () => {
    const img = h("img", { src: `/api/covers/${book.id}?v=1`, alt: "", loading: "lazy", decoding: "async" });
    img.onerror = fallback;
    box.replaceChildren(img);
  };
  if (book.cover) showImg();
  else {
    fallback();
    coverObserver.observe(box);
    box._book = book;
    box._show = showImg;
  }
  return box;
}

// Só gera capas dos livros que aparecem na tela.
const coverObserver = new IntersectionObserver(
  (entries) => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      coverObserver.unobserve(e.target);
      const box = e.target;
      requestCover(box._book, () => box.isConnected && box._show());
    }
  },
  { rootMargin: "200px" }
);

export function bookCard(book, { showFolder = false, extra } = {}) {
  const p = progressOf(book.path);
  const folder = book.path.includes("/") ? book.path.slice(0, book.path.lastIndexOf("/")) : "";
  const rec = store.data.books[book.path];
  return h(
    "a",
    { class: "book-card", href: readerHref(book.path), title: book.name },
    coverEl(book),
    p >= 0.995 ? h("span", { class: "badge-done", title: "Lido" }, icon("check", 13)) : null,
    h(
      "div",
      { class: "book-meta" },
      h("div", { class: "book-title" }, book.name),
      h(
        "div",
        { class: "book-sub" },
        showFolder && folder ? h("span", { class: "book-folder" }, icon("folder", 12), folder) : null,
        !showFolder ? (rec?.lastOpened ? timeAgo(rec.lastOpened) : `${book.type.toUpperCase()} · ${fmtSize(book.size)}`) : null
      ),
      p > 0 ? h("div", { class: "progress", title: `${Math.round(p * 100)}% lido` }, h("div", { class: "progress-fill", style: { width: `${Math.min(100, p * 100)}%` } })) : null
    ),
    extra || null
  );
}

// Seletor de arquivos nativo, começando na pasta Downloads. Dois cliques num livro já escolhe.
const BOOK_ACCEPT = { "application/pdf": [".pdf"], "application/epub+zip": [".epub"] };
async function pickBooks() {
  if (window.showOpenFilePicker) {
    try {
      const handles = await window.showOpenFilePicker({
        startIn: "downloads",
        multiple: true,
        types: [{ description: "Livros (PDF ou EPUB)", accept: BOOK_ACCEPT }],
      });
      return Promise.all(handles.map((fh) => fh.getFile()));
    } catch (e) {
      if (e.name === "AbortError") return [];
    }
  }
  // navegadores sem a API acima: seletor comum (não dá pra escolher a pasta inicial)
  return new Promise((resolve) => {
    const input = h("input", { type: "file", multiple: true, accept: ".pdf,.epub,application/pdf,application/epub+zip" });
    input.onchange = () => resolve([...input.files]);
    input.oncancel = () => resolve([]);
    input.click();
  });
}

// ---------- página da biblioteca ----------

function breadcrumb(folder) {
  const parts = folder ? folder.split("/") : [];
  const items = [h("a", { href: folderHref(""), class: "crumb" }, icon("book", 14), "Biblioteca")];
  parts.forEach((name, i) => {
    items.push(h("span", { class: "crumb-sep" }, icon("chevronRight", 14)));
    const path = parts.slice(0, i + 1).join("/");
    items.push(i === parts.length - 1 ? h("span", { class: "crumb current" }, name) : h("a", { href: folderHref(path), class: "crumb" }, name));
  });
  return h("nav", { class: "breadcrumb", "aria-label": "Pastas" }, items);
}

const inFolder = (path, folder) => (folder ? path.startsWith(folder + "/") : true);
const parentOf = (path) => (path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "");

function sortBooks(books, sort) {
  const by = {
    name: (a, b) => a.name.localeCompare(b.name, "pt-BR", { numeric: true, sensitivity: "base" }),
    recent: (a, b) => (store.data.books[b.path]?.lastOpened || "").localeCompare(store.data.books[a.path]?.lastOpened || "") || by.name(a, b),
    added: (a, b) => b.mtime - a.mtime,
  };
  return books.slice().sort(by[sort] || by.name);
}

export async function renderLibrary(main, folder, { query = "" } = {}) {
  cancelCovers();
  main.replaceChildren(h("p", { class: "empty" }, "Carregando acervo…"));
  let lib;
  try {
    lib = await getLibrary(!query); // ao entrar numa pasta, relê o disco
  } catch {
    main.replaceChildren(h("p", { class: "empty" }, "Não consegui ler o acervo. O servidor está rodando?"));
    return;
  }
  if (folder && !lib.folders.includes(folder)) folder = "";
  const settings = libSettings();

  const search = h("input", {
    type: "search",
    class: "search",
    placeholder: "Buscar em todo o acervo…",
    value: query,
    "aria-label": "Buscar livros",
    autocomplete: "off",
  });
  const sortSeg = h(
    "div",
    { class: "seg", role: "group", "aria-label": "Ordenar" },
    [
      ["name", "Nome"],
      ["recent", "Lidos recentemente"],
      ["added", "Adicionados"],
    ].map(([v, label]) =>
      h(
        "button",
        {
          type: "button",
          class: "seg-btn" + (settings.sort === v ? " active" : ""),
          onclick() {
            settings.sort = v;
            store.save({ quiet: true });
            sortSeg.querySelectorAll(".seg-btn").forEach((b) => b.classList.toggle("active", b === this));
            renderContent();
          },
        },
        label
      )
    )
  );

  const content = h("div", { class: "library-content" });

  function renderContent() {
    const q = search.value.trim().toLowerCase();
    if (q) {
      const words = q.split(/\s+/);
      const hits = sortBooks(
        lib.books.filter((b) => words.every((w) => b.path.toLowerCase().includes(w))),
        settings.sort
      );
      content.replaceChildren(
        h("p", { class: "muted result-count" }, hits.length ? plural(hits.length, "livro encontrado", "livros encontrados") : "Nenhum livro com esse nome."),
        h("div", { class: "book-grid" }, hits.map((b) => bookCard(b, { showFolder: true })))
      );
      return;
    }

    const subfolders = lib.folders.filter((f) => parentOf(f) === folder);
    const books = sortBooks(
      lib.books.filter((b) => parentOf(b.path) === folder),
      settings.sort
    );
    const nodes = [];
    if (subfolders.length) {
      nodes.push(
        h(
          "div",
          { class: "folder-grid" },
          subfolders.map((f) => {
            const inside = lib.books.filter((b) => inFolder(b.path, f));
            const read = inside.filter((b) => progressOf(b.path) > 0).length;
            return h(
              "a",
              { class: "folder-card", href: folderHref(f) },
              h("span", { class: "folder-icon" }, icon("folder", 22)),
              h("span", { class: "folder-name" }, f.split("/").pop()),
              h("span", { class: "folder-count muted" }, plural(inside.length, "livro", "livros") + (read ? ` · ${read} iniciado${read > 1 ? "s" : ""}` : ""))
            );
          })
        )
      );
    }
    if (books.length) nodes.push(h("div", { class: "book-grid" }, books.map((b) => bookCard(b))));
    if (!subfolders.length && !books.length) {
      nodes.push(
        h(
          "div",
          { class: "empty" },
          h("p", null, folder ? "Esta pasta está vazia." : "Seu acervo está vazio."),
          h("p", { class: "muted" }, "Coloque arquivos PDF ou EPUB em ", h("code", null, lib.root + (folder ? "/" + folder : "")), " e clique em atualizar."),
          h("p", { class: "muted" }, "Crie pastas lá dentro para organizar: elas aparecem aqui do mesmo jeito.")
        )
      );
    }
    content.replaceChildren(...nodes);
  }

  search.addEventListener("input", () => {
    renderContent();
    // guarda a busca no histórico sem empilhar entradas
    const base = folderHref(folder);
    history.replaceState(null, "", search.value.trim() ? `${base}?q=${encodeURIComponent(search.value.trim())}` : base);
  });
  search.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && search.value) {
      search.value = "";
      search.dispatchEvent(new Event("input"));
    }
  });

  // copia os livros escolhidos para a pasta aberta e mostra a lista atualizada
  async function addBooks(files) {
    const ok = files.filter((f) => /\.(pdf|epub)$/i.test(f.name));
    if (!ok.length) return setStatus("Só dá pra adicionar PDF ou EPUB", true);
    let added = 0;
    for (const [i, f] of ok.entries()) {
      setStatus(ok.length > 1 ? `Adicionando ${i + 1} de ${ok.length}…` : `Adicionando ${f.name}…`);
      const qs = new URLSearchParams({ folder, name: f.name });
      const r = await fetch(`/api/books?${qs}`, { method: "PUT", body: f }).catch(() => null);
      if (r?.ok) added++;
    }
    await getLibrary(true);
    await renderLibrary(main, folder, { query: search.value });
    if (added === ok.length) setStatus(added > 1 ? `${added} livros adicionados` : "Livro adicionado");
    else setStatus(`Não consegui adicionar ${ok.length - added} de ${ok.length} livros`, true);
  }

  const total = lib.books.filter((b) => inFolder(b.path, folder)).length;
  main.replaceChildren(
    h(
      "div",
      { class: "page-head" },
      h("div", null, breadcrumb(folder), h("h1", null, folder ? folder.split("/").pop() : "Biblioteca"), h("p", { class: "muted subtitle" }, plural(total, "livro", "livros") + (folder ? " nesta pasta" : " no acervo"))),
      h(
        "div",
        { class: "row" },
        iconBtn("refresh", "Atualizar (reler a pasta)", async () => {
          await getLibrary(true);
          setStatus("Acervo atualizado");
          renderLibrary(main, folder, { query: search.value });
        }),
        h(
          "button",
          {
            type: "button",
            class: "btn",
            title: "Escolha PDFs ou EPUBs (abre na pasta Downloads) para copiar para esta pasta",
            async onclick() {
              const files = await pickBooks();
              if (files.length) addBooks(files);
            },
          },
          icon("plus"),
          "Adicionar livros"
        ),
        h(
          "button",
          {
            type: "button",
            class: "btn",
            title: lib.root,
            async onclick() {
              const r = await fetch("/api/open-library-folder", { method: "POST" }).catch(() => null);
              if (!r?.ok) setStatus("Não consegui abrir a pasta", true);
            },
          },
          icon("folderOpen"),
          "Abrir pasta"
        )
      )
    ),
    h("div", { class: "toolbar" }, search, sortSeg),
    content
  );
  renderContent();
  if (query) search.focus();

  // arrastar arquivos pra página também adiciona
  const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes("Files");
  main.ondragover = (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    main.classList.add("drop-books");
  };
  main.ondragleave = (e) => {
    if (!main.contains(e.relatedTarget)) main.classList.remove("drop-books");
  };
  main.ondrop = (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    main.classList.remove("drop-books");
    addBooks([...e.dataTransfer.files]);
  };

  // voltou pro app (ex.: depois de mover livros no gerenciador de arquivos): relê a pasta
  const signature = (l) => l.folders.join("|") + "#" + l.books.map((b) => b.path + ":" + b.size).join("|");
  async function onFocus() {
    if (!content.isConnected) return window.removeEventListener("focus", onFocus);
    const fresh = await getLibrary(true).catch(() => null);
    if (fresh && content.isConnected && signature(fresh) !== signature(lib)) renderLibrary(main, folder, { query: search.value });
  }
  window.addEventListener("focus", onFocus);
}

