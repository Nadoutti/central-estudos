#!/usr/bin/env python3
"""Servidor local da Central de Estudos.

Serve a interface (pasta static/), os livros da pasta de livros e grava o estado
do app (progresso de leitura, preferências) num arquivo JSON:
    Linux/macOS: $XDG_DATA_HOME/central-estudos/data.json  (padrão: ~/.local/share/central-estudos/)
    Windows:     %APPDATA%\\central-estudos\\data.json

Uso:
    python3 server.py          só sobe o servidor
    python3 server.py --open   sobe o servidor (se ainda não estiver rodando) e abre o app

Variáveis de ambiente opcionais:
    ESTUDOS_DATA_DIR    pasta onde o data.json fica
    ESTUDOS_LIVROS_DIR  pasta dos livros (padrão: <Documentos>/livros)
    ESTUDOS_PORT        porta (padrão 8790)
"""
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import urllib.parse
import urllib.request
import webbrowser
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent
STATIC = ROOT / "static"
APP = "central-estudos"


def default_data_dir():
    if os.environ.get("ESTUDOS_DATA_DIR"):
        return Path(os.environ["ESTUDOS_DATA_DIR"])
    if os.name == "nt":
        return Path(os.environ.get("APPDATA") or Path.home() / "AppData" / "Roaming") / APP
    return Path(os.environ.get("XDG_DATA_HOME") or Path.home() / ".local/share") / APP


def default_books_dir():
    if os.environ.get("ESTUDOS_LIVROS_DIR"):
        return Path(os.environ["ESTUDOS_LIVROS_DIR"]).expanduser()
    home = Path.home()
    for name in ("documents", "Documents", "Documentos", "documentos"):
        if (home / name).is_dir():
            return home / name / "livros"
    return home / "livros"


DATA_DIR = default_data_dir()
DATA_FILE = DATA_DIR / "data.json"
COVERS_DIR = DATA_DIR / "covers"
BOOKS_DIR = default_books_dir()
HOST = "127.0.0.1"
PORT = int(os.environ.get("ESTUDOS_PORT", "8790"))
MAX_BODY = 50 * 1024 * 1024
MAX_COVER = 2 * 1024 * 1024
MAX_BOOK = 4 * 1024 * 1024 * 1024
ALLOWED_HOSTS = {f"127.0.0.1:{PORT}", f"localhost:{PORT}"}
BOOK_TYPES = {".pdf": "application/pdf", ".epub": "application/epub+zip"}
COVER_ID = re.compile(r"^[0-9a-f]{40}$")
SAVE_LOCK = threading.Lock()


# ---------- estado do app ----------

def load_data():
    try:
        return json.loads(DATA_FILE.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return {"version": 1, "books": {}, "settings": {}}


def atomic_write(path, payload: bytes):
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=path.parent, prefix=".tmp-")
    try:
        with os.fdopen(fd, "wb") as f:
            f.write(payload)
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp, path)
    except BaseException:
        Path(tmp).unlink(missing_ok=True)
        raise


def save_data(data):
    if DATA_FILE.exists():
        shutil.copy2(DATA_FILE, DATA_FILE.with_name("data.json.bak"))
    atomic_write(DATA_FILE, json.dumps(data, ensure_ascii=False, indent=2).encode("utf-8"))


# ---------- acervo ----------

def book_id(rel):
    return hashlib.sha1(rel.encode("utf-8")).hexdigest()


def scan_library():
    """Lista recursiva da pasta de livros: pastas e livros (PDF/EPUB), com caminhos relativos."""
    BOOKS_DIR.mkdir(parents=True, exist_ok=True)
    folders, books = [], []
    for dirpath, dirnames, filenames in os.walk(BOOKS_DIR, followlinks=True):
        dirnames[:] = sorted((d for d in dirnames if not d.startswith(".")), key=str.casefold)
        base = Path(dirpath)
        rel_dir = base.relative_to(BOOKS_DIR).as_posix()
        if rel_dir != ".":
            folders.append(rel_dir)
        for name in sorted(filenames, key=str.casefold):
            ext = os.path.splitext(name)[1].lower()
            if name.startswith(".") or ext not in BOOK_TYPES:
                continue
            try:
                st = (base / name).stat()
            except OSError:
                continue
            rel = name if rel_dir == "." else f"{rel_dir}/{name}"
            bid = book_id(rel)
            books.append({
                "id": bid,
                "cover": (COVERS_DIR / f"{bid}.jpg").is_file(),
                "path": rel,
                "name": os.path.splitext(name)[0],
                "type": ext[1:],
                "size": st.st_size,
                "mtime": int(st.st_mtime),
            })
    return {"root": str(BOOKS_DIR), "folders": folders, "books": books}


def resolve_book(rel):
    """Caminho absoluto de um livro, garantindo que ele está dentro da pasta de livros."""
    if not rel or "\x00" in rel:
        return None
    target = (BOOKS_DIR / rel).resolve()
    root = BOOKS_DIR.resolve()
    if target == root or not target.is_relative_to(root):
        # Links simbólicos pra fora da pasta também caem aqui; tudo bem pra um app local.
        return None
    if target.suffix.lower() not in BOOK_TYPES or not target.is_file():
        return None
    return target


def resolve_folder(rel):
    """Pasta dentro da pasta de livros ("" = raiz), ou None se sair dela / não existir."""
    root = BOOKS_DIR.resolve()
    target = (BOOKS_DIR / rel).resolve() if rel else root
    if target != root and not target.is_relative_to(root):
        return None
    return target if target.is_dir() else None


def unique_path(folder, name):
    """Não sobrescreve: "Livro.pdf" vira "Livro (2).pdf" se já existir."""
    stem, ext = os.path.splitext(name)
    target, n = folder / name, 2
    while target.exists():
        target = folder / f"{stem} ({n}){ext}"
        n += 1
    return target


def open_in_file_manager(path):
    path.mkdir(parents=True, exist_ok=True)
    if os.name == "nt":
        os.startfile(path)  # noqa: S606 (Windows)
    elif sys.platform == "darwin":
        subprocess.Popen(["open", str(path)])
    else:
        # Prefere um gerenciador de arquivos de verdade: o padrão do xdg-open pra pastas
        # pode ser outro programa (um terminal, por exemplo).
        managers = ["nautilus", "dolphin", "nemo", "thunar", "pcmanfm"]
        exe = next((m for m in managers if shutil.which(m)), "xdg-open")
        subprocess.Popen([exe, str(path)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)


# ---------- HTTP ----------

class Handler(SimpleHTTPRequestHandler):
    # Tipos fixos: no Windows o Python lê do registro, que às vezes diz que .js é text/plain.
    extensions_map = {
        ".html": "text/html; charset=utf-8",
        ".js": "text/javascript; charset=utf-8",
        ".mjs": "text/javascript; charset=utf-8",
        ".css": "text/css; charset=utf-8",
        ".svg": "image/svg+xml",
        ".png": "image/png",
        ".json": "application/json",
        ".webmanifest": "application/manifest+json",
        ".wasm": "application/wasm",
        "": "application/octet-stream",
    }

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(STATIC), **kwargs)

    def log_message(self, fmt, *args):
        pass

    def end_headers(self):
        if not getattr(self, "_custom_cache", False):
            self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def _host_ok(self):
        # Bloqueia DNS rebinding: só aceita requisições endereçadas ao localhost.
        if self.headers.get("Host") in ALLOWED_HOSTS:
            return True
        self.send_error(403)
        return False

    def _json(self, status, payload):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _read_body(self, limit):
        length = int(self.headers.get("Content-Length") or 0)
        if length <= 0 or length > limit:
            self.send_error(413)
            return None
        return self.rfile.read(length)

    def _route(self):
        parsed = urllib.parse.urlsplit(self.path)
        return urllib.parse.unquote(parsed.path), urllib.parse.parse_qs(parsed.query)

    def do_GET(self):
        if not self._host_ok():
            return
        path, _ = self._route()
        if path == "/api/data":
            return self._json(200, load_data())
        if path == "/api/library":
            return self._json(200, scan_library())
        if path.startswith("/api/covers/"):
            return self._send_cover(path[len("/api/covers/"):])
        if path.startswith("/books/"):
            return self._send_book(path[len("/books/"):], head=False)
        super().do_GET()

    def do_HEAD(self):
        if not self._host_ok():
            return
        path, _ = self._route()
        if path.startswith("/books/"):
            return self._send_book(path[len("/books/"):], head=True)
        super().do_HEAD()

    def do_PUT(self):
        if not self._host_ok():
            return
        path, query = self._route()
        if path == "/api/data":
            return self._save_data()
        if path == "/api/books":
            return self._upload_book(query)
        if path.startswith("/api/covers/"):
            cid = path[len("/api/covers/"):]
            if not COVER_ID.match(cid):
                return self.send_error(404)
            if self.headers.get("Content-Type") != "image/jpeg":
                return self.send_error(415)
            raw = self._read_body(MAX_COVER)
            if raw is None:
                return
            atomic_write(COVERS_DIR / f"{cid}.jpg", raw)
            return self._json(200, {"ok": True})
        self.send_error(404)

    def do_POST(self):
        if not self._host_ok():
            return
        path, _ = self._route()
        if path == "/api/data":  # navigator.sendBeacon (ao fechar a janela) só faz POST
            return self._save_data()
        if path == "/api/open-library-folder":
            open_in_file_manager(BOOKS_DIR)
            return self._json(200, {"ok": True})
        self.send_error(404)

    def _upload_book(self, query):
        """Recebe um livro (corpo cru) e grava na pasta pedida da biblioteca."""
        name = os.path.basename((query.get("name") or [""])[0]).strip()
        if not name or name.startswith(".") or os.path.splitext(name)[1].lower() not in BOOK_TYPES:
            return self._json(400, {"error": "só PDF e EPUB"})
        folder = resolve_folder((query.get("folder") or [""])[0])
        if folder is None:
            return self._json(404, {"error": "pasta não encontrada"})
        length = int(self.headers.get("Content-Length") or 0)
        if length <= 0 or length > MAX_BOOK:
            return self.send_error(413)
        fd, tmp = tempfile.mkstemp(dir=folder, prefix=".enviando-")
        try:
            with os.fdopen(fd, "wb") as f:
                remaining = length
                while remaining > 0:
                    chunk = self.rfile.read(min(1024 * 1024, remaining))
                    if not chunk:
                        raise ConnectionError("upload interrompido")
                    f.write(chunk)
                    remaining -= len(chunk)
            # mkstemp cria com 0600; usa a permissão normal de arquivo novo (umask)
            umask = os.umask(0)
            os.umask(umask)
            os.chmod(tmp, 0o666 & ~umask)
            with SAVE_LOCK:
                target = unique_path(folder, name)
                os.replace(tmp, target)
        except BaseException:
            Path(tmp).unlink(missing_ok=True)
            raise
        return self._json(200, {"ok": True, "path": target.relative_to(BOOKS_DIR.resolve()).as_posix()})

    def _save_data(self):
        if not self.headers.get("Content-Type", "").startswith("application/json"):
            return self.send_error(415)
        raw = self._read_body(MAX_BODY)
        if raw is None:
            return
        try:
            data = json.loads(raw)
        except ValueError:
            return self._json(400, {"error": "JSON inválido"})
        if not isinstance(data, dict) or not isinstance(data.get("books"), dict):
            return self._json(400, {"error": "formato inválido"})
        with SAVE_LOCK:
            save_data(data)
        self._json(200, {"ok": True})

    def _send_cover(self, cid):
        f = COVERS_DIR / f"{cid}.jpg"
        if not COVER_ID.match(cid) or not f.is_file():
            return self.send_error(404)
        body = f.read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", "image/jpeg")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _send_book(self, rel, head):
        target = resolve_book(rel)
        if target is None:
            return self.send_error(404)
        size = target.stat().st_size
        start, end = 0, size - 1
        status = 200
        rng = self.headers.get("Range")
        if rng:
            m = re.fullmatch(r"bytes=(\d*)-(\d*)", rng.strip())
            if not m or (m[1] == "" and m[2] == ""):
                return self._range_error(size)
            if m[1] == "":  # sufixo: últimos N bytes
                start = max(0, size - int(m[2]))
            else:
                start = int(m[1])
                if m[2]:
                    end = min(int(m[2]), size - 1)
            if start > end or start >= size:
                return self._range_error(size)
            status = 206
        length = end - start + 1
        self._custom_cache = True
        self.send_response(status)
        self.send_header("Content-Type", BOOK_TYPES[target.suffix.lower()])
        self.send_header("Content-Length", str(length))
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("Cache-Control", "no-cache")
        if status == 206:
            self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
        self.end_headers()
        if head:
            return
        try:
            with open(target, "rb") as f:
                f.seek(start)
                remaining = length
                while remaining > 0:
                    chunk = f.read(min(256 * 1024, remaining))
                    if not chunk:
                        break
                    self.wfile.write(chunk)
                    remaining -= len(chunk)
        except (BrokenPipeError, ConnectionResetError):
            pass  # o leitor cancela requisições o tempo todo ao pular páginas

    def _range_error(self, size):
        self.send_response(416)
        self.send_header("Content-Range", f"bytes */{size}")
        self.send_header("Content-Length", "0")
        self.end_headers()


# ---------- abrir o app ----------

def browser_candidates():
    """Navegadores que abrem o app numa janela própria (modo --app)."""
    names = ["chromium", "chromium-browser", "brave", "brave-browser", "google-chrome-stable", "google-chrome", "msedge", "chrome"]
    found = [shutil.which(n) for n in names]
    if os.name == "nt":
        for base in (os.environ.get("ProgramFiles(x86)"), os.environ.get("ProgramFiles"), os.environ.get("LOCALAPPDATA")):
            if not base:
                continue
            found += [
                str(Path(base) / "Microsoft/Edge/Application/msedge.exe"),
                str(Path(base) / "Google/Chrome/Application/chrome.exe"),
                str(Path(base) / "BraveSoftware/Brave-Browser/Application/brave.exe"),
            ]
    return [f for f in found if f and Path(f).is_file()]


def open_app(url):
    for exe in browser_candidates():
        try:
            subprocess.Popen([exe, f"--app={url}"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            return
        except OSError:
            continue
    webbrowser.open(url)


def already_running(url):
    try:
        with urllib.request.urlopen(url + "api/data", timeout=1) as r:
            return r.status == 200
    except OSError:
        return False


def main():
    url = f"http://{HOST}:{PORT}/"
    want_open = "--open" in sys.argv[1:]
    # Checa antes de abrir a porta: no Windows dois servidores conseguem ocupar a mesma porta.
    if already_running(url):
        if want_open:
            open_app(url)
        else:
            print(f"O servidor já está rodando em {url}")
        return
    ThreadingHTTPServer.allow_reuse_address = os.name != "nt"
    try:
        server = ThreadingHTTPServer((HOST, PORT), Handler)
    except OSError:
        print(f"Não consegui usar a porta {PORT}. Outro programa está usando? Tente ESTUDOS_PORT=8791.")
        raise
    BOOKS_DIR.mkdir(parents=True, exist_ok=True)
    print(f"Central de Estudos rodando em {url}")
    print(f"Livros em {BOOKS_DIR}")
    print(f"Dados em {DATA_FILE}")
    if want_open:
        print("Deixe esta janela aberta enquanto usa o app. Para encerrar, feche-a ou aperte Ctrl+C.")
        threading.Timer(0.3, open_app, args=(url,)).start()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
