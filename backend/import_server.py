import hmac
import json
import logging
import os
import tempfile
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from io import BytesIO
from pathlib import Path
from zipfile import BadZipFile, ZipFile

if __package__:
    from .database import initialize_database
else:
    from database import initialize_database

logger = logging.getLogger(__name__)

MAX_UPLOAD_BYTES = 50 * 1024 * 1024
MAX_ARCHIVE_FILES = 1_000
MAX_UNCOMPRESSED_BYTES = 512 * 1024 * 1024
IMPORT_LOCK = threading.Lock()


def _validate_xlsx(data: bytes) -> None:
    try:
        with ZipFile(BytesIO(data)) as archive:
            entries = archive.infolist()
            names = {entry.filename for entry in entries}
            total_size = sum(entry.file_size for entry in entries)
    except (BadZipFile, OSError) as exc:
        raise ValueError("File bukan workbook Excel .xlsx yang valid.") from exc

    if (
        len(entries) > MAX_ARCHIVE_FILES
        or total_size > MAX_UNCOMPRESSED_BYTES
        or not {"[Content_Types].xml", "xl/workbook.xml"}.issubset(names)
    ):
        raise ValueError(
            "File Excel tidak valid atau ukuran isi setelah dibuka terlalu besar."
        )


class ImportRequestHandler(BaseHTTPRequestHandler):
    server_version = "WorkbookImport"
    sys_version = ""

    def log_message(self, format_string: str, *args) -> None:
        logger.info("Workbook import HTTP request: %s", format_string % args)

    def _respond(self, status: int, payload: dict[str, object]) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self) -> None:
        if self.path != "/import-excel":
            self._respond(404, {"ok": False, "error": "Endpoint tidak ditemukan."})
            return

        secret = self.server.import_secret
        authorization = self.headers.get("Authorization", "")
        supplied_secret = authorization.removeprefix("Bearer ").strip()
        if not hmac.compare_digest(supplied_secret, secret):
            self._respond(401, {"ok": False, "error": "Akses ditolak."})
            return

        try:
            content_length = int(self.headers.get("Content-Length", ""))
        except ValueError:
            self._respond(411, {"ok": False, "error": "Ukuran file tidak valid."})
            return
        if content_length <= 0:
            self._respond(400, {"ok": False, "error": "Workbook kosong."})
            return
        if content_length > MAX_UPLOAD_BYTES:
            self._respond(413, {"ok": False, "error": "Ukuran workbook maksimal 50 MB."})
            return

        data = self.rfile.read(content_length)
        if len(data) != content_length:
            self._respond(
                400,
                {
                    "ok": False,
                    "error": "Unggahan workbook belum lengkap. Periksa file lalu coba lagi.",
                },
            )
            return

        try:
            _validate_xlsx(data)
            with IMPORT_LOCK:
                with tempfile.TemporaryDirectory() as temporary_directory:
                    workbook_path = Path(temporary_directory) / "upload.xlsx"
                    workbook_path.write_bytes(data)
                    result = initialize_database(workbook_path)
        except KeyError:
            self._respond(
                400,
                {
                    "ok": False,
                    "error": (
                        "Workbook tidak memiliki sheet atau kolom yang diperlukan. "
                        "Periksa file lalu coba lagi."
                    ),
                },
            )
            return
        except ValueError as exc:
            self._respond(400, {"ok": False, "error": str(exc)})
            return
        except Exception as exc:
            logger.exception(
                "Workbook import failed (%s).",
                type(exc).__name__,
            )
            self._respond(
                503,
                {
                    "ok": False,
                    "error": (
                        "Workbook belum dapat diimpor. Periksa format file lalu coba lagi. "
                        "Jika masalah berlanjut, hubungi pengelola."
                    ),
                },
            )
            return

        self._respond(200, {"ok": True, "data": result})


def start_import_server() -> ThreadingHTTPServer | None:
    secret = os.getenv("ADMIN_SESSION_SECRET", "").strip()
    if not secret:
        logger.warning(
            "Workbook upload endpoint is disabled: ADMIN_SESSION_SECRET is not configured."
        )
        return None

    server = ThreadingHTTPServer(("0.0.0.0", 8000), ImportRequestHandler)
    server.daemon_threads = True
    server.import_secret = secret
    thread = threading.Thread(
        target=server.serve_forever,
        name="workbook-import-server",
        daemon=True,
    )
    thread.start()
    logger.info("Internal workbook upload endpoint started on port 8000.")
    return server
