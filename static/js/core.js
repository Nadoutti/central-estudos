// Núcleo compartilhado por todos os módulos: DOM, ícones, diálogos, estado e persistência.

// ---------- DOM ----------

export function h(tag, attrs, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2), v);
    else if (k === "class") el.className = v;
    else if (k === "value") el.value = v;
    else if (k === "checked") el.checked = !!v;
    else if (k === "style" && typeof v === "object") Object.assign(el.style, v);
    else if (v === true) el.setAttribute(k, "");
    else if (v !== false && v != null) el.setAttribute(k, v);
  }
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : String(c));
  }
  return el;
}

export const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

export function debounce(fn, ms) {
  let t;
  const wrapped = (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), ms);
  };
  wrapped.flush = (...args) => {
    clearTimeout(t);
    fn(...args);
  };
  wrapped.cancel = () => clearTimeout(t);
  return wrapped;
}

export function timeAgo(iso) {
  if (!iso) return "";
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return "agora há pouco";
  if (s < 3600) return `há ${Math.floor(s / 60)} min`;
  if (s < 86400) return `há ${Math.floor(s / 3600)} h`;
  const d = Math.floor(s / 86400);
  if (d === 1) return "ontem";
  if (d < 30) return `há ${d} dias`;
  return new Date(iso).toLocaleDateString("pt-BR", { day: "numeric", month: "short", year: "numeric" });
}

export function fmtSize(bytes) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1).replace(".", ",")} MB`;
}

// ---------- ícones (traço no estilo Lucide; strings fixas, sem dados do usuário) ----------

const ICONS = {
  folder:
    '<path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/>',
  folderOpen:
    '<path d="m6 14 1.5-2.9A2 2 0 0 1 9.24 10H20a2 2 0 0 1 1.94 2.5l-1.54 6a2 2 0 0 1-1.95 1.5H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H18a2 2 0 0 1 2 2v2"/>',
  book: '<path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H19a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1H6.5a1 1 0 0 1 0-5H20"/>',
  bookOpen: '<path d="M12 7v14"/><path d="M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z"/>',
  arrowLeft: '<path d="m12 19-7-7 7-7"/><path d="M19 12H5"/>',
  chevronLeft: '<path d="m15 18-6-6 6-6"/>',
  chevronRight: '<path d="m9 18 6-6-6-6"/>',
  search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
  list: '<path d="M3 12h.01"/><path d="M3 18h.01"/><path d="M3 6h.01"/><path d="M8 12h13"/><path d="M8 18h13"/><path d="M8 6h13"/>',
  plus: '<path d="M5 12h14"/><path d="M12 5v14"/>',
  minus: '<path d="M5 12h14"/>',
  type: '<path d="M4 7V4h16v3"/><path d="M9 20h6"/><path d="M12 4v16"/>',
  maximize: '<path d="M8 3H5a2 2 0 0 0-2 2v3"/><path d="M21 8V5a2 2 0 0 0-2-2h-3"/><path d="M3 16v3a2 2 0 0 0 2 2h3"/><path d="M16 21h3a2 2 0 0 0 2-2v-3"/>',
  refresh: '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>',
  x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  moon: '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>',
  columns: '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M12 3v18"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  moreH: '<circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/>',
  fitWidth: '<path d="M21 12H3"/><path d="m7 8-4 4 4 4"/><path d="m17 8 4 4-4 4"/>',
};

export function icon(name, size = 16) {
  const t = document.createElement("template");
  t.innerHTML = `<svg class="icon" viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]}</svg>`;
  return t.content.firstChild;
}

// botão só com ícone: o título vira também o nome acessível
export function iconBtn(name, title, onclick, extra = "") {
  return h("button", { type: "button", class: "icon-btn " + extra, title, "aria-label": title, onclick }, icon(name));
}

// ---------- status (canto da barra superior) ----------

let statusTimer;
export function setStatus(text, isError = false) {
  const el = document.getElementById("status");
  if (!el) return;
  clearTimeout(statusTimer);
  el.textContent = text;
  el.classList.toggle("error", isError);
  if (!isError && text) statusTimer = setTimeout(() => (el.textContent = ""), 1500);
}

// ---------- diálogos ----------

export function openDialog(title, { message, body, submitLabel = "OK", cancelLabel = "Cancelar", danger = false, focus } = {}) {
  return new Promise((resolve) => {
    let ok = false;
    const submitBtn = h("button", { class: "btn " + (danger ? "danger-solid" : "primary"), type: "submit" }, submitLabel);
    const cancelBtn = h("button", { class: "btn ghost", type: "button", onclick: () => dialog.close() }, cancelLabel);
    const form = h(
      "form",
      { method: "dialog", onsubmit: () => (ok = true) },
      h("h2", { class: "modal-title" }, title),
      message ? h("p", { class: "modal-message" }, message) : null,
      body || null,
      h("div", { class: "modal-actions" }, cancelBtn, submitBtn)
    );
    const dialog = h("dialog", { class: "modal" + (danger ? " danger" : "") }, form);
    dialog.addEventListener("click", (e) => e.target === dialog && dialog.close());
    dialog.addEventListener("close", () => {
      dialog.classList.add("closing");
      setTimeout(() => dialog.remove(), 120);
      resolve(ok);
    });
    document.body.append(dialog);
    dialog.showModal();
    (focus || (danger ? cancelBtn : submitBtn)).focus();
  });
}

export const askConfirm = (title, message, { confirmLabel = "Confirmar", danger = false } = {}) =>
  openDialog(title, { message, submitLabel: confirmLabel, danger });

// ---------- estado do app (data.json no servidor) ----------

export const store = {
  data: null,

  async load() {
    const res = await fetch("/api/data");
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    if (!data.books || typeof data.books !== "object" || Array.isArray(data.books)) data.books = {};
    if (!data.settings || typeof data.settings !== "object") data.settings = {};
    data.version ??= 1;
    this.data = data;
    return data;
  },

  // Configurações de um módulo, com padrões preenchidos.
  settings(module, defaults) {
    const s = (this.data.settings[module] ||= {});
    for (const [k, v] of Object.entries(defaults)) if (!(k in s)) s[k] = v;
    return s;
  },

  _chain: Promise.resolve(),
  save({ quiet = false } = {}) {
    const body = JSON.stringify(this.data);
    if (!quiet) setStatus("Salvando…");
    this._chain = this._chain
      .then(() => fetch("/api/data", { method: "PUT", headers: { "Content-Type": "application/json" }, body }))
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        if (!quiet) setStatus("Salvo");
      })
      .catch(() => setStatus("Erro ao salvar — o servidor está rodando?", true));
    return this._chain;
  },

  // Último recurso ao fechar a janela: o fetch normal pode ser cortado no meio.
  saveOnExit() {
    const blob = new Blob([JSON.stringify(this.data)], { type: "application/json" });
    navigator.sendBeacon?.("/api/data", blob);
  },
};

// ---------- carregar scripts de terceiros sob demanda ----------

const loaded = new Map();
export function loadScript(src) {
  if (!loaded.has(src)) {
    loaded.set(
      src,
      new Promise((resolve, reject) => {
        const s = h("script", { src });
        s.onload = resolve;
        s.onerror = () => reject(new Error(`não consegui carregar ${src}`));
        document.head.append(s);
      })
    );
  }
  return loaded.get(src);
}

export function loadCSS(href) {
  if (!loaded.has(href)) {
    loaded.set(
      href,
      new Promise((resolve) => {
        const l = h("link", { rel: "stylesheet", href });
        l.onload = l.onerror = resolve;
        document.head.append(l);
      })
    );
  }
  return loaded.get(href);
}
