import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import pandas as pd

from backend import database


class RecordingCursor:
    def __init__(self, existing_id=None):
        self.calls = []
        self.existing_id = existing_id
        self.result = None

    def execute(self, query, parameters=()):
        self.calls.append((query, parameters))
        self.result = (
            (self.existing_id,)
            if self.existing_id is not None
            and query.startswith("SELECT `id` FROM `pelanggan`")
            else None
        )

    def fetchone(self):
        return self.result

    def fetchall(self):
        return []

    def close(self):
        pass


class RecordingConnection:
    def __init__(self, cursor):
        self.recorded_cursor = cursor

    def cursor(self, dictionary=False):
        return self.recorded_cursor

    def commit(self):
        pass

    def rollback(self):
        pass

    def close(self):
        pass


class ReferenceCursor:
    def __init__(self):
        self.source_ids = {}
        self.result = None
        self.insert_count = 0
        self.update_count = 0

    def execute(self, query, parameters=()):
        if query.startswith("SELECT `id` FROM `tarif`"):
            self.result = (
                (self.source_ids[parameters[0]],)
                if parameters[0] in self.source_ids
                else None
            )
        elif query.startswith("INSERT INTO `tarif`"):
            self.insert_count += 1
            self.source_ids[parameters[-1]] = self.insert_count
            self.result = None
        elif query.startswith("UPDATE `tarif`"):
            self.update_count += 1
            self.result = None
        else:
            raise AssertionError(f"Unexpected query: {query}")

    def fetchone(self):
        return self.result


class ExistingDatabaseCursor:
    def __init__(self):
        self.result = []

    def execute(self, query, parameters=()):
        if query == "SHOW TABLES":
            self.result = [
                ("pelanggan",),
                ("limiter",),
                ("tarif",),
                ("activity_log",),
            ]
            return
        if query.startswith("CREATE TABLE IF NOT EXISTS `telegram_user_access`"):
            self.result = None
            return
        table_name = query.removeprefix("SHOW COLUMNS FROM `").removesuffix("`")
        required_columns = {
            "pelanggan": {
                "id",
                "NCLI",
                *(column for _, column, _ in database.EXCEL_FIELDS),
            },
            "limiter": {
                "ncli",
                "usage_group",
                "conn_device_group",
                "bcp_jumlah_device",
                "radius_usage_kb",
                "ekosistem_group",
            },
            "tarif": {"kondisi", "paket", "paket_loy", "arpu", "arpu_ppn"},
            "activity_log": {
                "id",
                "telegram_user_id",
                "telegram_name",
                "telegram_username",
                "action",
                "command_preview",
                "target_id",
                "outcome",
                "created_at",
            },
        }
        self.result = [(column,) for column in required_columns[table_name]]

    def fetchall(self):
        return self.result

    def close(self):
        pass


class ExistingDatabaseConnection:
    def __init__(self):
        self.recorded_cursor = ExistingDatabaseCursor()

    def cursor(self):
        return self.recorded_cursor

    def commit(self):
        pass

    def close(self):
        pass


class WorkbookMigrationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.sheets = database._load_workbook_sheets(database.WORKBOOK_PATH)

    def test_reads_all_source_tabs_and_flattens_tariff_sections(self):
        self.assertEqual(len(self.sheets["database_columns"]), 158)
        self.assertIn("NCLI", self.sheets["database_columns"])
        self.assertIn(
            "`NCLI` VARCHAR(64) NULL",
            database._create_table_sql(
                "pelanggan", self.sheets["database_columns"]
            ),
        )
        self.assertEqual(len(self.sheets["limiter"].columns), 37)
        self.assertTrue(
            set(self.sheets["limiter"].columns).issubset(database.LIMITER_TYPES)
        )
        self.assertEqual(len(self.sheets["tarif"]), 24)
        self.assertEqual(
            {row["kondisi"] for row in self.sheets["tarif"]},
            {"kolom_s_kosong", "kolom_s_2p_3p"},
        )
        self.assertNotIn("user_biasa", self.sheets)
        self.assertNotIn("user_admin", self.sheets)

    def test_tariff_source_key_uses_package_identity(self):
        tariff = {
            "kondisi": "kolom_s_kosong",
            "paket": "HSIE50M",
            "paket_loy": "HSIELOY50M",
            "arpu": 355000,
        }
        updated_tariff = {**tariff, "arpu": 360000}
        self.assertEqual(
            database._stable_source_key("tarif", tariff),
            database._stable_source_key("tarif", updated_tariff),
        )

    def test_tariff_comparison_uses_two_or_three_play_tariffs(self):
        customer = {
            "CITEM": "HSIE50M",
            "IS_INDIHOME": "2P:",
            "ARPU": 400000,
        }
        tariffs = [
            {
                "kondisi": "kolom_s_kosong",
                "paket": "HSIE50M",
                "paket_loy": "HSIELOY50M",
                "arpu": 355000,
                "arpu_ppn": 394050,
            },
            {
                "kondisi": "kolom_s_2p_3p",
                "paket": "HSIE50M",
                "paket_loy": "HSIELOY50M",
                "arpu": 395000,
                "arpu_ppn": 438450,
            },
        ]

        result = database._customer_tariff_comparison(customer, tariffs)

        self.assertEqual(result["kondisi"], "kolom_s_2p_3p")
        self.assertEqual(result["tarif_acuan"], "HSIE50M")
        self.assertEqual(result["selisih_arpu"], 5000)
        self.assertEqual(result["selisih_arpu_ppn"], 5550)
        self.assertEqual(result["rekomendasi_paket"], "HSIE50M")
        self.assertIn("TV tidak digunakan", result["catatan"])

    def test_user_customer_summary_includes_tax_and_tariff_components(self):
        result = database._user_customer_summary(
            {
                "ARPU": 335000,
                "TREMS_REV": 310000,
                "TREMS_REV_REF": 25000,
            }
        )

        self.assertEqual(result["ARPU_PPN"], 371850)
        self.assertEqual(result["TARIF_KOMPONEN"], 335000)

    def test_customer_sheet_inserts_full_rows_when_ncli_is_new(self):
        cursor = RecordingCursor()

        imported = database._seed_customer_rows(
            cursor,
            self.sheets["database"],
            self.sheets["database_columns"],
        )
        inserts = [
            call for call in cursor.calls
            if call[0].startswith("INSERT INTO `pelanggan`")
        ]

        self.assertEqual(imported, len(self.sheets["database"]))
        self.assertEqual(len(inserts), imported)
        self.assertTrue(
            all(len(parameters) == len(self.sheets["database_columns"])
                for _, parameters in inserts)
        )

    def test_customer_sheet_merges_existing_ncli_without_inserting(self):
        cursor = RecordingCursor(existing_id=42)

        imported = database._seed_customer_rows(
            cursor,
            self.sheets["database"],
            self.sheets["database_columns"],
        )
        updates = [
            call for call in cursor.calls
            if call[0].startswith("UPDATE `pelanggan`")
        ]
        inserts = [
            call for call in cursor.calls
            if call[0].startswith("INSERT INTO `pelanggan`")
        ]

        self.assertEqual(imported, len(self.sheets["database"]))
        self.assertEqual(len(updates), imported)
        self.assertEqual(inserts, [])

    def test_reference_rows_are_upserted_idempotently(self):
        cursor = ReferenceCursor()
        rows = self.sheets["tarif"]

        database._seed_reference_rows(
            cursor, "tarif", rows, database.TARIFF_COLUMNS
        )
        database._seed_reference_rows(
            cursor, "tarif", rows, database.TARIFF_COLUMNS
        )

        self.assertEqual(cursor.insert_count, len(rows))
        self.assertEqual(cursor.update_count, len(rows))

    def test_excel_upload_uses_ncli_when_id_is_absent(self):
        cursor = RecordingCursor()
        connection = RecordingConnection(cursor)

        with patch("backend.database.get_connection", return_value=connection):
            result = database.import_excel_file(str(database.WORKBOOK_PATH))

        self.assertEqual(result["inserted"], len(self.sheets["database"]))
        self.assertEqual(result["updated"], 0)
        self.assertTrue(
            any(query.startswith("SELECT `id` FROM `pelanggan`")
                for query, _ in cursor.calls)
        )

    def test_legacy_excel_upload_still_inserts_by_id(self):
        columns = [column for _, column, _ in database.EXCEL_FIELDS]
        row = {column: None for column in columns}
        row.update({"NAMA": "Test Customer", "NOTEL": "081234567890", "KW_IH": 1})
        row["id"] = 101
        cursor = RecordingCursor()
        connection = RecordingConnection(cursor)

        with tempfile.TemporaryDirectory() as folder:
            workbook_path = Path(folder) / "legacy.xlsx"
            pd.DataFrame([row]).to_excel(workbook_path, index=False)
            with patch("backend.database.get_connection", return_value=connection):
                result = database.import_excel_file(str(workbook_path))

        inserts = [
            call for call in cursor.calls
            if call[0].startswith("INSERT INTO `pelanggan`")
        ]
        self.assertEqual(result, {"inserted": 1, "updated": 0})
        self.assertEqual(len(inserts), 1)
        self.assertEqual(inserts[0][1][0], 101)


class HsspSearchTests(unittest.TestCase):
    def test_hssp_search_matches_nd_or_normalized_phone_without_result_limit(self):
        cursor = RecordingCursor()
        connection = RecordingConnection(cursor)

        with patch.object(database, "get_connection", return_value=connection):
            database._find_user_customers("+62 (812) 3456-7890", hssp=True)

        query, parameters = cursor.calls[0]
        self.assertIn("`ND_REFERENCE`", query)
        self.assertIn("`NOTEL`", query)
        self.assertNotIn("LIMIT 100", query)
        self.assertEqual(
            parameters,
            ("%+62 (812) 3456-7890%", "%+6281234567890%"),
        )


class ExistingDatabaseStartupTests(unittest.TestCase):
    def test_missing_workbook_uses_complete_existing_schema_without_import(self):
        connection = ExistingDatabaseConnection()
        missing_workbook = Path("missing-workbook.xlsx")

        with patch.object(database, "get_connection", return_value=connection):
            result = database.initialize_database(missing_workbook)

        self.assertEqual(
            result,
            {"customers": 0, "limiter": 0, "tarif": 0, "unchanged": 1},
        )


if __name__ == "__main__":
    unittest.main()
