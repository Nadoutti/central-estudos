// Leitor de livros (PDF via pdf.js, EPUB via epub.js) com progresso salvo.
import { h, icon, iconBtn, debounce, store, loadCSS } from "./core.js";
import { getLibrary, findBook, record, bookUrl, folderHref, loadPdfjs, loadEpubjs, PDF_OPTS } from "./books.js";

const readerSettings = () =>
  store.settings("reader", {
    pdfInvert: false,
    pdfSpread: false,
    epubTheme: "dark",
    epubFontSize: 100,
    epubFont: "book",
    epubLineHeight: 1.6,
    epubSpread: false,
    epubFlow: "paginated",
  });

export async function renderReader(main, path) {
  let lib;
  try {
    lib = await getLibrary();
  } catch {
    lib = null;
  }
  const book = lib && findBook(path);
  if (!book) {
    main.replaceChildren(
      h("div", { class: "empty" }, h("h1", null, "Livro não encontrado"), h("p", null, "Ele pode ter sido movido ou apagado da pasta de livros."), h("a", { class: "btn", href: "#/biblioteca" }, "Ir para a biblioteca"))
    );
    return;
  }

  const rec = record(book);
  rec.lastOpened = new Date().toISOString();
  rec.hideRecent = false;
  store.save({ quiet: true });

  const settings = readerSettings();
  const parent = book.path.includes("/") ? book.path.slice(0, book.path.lastIndexOf("/")) : "";
  const backHref = folderHref(parent);

  // ---------- estrutura da tela ----------
  const stage = h("div", { class: "reader-stage" });
  const side = h("aside", { class: "reader-side", hidden: true });
  const controls = h("div", { class: "reader-controls" });
  const popover = h("div", { class: "reader-popover", hidden: true });
  const fill = h("div", { class: "progress-fill" });
  const footLabel = h("span", { class: "reader-foot-label" });
  const footExtra = h("span", { class: "reader-foot-extra" });
  const loading = h("div", { class: "reader-loading" }, h("div", { class: "spinner" }), h("span", null, "Abrindo livro…"));

  const btnToc = iconBtn("list", "Sumário (T)", () => togglePanel("toc"));
  const btnSearch = iconBtn("search", "Buscar no livro (Ctrl+F)", () => togglePanel("search"));
  const btnView = iconBtn("type", "Aparência", () => togglePopover());
  const btnFull = iconBtn("maximize", "Tela cheia (F)", toggleFullscreen);

  const shell = h(
    "div",
    { class: "reader" },
    h(
      "header",
      { class: "reader-bar" },
      h("a", { class: "icon-btn", href: backHref, title: "Voltar à biblioteca (Esc)", "aria-label": "Voltar à biblioteca" }, icon("arrowLeft")),
      btnToc,
      h("div", { class: "reader-title", title: book.name }, book.name),
      controls,
      btnSearch,
      btnView,
      btnFull,
      popover
    ),
    h("div", { class: "reader-body" }, side, stage, loading),
    h("footer", { class: "reader-foot" }, h("div", { class: "progress thin" }, fill), h("div", { class: "reader-foot-row" }, footLabel, footExtra))
  );
  main.replaceChildren(shell);

  // ---------- painel lateral (sumário / busca) ----------
  let panel = null;
  function togglePanel(kind, force) {
    const open = force ?? panel !== kind;
    panel = open ? kind : null;
    side.hidden = !open;
    btnToc.classList.toggle("active", panel === "toc");
    btnSearch.classList.toggle("active", panel === "search");
    if (!open) return engine?.focus();
    if (kind === "toc") renderToc();
    else renderSearch();
  }

  async function renderToc() {
    side.replaceChildren(h("div", { class: "side-head" }, h("strong", null, "Sumário"), iconBtn("x", "Fechar", () => togglePanel("toc", false))));
    const items = engine ? await engine.toc() : [];
    if (!items.length) {
      side.append(h("p", { class: "muted side-empty" }, "Este livro não tem sumário."));
      return;
    }
    const build = (list, depth) =>
      h(
        "ul",
        { class: "toc" + (depth ? " nested" : "") },
        list.map((it) =>
          h(
            "li",
            null,
            h(
              "button",
              {
                type: "button",
                class: "toc-item",
                onclick() {
                  engine.goTo(it.target);
                  if (window.innerWidth < 900) togglePanel("toc", false);
                },
              },
              it.label
            ),
            it.children?.length ? build(it.children, depth + 1) : null
          )
        )
      );
    side.append(h("div", { class: "side-scroll" }, build(items, 0)));
  }

  let lastQuery = "";
  function renderSearch() {
    const input = h("input", { type: "search", placeholder: "Buscar no livro…", value: lastQuery, "aria-label": "Buscar no livro", autocomplete: "off" });
    const status = h("div", { class: "muted search-status" });
    const results = h("div", { class: "side-scroll" });
    const nav =
      engine.searchStyle === "inline"
        ? h(
            "div",
            { class: "row nowrap" },
            iconBtn("chevronLeft", "Anterior (Shift+Enter)", () => run(true, true)),
            iconBtn("chevronRight", "Próximo (Enter)", () => run(true, false))
          )
        : null;
    async function run(again = false, previous = false) {
      const q = input.value.trim();
      if (!q) return;
      const isAgain = again || q === lastQuery;
      lastQuery = q;
      status.textContent = "Buscando…";
      const res = await engine.search(q, { again: isAgain, previous });
      if (res === undefined) return; // o motor atualiza o status sozinho
      status.textContent = res.length ? `${res.length}${res.capped ? "+" : ""} resultado${res.length > 1 ? "s" : ""}` : "Nada encontrado.";
      results.replaceChildren(
        ...res.map((r) =>
          h(
            "button",
            { type: "button", class: "search-hit", onclick: () => engine.goTo(r.target, { highlight: true }) },
            r.chapter ? h("span", { class: "hit-chapter" }, r.chapter) : null,
            h("span", { class: "hit-excerpt" }, markMatches(r.excerpt, q))
          )
        )
      );
    }
    engine.onSearchStatus = (t) => (status.textContent = t);
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        run(false, e.shiftKey);
      } else if (e.key === "Escape") {
        e.stopPropagation();
        togglePanel("search", false);
      }
    });
    side.replaceChildren(
      h("div", { class: "side-head" }, h("strong", null, "Buscar"), iconBtn("x", "Fechar", () => togglePanel("search", false))),
      h("div", { class: "side-search" }, h("div", { class: "row nowrap" }, input, nav), status),
      results
    );
    input.focus();
    input.select();
  }

  // ---------- aparência ----------
  function togglePopover(force) {
    popover.hidden = !(force ?? popover.hidden);
    btnView.classList.toggle("active", !popover.hidden);
    if (!popover.hidden) popover.replaceChildren(...engine.viewOptions());
  }
  const closePopover = (e) => {
    if (!popover.hidden && !popover.contains(e.target) && !btnView.contains(e.target)) togglePopover(false);
  };
  document.addEventListener("pointerdown", closePopover);

  function toggleFullscreen() {
    if (document.fullscreenElement) document.exitFullscreen();
    else shell.requestFullscreen?.().catch(() => {});
  }

  // ---------- progresso ----------
  const persist = debounce(() => store.save({ quiet: true }), 1200);
  const ui = {
    report({ progress, position, label, extra }) {
      if (position) rec.position = position;
      if (progress != null && Number.isFinite(progress)) {
        rec.progress = Math.max(0, Math.min(1, progress));
        fill.style.width = `${rec.progress * 100}%`;
      }
      if (label != null) footLabel.textContent = label;
      if (extra !== undefined) footExtra.replaceChildren(extra || "");
      persist();
    },
    saveSettings: () => store.save({ quiet: true }),
    closePopover: () => !popover.hidden && togglePopover(false),
    refreshPopover: () => !popover.hidden && popover.replaceChildren(...engine.viewOptions()),
  };

  // ---------- teclado ----------
  function onKey(e) {
    const typing = e.target.closest?.("input, textarea, select");
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f") {
      e.preventDefault();
      return togglePanel("search", true);
    }
    if (typing || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === "Escape") {
      if (!popover.hidden) return togglePopover(false);
      if (panel) return togglePanel(panel, false);
      if (document.fullscreenElement) return;
      location.hash = backHref;
    } else if (e.key === "t" || e.key === "T") togglePanel("toc");
    else if (e.key === "f" || e.key === "F") toggleFullscreen();
    else engine?.key(e);
  }
  document.addEventListener("keydown", onKey);
  const onExit = () => store.saveOnExit();
  window.addEventListener("pagehide", onExit);

  // ---------- motor ----------
  let engine = null;
  function removeListeners() {
    document.removeEventListener("keydown", onKey);
    document.removeEventListener("pointerdown", closePopover);
    window.removeEventListener("pagehide", onExit);
  }
  try {
    engine = await (book.type === "pdf" ? pdfEngine : epubEngine)({ stage, controls, book, rec, settings, ui, onKey });
  } catch (err) {
    console.error(err);
    loading.replaceChildren(h("p", null, "Não consegui abrir este livro."), h("p", { class: "muted" }, String(err?.message || err)), h("a", { class: "btn", href: backHref }, "Voltar"));
    return removeListeners;
  }
  if (!shell.isConnected) {
    // a pessoa saiu enquanto o livro carregava
    removeListeners();
    engine.destroy();
    return;
  }
  loading.remove();
  engine.focus();

  return async () => {
    removeListeners();
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    persist.cancel();
    await store.save({ quiet: true });
    engine.destroy();
  };
}

// destaca as ocorrências da busca no trecho
function markMatches(text, q) {
  const parts = [];
  const lower = text.toLowerCase();
  const needle = q.toLowerCase();
  let i = 0;
  for (let j; needle && (j = lower.indexOf(needle, i)) !== -1; i = j + needle.length) {
    parts.push(text.slice(i, j), h("mark", null, text.slice(j, j + needle.length)));
  }
  parts.push(text.slice(i));
  return parts;
}

// helpers da UI de aparência
function optionRow(label, ...controls) {
  return h("div", { class: "opt-row" }, h("span", { class: "opt-label" }, label), h("div", { class: "opt-controls" }, controls));
}
function seg(options, current, onPick) {
  const el = h(
    "div",
    { class: "seg" },
    options.map(([v, label]) =>
      h(
        "button",
        {
          type: "button",
          class: "seg-btn" + (v === current ? " active" : ""),
          onclick() {
            el.querySelectorAll(".seg-btn").forEach((b) => b.classList.toggle("active", b === this));
            onPick(v);
          },
        },
        label
      )
    )
  );
  return el;
}
function toggle(label, value, onChange) {
  return h("label", { class: "toggle" }, h("input", { type: "checkbox", checked: value, onchange: (e) => onChange(e.target.checked) }), h("span", null, label));
}

// =====================================================================
// PDF
// =====================================================================

const ZOOM_PRESETS = [
  ["auto", "Automático"],
  ["page-width", "Ajustar à largura"],
  ["page-fit", "Página inteira"],
  ["0.75", "75%"],
  ["1", "100%"],
  ["1.25", "125%"],
  ["1.5", "150%"],
  ["2", "200%"],
  ["3", "300%"],
];

async function pdfEngine({ stage, controls, book, rec, settings, ui }) {
  const pdfjs = await loadPdfjs();
  await loadCSS("/vendor/pdfjs/pdf_viewer.css");
  const V = await import("/vendor/pdfjs/pdf_viewer.mjs");

  const viewerEl = h("div", { class: "pdfViewer" });
  const container = h("div", { class: "pdf-container" + (settings.pdfInvert ? " invert" : ""), tabindex: "0" }, viewerEl);
  stage.append(container);

  const eventBus = new V.EventBus();
  const linkService = new V.PDFLinkService({ eventBus, externalLinkTarget: V.LinkTarget.BLANK });
  const findController = new V.PDFFindController({ eventBus, linkService });
  const viewer = new V.PDFViewer({ container, viewer: viewerEl, eventBus, linkService, findController });
  linkService.setViewer(viewer);

  const task = pdfjs.getDocument({ url: bookUrl(book.path), ...PDF_OPTS });
  const doc = await task.promise;
  viewer.setDocument(doc);
  linkService.setDocument(doc, null);
  const total = doc.numPages;

  // zoom
  const zoomSel = h(
    "select",
    { class: "select zoom-select", "aria-label": "Zoom", onchange: (e) => setScale(e.target.value) },
    ZOOM_PRESETS.map(([v, l]) => h("option", { value: v }, l)),
    h("option", { value: "custom", hidden: true }, "")
  );
  controls.append(
    iconBtn("minus", "Diminuir zoom (−)", () => viewer.decreaseScale()),
    zoomSel,
    iconBtn("plus", "Aumentar zoom (+)", () => viewer.increaseScale())
  );
  function setScale(v) {
    viewer.currentScaleValue = v;
    rec.scale = v;
  }
  eventBus.on("scalechanging", ({ scale, presetValue }) => {
    const preset = presetValue && ZOOM_PRESETS.find(([v]) => v === String(presetValue));
    if (preset) zoomSel.value = preset[0];
    else {
      const custom = zoomSel.querySelector('[value="custom"]');
      custom.textContent = `${Math.round(scale * 100)}%`;
      zoomSel.value = "custom";
    }
    if (!presetValue || !["page-width", "page-fit", "auto"].includes(presetValue)) rec.scale = String(scale);
  });

  // painel lateral / janela mudou de tamanho: recalcula zooms do tipo "ajustar"
  const resizeObs = new ResizeObserver(() => {
    const v = viewer.currentScaleValue;
    if (["auto", "page-width", "page-fit"].includes(v)) viewer.currentScaleValue = v;
  });
  resizeObs.observe(container);

  // Ctrl + roda do mouse dá zoom no PDF (e não na janela inteira)
  container.addEventListener(
    "wheel",
    (e) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      viewer.updateScale({ steps: e.deltaY < 0 ? 1 : -1, origin: [e.clientX, e.clientY] });
    },
    { passive: false }
  );

  // número da página no rodapé
  const pageInput = h("input", {
    type: "text",
    inputmode: "numeric",
    class: "page-input",
    "aria-label": "Página",
    onkeydown(e) {
      if (e.key === "Enter") {
        const n = parseInt(pageInput.value, 10);
        if (n >= 1 && n <= total) viewer.currentPageNumber = n;
        else pageInput.value = viewer.currentPageNumber;
        container.focus();
      }
    },
    onblur: () => (pageInput.value = viewer.currentPageNumber),
  });
  const pageBox = h("span", { class: "page-box" }, "Página ", pageInput, ` de ${total}`);

  let restored = false;
  eventBus.on("pagesinit", () => {
    viewer.currentScaleValue = rec.scale || "auto";
    if (settings.pdfSpread) viewer.spreadMode = V.SpreadMode.ODD;
    const pos = rec.position;
    if (pos?.page > 1 || pos?.top != null) {
      viewer.scrollPageIntoView({
        pageNumber: Math.min(pos.page || 1, total),
        destArray: [null, { name: "XYZ" }, pos.left ?? null, pos.top ?? null, null],
        allowNegativeOffset: true,
      });
    }
    restored = true;
    report(viewer.currentPageNumber);
  });

  function report(page, location) {
    pageInput.value = page;
    ui.report({
      progress: total <= 1 ? 1 : (page - 1) / (total - 1),
      position: location ? { page: location.pageNumber, top: location.top, left: location.left } : rec.position,
      label: `${Math.round(((page - 1) / Math.max(1, total - 1)) * 100)}% lido`,
      extra: pageBox,
    });
  }
  eventBus.on("pagechanging", ({ pageNumber }) => restored && report(pageNumber));
  eventBus.on("updateviewarea", ({ location }) => restored && report(location.pageNumber, location));

  // busca: o pdf.js destaca no texto; aqui só mostramos "3 de 27"
  let searchStatus = () => {};
  eventBus.on("updatefindmatchescount", ({ matchesCount: m }) => m.total && searchStatus(`${m.current} de ${m.total}`));
  eventBus.on("updatefindcontrolstate", ({ state, matchesCount: m }) => {
    if (state === V.FindState.NOT_FOUND) searchStatus("Nada encontrado.");
    else if (state === V.FindState.WRAPPED) searchStatus(`${m.current} de ${m.total} (voltou ao início)`);
    else if (m?.total) searchStatus(`${m.current} de ${m.total}`);
  });

  let outline = null;
  const engine = {
    searchStyle: "inline",
    set onSearchStatus(fn) {
      searchStatus = fn;
    },
    focus: () => container.focus({ preventScroll: true }),
    async toc() {
      outline ??= await doc.getOutline().catch(() => null);
      const map = (items) => (items || []).filter((i) => i.dest).map((i) => ({ label: i.title, target: i.dest, children: map(i.items) }));
      return map(outline);
    },
    goTo(target) {
      linkService.goToDestination(target);
      container.focus({ preventScroll: true });
    },
    search(query, { again, previous }) {
      eventBus.dispatch("find", {
        source: null,
        type: again ? "again" : "",
        query,
        caseSensitive: false,
        entireWord: false,
        highlightAll: true,
        findPrevious: previous,
        matchDiacritics: false,
      });
      return undefined;
    },
    key(e) {
      if (e.key === "ArrowLeft") viewer.previousPage();
      else if (e.key === "ArrowRight") viewer.nextPage();
      else if (e.key === "+" || e.key === "=") viewer.increaseScale();
      else if (e.key === "-") viewer.decreaseScale();
      else if (e.key === "0") setScale("auto");
      else return;
      e.preventDefault();
    },
    viewOptions() {
      return [
        optionRow(
          "Modo noturno",
          toggle("Inverter cores das páginas", settings.pdfInvert, (v) => {
            settings.pdfInvert = v;
            container.classList.toggle("invert", v);
            ui.saveSettings();
          })
        ),
        optionRow(
          "Layout",
          toggle("Duas páginas lado a lado", settings.pdfSpread, (v) => {
            settings.pdfSpread = v;
            viewer.spreadMode = v ? V.SpreadMode.ODD : V.SpreadMode.NONE;
            ui.saveSettings();
          })
        ),
        optionRow("Zoom", seg([["auto", "Auto"], ["page-width", "Largura"], ["page-fit", "Página"]], rec.scale || "auto", setScale)),
      ];
    },
    destroy() {
      resizeObs.disconnect();
      viewer.setDocument(null);
      linkService.setDocument(null);
      task.destroy();
      container.remove();
    },
  };
  return engine;
}

// =====================================================================
// EPUB
// =====================================================================

const EPUB_THEMES = {
  dark: { label: "Escuro", bg: "#16161d", fg: "#dedbd4", link: "#f2c14e" },
  sepia: { label: "Sépia", bg: "#f3e9d2", fg: "#3d3225", link: "#8a5a12" },
  light: { label: "Claro", bg: "#fbfaf7", fg: "#1f1f24", link: "#1d5fbf" },
};
const EPUB_FONTS = {
  book: { label: "Do livro", css: null },
  serif: { label: "Serifa", css: "'Iowan Old Style', 'Palatino Linotype', Palatino, Georgia, serif" },
  sans: { label: "Sem serifa", css: "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif" },
};

async function epubEngine({ stage, book: meta, rec, settings, ui, onKey }) {
  const ePub = await loadEpubjs();
  const res = await fetch(bookUrl(meta.path));
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const book = ePub(await res.arrayBuffer());
  await book.ready;

  const view = h("div", { class: "epub-view" });
  const prevBtn = h("button", { type: "button", class: "page-turn prev", "aria-label": "Página anterior", onclick: () => rendition.prev() }, icon("chevronLeft", 22));
  const nextBtn = h("button", { type: "button", class: "page-turn next", "aria-label": "Próxima página", onclick: () => rendition.next() }, icon("chevronRight", 22));
  const wrap = h("div", { class: "epub-wrap" }, prevBtn, view, nextBtn);
  stage.append(wrap);

  let rendition;
  function createRendition() {
    const scrolled = settings.epubFlow === "scrolled";
    wrap.classList.toggle("scrolled", scrolled);
    wrap.classList.toggle("spread", !!settings.epubSpread && !scrolled);
    rendition = book.renderTo(view, {
      width: "100%",
      height: "100%",
      flow: scrolled ? "scrolled-doc" : "paginated",
      spread: settings.epubSpread && !scrolled ? "auto" : "none",
      minSpreadWidth: 700,
      allowScriptedContent: false,
    });
    for (const [name, t] of Object.entries(EPUB_THEMES)) {
      rendition.themes.register(name, {
        "html, body": { background: `${t.bg} !important`, color: `${t.fg} !important` },
        "body *": { color: "inherit !important", "background-color": "transparent !important", "border-color": `${t.fg}33 !important` },
        "a, a *": { color: `${t.link} !important` },
        "::selection": { background: "rgba(242, 193, 78, 0.35)" },
      });
    }
    applyLook();
    rendition.on("relocated", onRelocated);
    // teclas e roda do mouse dentro do iframe do livro
    rendition.on("keydown", onKey);
    rendition.hooks.content.register((contents) => {
      contents.document.addEventListener("wheel", onWheel, { passive: true });
      // cliques dentro do iframe não chegam no documento principal
      contents.document.addEventListener("pointerdown", ui.closePopover);
    });
  }

  function applyLook() {
    const t = EPUB_THEMES[settings.epubTheme] || EPUB_THEMES.dark;
    rendition.themes.select(settings.epubTheme in EPUB_THEMES ? settings.epubTheme : "dark");
    rendition.themes.fontSize(`${settings.epubFontSize}%`);
    rendition.themes.override("line-height", String(settings.epubLineHeight), true);
    const f = EPUB_FONTS[settings.epubFont]?.css;
    if (f) rendition.themes.font(f);
    else rendition.themes.removeOverride("font-family");
    stage.style.setProperty("--epub-bg", t.bg);
    stage.style.setProperty("--epub-fg", t.fg);
  }

  // roda do mouse vira página (no modo paginado), com um freio pra não pular várias
  let wheelLock = 0;
  function onWheel(e) {
    if (settings.epubFlow === "scrolled" || Math.abs(e.deltaY) < 4) return;
    const now = Date.now();
    if (now < wheelLock) return;
    wheelLock = now + 450;
    e.deltaY > 0 ? rendition.next() : rendition.prev();
  }
  wrap.addEventListener("wheel", (e) => e.target === wrap || e.target.closest(".page-turn") ? onWheel(e) : null, { passive: true });

  // percentuais precisam do mapa de "locations" (demora em livros grandes: fica em cache)
  const locKey = `epub-locations:${meta.id}:${meta.size}`;
  let locationsReady = false;
  const cached = localStorage.getItem(locKey);
  const locationsPromise = (async () => {
    if (cached) book.locations.load(cached);
    else {
      await book.locations.generate(1200);
      try {
        localStorage.setItem(locKey, book.locations.save());
      } catch {}
    }
    locationsReady = true;
    if (current) onRelocated(current);
  })().catch(() => {});

  let toc = [];
  const tocPromise = book.loaded.navigation.then((nav) => (toc = nav.toc || [])).catch(() => []);
  const chapterOf = (href) => {
    const base = (href || "").split("#")[0];
    let found = null;
    const walk = (items) => {
      for (const it of items) {
        if (it.href.split("#")[0].endsWith(base) || base.endsWith(it.href.split("#")[0])) found ??= it.label.trim();
        if (it.subitems?.length) walk(it.subitems);
      }
    };
    walk(toc);
    return found;
  };

  let current = null;
  function onRelocated(loc) {
    current = loc;
    const cfi = loc.start.cfi;
    let progress = null;
    let label = "Calculando progresso…";
    if (locationsReady) {
      progress = loc.atEnd ? 1 : book.locations.percentageFromCfi(cfi);
      label = `${Math.round(progress * 100)}% lido`;
    }
    const chapter = chapterOf(loc.start.href);
    ui.report({ progress, position: { cfi }, label, extra: chapter ? h("span", { class: "chapter-name" }, chapter) : null });
    prevBtn.disabled = !!loc.atStart;
    nextBtn.disabled = !!loc.atEnd;
  }

  createRendition();
  await rendition.display(rec.position?.cfi || undefined).catch(() => rendition.display());

  // epub.js só escuta a janela; o painel lateral também muda a largura
  let lastSize = "";
  const resizeObs = new ResizeObserver(() => {
    const size = `${view.clientWidth}x${view.clientHeight}`;
    if (size === lastSize || !view.clientWidth) return;
    const first = !lastSize;
    lastSize = size;
    if (!first) rendition.resize();
  });
  resizeObs.observe(view);

  async function rerender() {
    const cfi = current?.start.cfi;
    rendition.destroy();
    view.replaceChildren();
    createRendition();
    await rendition.display(cfi || undefined);
  }

  let highlighted = null;
  return {
    searchStyle: "list",
    set onSearchStatus(_) {},
    focus: () => view.querySelector("iframe")?.contentWindow?.focus(),
    async toc() {
      await tocPromise;
      const map = (items) => (items || []).map((i) => ({ label: i.label.trim(), target: i.href, children: map(i.subitems) }));
      return map(toc);
    },
    async goTo(target, { highlight } = {}) {
      await rendition.display(target);
      if (highlight) {
        if (highlighted) rendition.annotations.remove(highlighted, "highlight");
        highlighted = target;
        rendition.annotations.highlight(target, {}, null, "search-hl", { fill: "#f2c14e", "fill-opacity": "0.35" });
      }
    },
    async search(query) {
      await tocPromise;
      const q = query.toLowerCase();
      const hits = [];
      for (const item of book.spine.spineItems) {
        await item.load(book.load.bind(book));
        try {
          for (const r of item.find(q)) {
            hits.push({ target: r.cfi, excerpt: r.excerpt.trim(), chapter: chapterOf(item.href) });
            if (hits.length >= 300) break;
          }
        } finally {
          item.unload();
        }
        if (hits.length >= 300) break;
      }
      hits.capped = hits.length >= 300;
      return hits;
    },
    key(e) {
      if (e.key === "ArrowLeft" || e.key === "PageUp") rendition.prev();
      else if (e.key === "ArrowRight" || e.key === "PageDown" || (e.key === " " && settings.epubFlow !== "scrolled")) rendition.next();
      else return;
      e.preventDefault();
    },
    viewOptions() {
      const set = (k, v, { reflow = false } = {}) => {
        settings[k] = v;
        ui.saveSettings();
        if (reflow) rerender().then(ui.refreshPopover);
        else applyLook();
      };
      const sizeLabel = h("span", { class: "size-label" }, `${settings.epubFontSize}%`);
      const size = (d) => {
        settings.epubFontSize = Math.max(70, Math.min(220, settings.epubFontSize + d));
        sizeLabel.textContent = `${settings.epubFontSize}%`;
        set("epubFontSize", settings.epubFontSize);
      };
      return [
        optionRow("Tema", seg(Object.entries(EPUB_THEMES).map(([k, t]) => [k, t.label]), settings.epubTheme, (v) => set("epubTheme", v))),
        optionRow("Fonte", seg(Object.entries(EPUB_FONTS).map(([k, f]) => [k, f.label]), settings.epubFont, (v) => set("epubFont", v))),
        optionRow("Tamanho", iconBtn("minus", "Diminuir letra", () => size(-10)), sizeLabel, iconBtn("plus", "Aumentar letra", () => size(10))),
        optionRow("Entrelinha", seg([[1.4, "Justa"], [1.6, "Normal"], [1.9, "Larga"]], settings.epubLineHeight, (v) => set("epubLineHeight", v))),
        optionRow("Leitura", seg([["paginated", "Páginas"], ["scrolled", "Rolagem"]], settings.epubFlow, (v) => set("epubFlow", v, { reflow: true }))),
        settings.epubFlow === "paginated"
          ? optionRow("Layout", toggle("Duas páginas em telas largas", settings.epubSpread, (v) => set("epubSpread", v, { reflow: true })))
          : null,
      ];
    },
    destroy() {
      resizeObs.disconnect();
      rendition?.destroy();
      book.destroy();
      wrap.remove();
    },
  };
}
