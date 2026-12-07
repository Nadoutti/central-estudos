// Acervo de livros: lista vinda do servidor, registro de progresso e capas.
import { store, loadScript } from "./core.js";

let library = null; // { root, folders: [...], books: [...] }
let pending = null;

export const bookUrl = (path) => "/books/" + path.split("/").map(encodeURIComponent).join("/");
export const readerHref = (path) => "#/ler/" + encodeURIComponent(path);
export const folderHref = (folder) => "#/biblioteca" + (folder ? "/" + folder.split("/").map(encodeURIComponent).join("/") : "");

export async function getLibrary(force = false) {
  if (library && !force) return library;
  if (!pending) {
    pending = fetch("/api/library")
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((lib) => {
        library = lib;
        reconcile(lib);
        return lib;
      })
      .finally(() => (pending = null));
  }
  return pending;
}

export const findBook = (path) => library?.books.find((b) => b.path === path);

// Registro de leitura de um livro (cria se não existir).
export function record(book) {
  const r = (store.data.books[book.path] ||= {});
  r.name = book.name;
  r.size = book.size;
  return r;
}

export const progressOf = (path) => store.data.books[path]?.progress || 0;

// Se um livro foi movido/renomeado de pasta, o progresso vai junto:
// procura um arquivo com o mesmo nome e tamanho que ainda não tem registro.
function reconcile(lib) {
  const books = store.data.books;
  const present = new Set(lib.books.map((b) => b.path));
  let changed = false;
  for (const [path, rec] of Object.entries(books)) {
    if (present.has(path)) continue;
    const base = path.split("/").pop();
    const match = lib.books.find((b) => !books[b.path] && b.path.split("/").pop() === base && b.size === rec.size);
    if (match) {
      books[match.path] = rec;
      delete books[path];
      changed = true;
    }
  }
  if (changed) store.save({ quiet: true });
}

// Livros abertos recentemente que ainda existem no acervo.
export function recentBooks(limit = 8) {
  if (!library) return [];
  const byPath = new Map(library.books.map((b) => [b.path, b]));
  return Object.entries(store.data.books)
    .filter(([path, r]) => r.lastOpened && !r.hideRecent && byPath.has(path))
    .sort((a, b) => b[1].lastOpened.localeCompare(a[1].lastOpened))
    .slice(0, limit)
    .map(([path]) => byPath.get(path));
}

// ---------- capas ----------

// Cor estável por título, pra capa provisória.
export function hue(text) {
  let x = 0;
  for (const ch of text) x = (x * 31 + ch.codePointAt(0)) >>> 0;
  return x % 360;
}

export async function loadPdfjs() {
  if (!globalThis.pdfjsLib) {
    const lib = await import("/vendor/pdfjs/pdf.min.mjs");
    lib.GlobalWorkerOptions.workerSrc = "/vendor/pdfjs/pdf.worker.min.mjs";
    globalThis.pdfjsLib = lib;
  }
  return globalThis.pdfjsLib;
}

export const PDF_OPTS = {
  cMapUrl: "/vendor/pdfjs/cmaps/",
  cMapPacked: true,
  standardFontDataUrl: "/vendor/pdfjs/standard_fonts/",
  wasmUrl: "/vendor/pdfjs/wasm/",
  iccUrl: "/vendor/pdfjs/iccs/",
};

export async function loadEpubjs() {
  await loadScript("/vendor/epubjs/jszip.min.js");
  await loadScript("/vendor/epubjs/epub.min.js");
  return window.ePub;
}

const COVER_W = 360;

async function canvasToJpeg(canvas) {
  return new Promise((res) => canvas.toBlob(res, "image/jpeg", 0.82));
}

async function pdfCover(book) {
  const pdfjs = await loadPdfjs();
  const task = pdfjs.getDocument({ url: bookUrl(book.path), ...PDF_OPTS, disableAutoFetch: true, disableStream: true });
  try {
    const doc = await task.promise;
    const page = await doc.getPage(1);
    const vp1 = page.getViewport({ scale: 1 });
    const vp = page.getViewport({ scale: COVER_W / vp1.width });
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(vp.width);
    canvas.height = Math.round(vp.height);
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvas, canvasContext: ctx, viewport: vp }).promise;
    return canvasToJpeg(canvas);
  } finally {
    task.destroy();
  }
}

async function epubCover(book) {
  const ePub = await loadEpubjs();
  const buf = await fetch(bookUrl(book.path)).then((r) => r.arrayBuffer());
  const epub = ePub(buf);
  try {
    await epub.ready;
    const href = await epub.loaded.cover;
    if (!href) return null;
    const url = await epub.archive.createUrl(href);
    const img = new Image();
    img.src = url;
    await img.decode();
    const canvas = document.createElement("canvas");
    canvas.width = COVER_W;
    canvas.height = Math.round((img.naturalHeight / img.naturalWidth) * COVER_W);
    canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvasToJpeg(canvas);
  } finally {
    epub.destroy();
  }
}

// Fila: gera uma capa por vez, em segundo plano, e guarda no servidor.
const failed = new Set();
const queue = [];
let running = false;

export function requestCover(book, onReady) {
  if (book.cover || failed.has(book.id) || queue.some((q) => q.book.id === book.id)) return;
  queue.push({ book, onReady });
  if (!running) runQueue();
}

export function cancelCovers() {
  queue.length = 0;
}

async function runQueue() {
  running = true;
  while (queue.length) {
    const { book, onReady } = queue.shift();
    try {
      const blob = book.type === "pdf" ? await pdfCover(book) : await epubCover(book);
      if (!blob) throw new Error("sem capa");
      const res = await fetch(`/api/covers/${book.id}`, { method: "PUT", headers: { "Content-Type": "image/jpeg" }, body: blob });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      book.cover = true;
      onReady?.();
    } catch (err) {
      if (err?.message !== "sem capa") console.warn("Não consegui gerar a capa de", book.path, err);
      failed.add(book.id);
    }
  }
  running = false;
}
