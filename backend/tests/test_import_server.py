import http.client
import json
import threading
import unittest
from io import BytesIO
from pathlib import Path
from unittest.mock import patch
from zipfile import ZipFile

from backend import import_server


class WorkbookImportServerTests(unittest.TestCase):
    def setUp(self):
        self.server = import_server.ThreadingHTTPServer(
            ("127.0.0.1", 0), import_server.ImportRequestHandler
        )
        self.server.import_secret = "test-session-secret"
        self.thread = threading.Thread(target=self.server.serve_forever)
        self.thread.start()

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()
        self.thread.join()

    @staticmethod
    def valid_xlsx_bytes():
        buffer = BytesIO()
        with ZipFile(buffer, "w") as archive:
            archive.writestr("[Content_Types].xml", "<Types/>")
            archive.writestr("xl/workbook.xml", "<workbook/>")
        return buffer.getvalue()

    def post(self, payload, secret="test-session-secret"):
        connection = http.client.HTTPConnection(
            "127.0.0.1", self.server.server_port
        )
        headers = {"Content-Length": str(len(payload))}
        if secret is not None:
            headers["Authorization"] = f"Bearer {secret}"
        connection.request("POST", "/import-excel", payload, headers)
        response = connection.getresponse()
        result = response.status, json.loads(response.read().decode("utf-8"))
        connection.close()
        return result

    def test_import_requires_internal_secret(self):
        with patch("backend.import_server.initialize_database") as importer:
            status, payload = self.post(self.valid_xlsx_bytes(), secret="wrong")

        self.assertEqual(status, 401)
        self.assertFalse(payload["ok"])
        importer.assert_not_called()

    def test_import_passes_valid_workbook_to_database_migration(self):
        data = self.valid_xlsx_bytes()
        expected = {"customers": 2, "limiter": 1, "tarif": 3, "unchanged": 0}
        imported_files = []

        def capture_file(file_path):
            imported_files.append(Path(file_path).read_bytes())
            return expected

        with patch(
            "backend.import_server.initialize_database", side_effect=capture_file
        ) as importer:
            status, payload = self.post(data)

        self.assertEqual(status, 200)
        self.assertEqual(payload, {"ok": True, "data": expected})
        self.assertEqual(importer.call_count, 1)
        self.assertEqual(imported_files, [data])

    def test_invalid_archive_is_rejected_without_database_access(self):
        with patch("backend.import_server.initialize_database") as importer:
            status, payload = self.post(b"not an xlsx")

        self.assertEqual(status, 400)
        self.assertFalse(payload["ok"])
        importer.assert_not_called()

    def test_missing_workbook_sheet_uses_a_clear_message(self):
        with patch(
            "backend.import_server.initialize_database",
            side_effect=KeyError("database"),
        ):
            status, payload = self.post(self.valid_xlsx_bytes())

        self.assertEqual(status, 400)
        self.assertEqual(
            payload["error"],
            "Workbook tidak memiliki sheet atau kolom yang diperlukan. "
            "Periksa file lalu coba lagi.",
        )


if __name__ == "__main__":
    unittest.main()
