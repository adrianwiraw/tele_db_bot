import hashlib
import json
import logging
import math
import os
import re
from collections.abc import Iterable, Mapping
from contextlib import contextmanager
from decimal import Decimal, InvalidOperation
from pathlib import Path

import mysql.connector
import pandas as pd
from dotenv import load_dotenv

load_dotenv()

logger = logging.getLogger(__name__)

EXCEL_FIELDS = (
    ("kw_ih", "KW_IH", "INT"),
    ("asset_status", "ASSET_STATUS", "VARCHAR(255)"),
    ("periode_ps", "PERIODE_PS", "VARCHAR(6)"),
    ("sto", "STO", "VARCHAR(255)"),
    ("telda", "TELDA", "VARCHAR(255)"),
    ("citem", "CITEM", "VARCHAR(255)"),
    ("is_indihome", "IS_INDIHOME", "VARCHAR(255)"),
    ("notel", "NOTEL", "VARCHAR(50)"),
    ("arpu", "ARPU", "DECIMAL(18,2)"),
    ("addon", "ADDON", "TEXT"),
    ("addon_price", "ADDON_PRICE", "DECIMAL(18,2)"),
    ("alamat", "ALAMAT", "TEXT"),
    ("bln_tgk", "BLN_TGK", "INT"),
    ("cek_bayar", "CEK_BAYAR", "VARCHAR(255)"),
    ("cek_hssp_copy", "CEK_HSSP (copy)", "VARCHAR(255)"),
    ("loy_program", "LOY_PROGRAM", "VARCHAR(255)"),
    ("nama", "NAMA", "VARCHAR(255)"),
    ("nama_am", "NAMA_AM", "VARCHAR(255)"),
    ("nd_reference", "ND_REFERENCE", "VARCHAR(255)"),
    ("tot_tgk", "TOT_TGK", "DECIMAL(18,2)"),
    ("trems_rev", "TREMS_REV", "DECIMAL(18,2)"),
    ("trems_rev_ref", "TREMS_REV_REF", "DECIMAL(18,2)"),
    ("unit_copy", "UNIT (copy)", "VARCHAR(255)"),
)
FIELD_COLUMNS = {parameter: column for parameter, column, _ in EXCEL_FIELDS}
INTEGER_COLUMNS = {"KW_IH", "BLN_TGK"}
DECIMAL_COLUMNS = {"ARPU", "ADDON_PRICE", "TOT_TGK", "TREMS_REV", "TREMS_REV_REF"}
EXCEL_IMPORT_MAX_ROWS = 50_000
WORKBOOK_PATH = Path(__file__).resolve().parent / "data" / "intruksi-dummy.xlsx"
REFERENCE_TABLES = ("limiter",)
TARIFF_COLUMNS = ("kondisi", "paket", "paket_loy", "arpu", "arpu_ppn")
DATABASE_FIELD_TYPES = {"NCLI": "VARCHAR(64)"}
TARIFF_TYPES = {
    "kondisi": "VARCHAR(64)",
    "paket": "VARCHAR(255)",
    "paket_loy": "VARCHAR(255)",
    "arpu": "DECIMAL(18,2)",
    "arpu_ppn": "DECIMAL(18,2)",
}
LIMITER_TYPES = {
    "periode_report": "VARCHAR(12)",
    "ncli": "VARCHAR(32)",
    "nd": "VARCHAR(64)",
    "nd_ref": "VARCHAR(64)",
    "kawasan": "VARCHAR(255)",
    "witel": "VARCHAR(255)",
    "datel": "VARCHAR(255)",
    "sto": "VARCHAR(255)",
    "nip_nas": "VARCHAR(64)",
    "tgl_active": "DATETIME",
    "tgl_disconnect": "DATETIME",
    "segmen": "VARCHAR(255)",
    "subsegmen": "VARCHAR(255)",
    "product_code": "VARCHAR(255)",
    "asset_speed": "INT",
    "bandwidth": "VARCHAR(64)",
    "radius_usage_kb": "DECIMAL(24,2)",
    "radius_usage_starttime": "DATETIME",
    "radius_usage_endtime": "DATETIME",
    "usage_group": "VARCHAR(255)",
    "f_over_fpp": "TINYINT",
    "bcp_jumlah_device": "INT",
    "conn_device_group": "VARCHAR(255)",
    "f_over_jml_device": "TINYINT",
    "ekosistem": "VARCHAR(255)",
    "ekosistem_group": "VARCHAR(255)",
    "f_whitelist_ekosistem": "TINYINT",
    "paperless_id_ao": "VARCHAR(64)",
    "paperless_createdate": "DATETIME",
    "f_exclude_paperless": "TINYINT",
    "limiter_dapros_id": "VARCHAR(64)",
    "limiter_periode": "VARCHAR(32)",
    "f_limiter_dapros": "TINYINT",
    "limiter_eksekusi_id": "VARCHAR(64)",
    "limiter_eksekusi_date": "DATETIME",
    "limiter_eksekusi_status": "VARCHAR(255)",
    "etl_last_update": "DATETIME",
}


def _is_empty_cell(value: object) -> bool:
    if value is None:
        return True
    try:
        return bool(pd.isna(value))
    except (TypeError, ValueError):
        return False


def _cell_value(value: object) -> object:
    if _is_empty_cell(value):
        return None
    if isinstance(value, str):
        return value.strip() or None
    if hasattr(value, "to_pydatetime"):
        return value.to_pydatetime()
    if hasattr(value, "item"):
        value = value.item()
    if isinstance(value, float):
        if not math.isfinite(value):
            return None
        if value.is_integer():
            return int(value)
    return value


def _key_value(value: object) -> str | None:
    value = _cell_value(value)
    if value is None:
        return None
    if isinstance(value, (int, float, Decimal)):
        try:
            number = Decimal(str(value))
            if number.is_finite() and number == number.to_integral_value():
                return str(int(number))
        except InvalidOperation:
            pass
    return str(value).strip() or None


def _reference_column_names(headers) -> list[str]:
    names = []
    seen = set()
    for index, header in enumerate(headers):
        text = str(header).strip() if header is not None else ""
        if not text or text.casefold().startswith("unnamed:"):
            name = f"kolom_{index + 1}"
        else:
            name = re.sub(r"[^a-z0-9]+", "_", text.casefold()).strip("_")
            name = name or f"kolom_{index + 1}"
        base_name = name
        suffix = 2
        while name in seen:
            name = f"{base_name}_{suffix}"
            suffix += 1
        seen.add(name)
        names.append(name)
    return names


def _read_tariff_rows(file_path: str | Path) -> list[dict[str, object]]:
    frame = pd.read_excel(
        file_path, sheet_name="tarif", header=None, dtype=object, engine="openpyxl"
    )
    condition = None
    rows = []
    for row_number, row in enumerate(frame.itertuples(index=False, name=None), start=1):
        cells = list(row) + [None] * max(0, 4 - len(row))
        first = _cell_value(cells[0])
        if isinstance(first, str) and first.upper().startswith("KOMPARASI TARIF"):
            condition = (
                "kolom_s_2p_3p"
                if "2P" in first.upper() or "3P" in first.upper()
                else "kolom_s_kosong"
            )
            continue
        if not isinstance(first, str) or first.strip().upper() == "PAKET":
            continue
        if condition is None:
            raise ValueError(
                f"Sheet Tarif belum memiliki judul kelompok paket sebelum baris {row_number}."
            )
        values = [_cell_value(value) for value in cells[:4]]
        for index in (2, 3):
            if values[index] is not None:
                try:
                    values[index] = Decimal(str(values[index])).quantize(
                        Decimal("0.01")
                    )
                except (InvalidOperation, ValueError) as exc:
                    raise ValueError(
                        f"Nilai tarif pada baris {row_number} harus berupa angka."
                    ) from exc
        rows.append(
            {
                "kondisi": condition,
                "paket": values[0],
                "paket_loy": values[1],
                "arpu": values[2],
                "arpu_ppn": values[3],
            }
        )
    if not rows:
        raise ValueError("Sheet Tarif belum berisi data paket.")
    return rows


def _load_workbook_sheets(file_path: str | Path) -> dict[str, object]:
    database_frame = pd.read_excel(
        file_path, sheet_name="database", dtype=object, engine="openpyxl"
    )
    if len(database_frame.index) > EXCEL_IMPORT_MAX_ROWS:
        raise ValueError(
            f"Jumlah baris pada sheet Database melebihi batas {EXCEL_IMPORT_MAX_ROWS:,}. Kurangi jumlah baris lalu coba lagi."
        )
    if database_frame.empty and len(database_frame.columns) == 0:
        raise ValueError("Sheet Database belum memiliki judul kolom.")
    database_columns = [str(column).strip() for column in database_frame.columns]
    if (
        not database_columns
        or len(set(database_columns)) != len(database_columns)
        or len({column.casefold() for column in database_columns})
        != len(database_columns)
        or "id" in {column.casefold() for column in database_columns}
    ):
        raise ValueError(
            "Judul kolom pada sheet Database kosong atau ada yang sama. "
            "Pastikan setiap kolom memiliki nama yang berbeda."
        )
    missing_fields = set(FIELD_COLUMNS.values()) - set(database_columns)
    if missing_fields:
        raise ValueError(
            "Sheet Database belum memiliki kolom yang dibutuhkan: "
            + ", ".join(sorted(missing_fields))
            + "."
        )
    if "NCLI" not in database_columns:
        raise ValueError(
            "Tambahkan kolom NCLI pada sheet Database agar data pelanggan "
            "dapat dicocokkan saat impor."
        )

    limiter_frame = pd.read_excel(
        file_path, sheet_name="limiter", dtype=object, engine="openpyxl"
    )
    if len(limiter_frame.index) > EXCEL_IMPORT_MAX_ROWS:
        raise ValueError(
            f"Jumlah baris pada sheet Limiter melebihi batas {EXCEL_IMPORT_MAX_ROWS:,}. Kurangi jumlah baris lalu coba lagi."
        )
    tariff_rows = _read_tariff_rows(file_path)
    if len(tariff_rows) > EXCEL_IMPORT_MAX_ROWS:
        raise ValueError(
            f"Jumlah baris pada sheet Tarif melebihi batas {EXCEL_IMPORT_MAX_ROWS:,}. Kurangi jumlah baris lalu coba lagi."
        )

    sheets = {
        "database": database_frame,
        "database_columns": database_columns,
        "limiter": limiter_frame,
        "tarif": tariff_rows,
    }
    for sheet_name in ("limiter",):
        frame = sheets[sheet_name]
        frame.columns = _reference_column_names(frame.columns)
        sheets[sheet_name] = frame
    return sheets


def get_connection():
    return mysql.connector.connect(
        host=os.getenv("DB_HOST"),
        user=os.getenv("DB_USER"),
        password=os.getenv("DB_PASSWORD"),
        database=os.getenv("DB_NAME"),
    )


def _ensure_telegram_access_table(
    cursor,
    allowed_telegram_user_ids: Iterable[int] = (),
) -> None:
    cursor.execute(
        "CREATE TABLE IF NOT EXISTS `telegram_user_access` ("
        "`telegram_user_id` BIGINT NOT NULL PRIMARY KEY, "
        "`status` ENUM('allowed', 'blocked', 'revoked') NOT NULL DEFAULT 'allowed', "
        "`source` ENUM('env', 'admin') NOT NULL DEFAULT 'env', "
        "`created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, "
        "`updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP "
        "ON UPDATE CURRENT_TIMESTAMP"
        ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 "
        "COLLATE=utf8mb4_unicode_ci"
    )
    for user_id in allowed_telegram_user_ids:
        if (
            isinstance(user_id, bool)
            or not isinstance(user_id, int)
            or not 1 <= user_id <= 9_223_372_036_854_775_807
        ):
            raise ValueError("Telegram user IDs must be positive BIGINT values.")
        cursor.execute(
            "INSERT IGNORE INTO `telegram_user_access` "
            "(`telegram_user_id`, `status`, `source`) "
            "VALUES (%s, 'allowed', 'env')",
            (user_id,),
        )


def is_telegram_user_authorized(user_id: int | None) -> bool:
    if isinstance(user_id, bool) or not isinstance(user_id, int) or user_id <= 0:
        return False
    with _connection_cursor() as (_, cursor):
        cursor.execute(
            "SELECT `status` FROM `telegram_user_access` "
            "WHERE `telegram_user_id` = %s",
            (user_id,),
        )
        row = cursor.fetchone()
        return bool(row and row[0] == "allowed")


def _quote_identifier(identifier: str) -> str:
    return f"`{identifier.replace('`', '``')}`"


def _create_table_sql(
    table_name: str,
    database_columns: list[str] | tuple[str, ...] | None = None,
) -> str:
    field_types = {
        column: sql_type for _, column, sql_type in EXCEL_FIELDS
    }
    field_types.update(DATABASE_FIELD_TYPES)
    columns = [
        f"{_quote_identifier(column)} "
        f"{field_types.get(column, 'TEXT')} NULL"
        for column in (database_columns or [field for _, field, _ in EXCEL_FIELDS])
    ]
    return (
        f"CREATE TABLE {_quote_identifier(table_name)} "
        "(`id` BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY, "
        + ", ".join(columns)
        + ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 "
        "COLLATE=utf8mb4_unicode_ci"
    )


def _ensure_reference_table(
    cursor, table_name: str, column_types: Mapping[str, str]
) -> None:
    if {"id", "source_key"}.intersection(column_types):
        raise ValueError(
            f"Kolom ID dan source_key disediakan sistem. Hapus kedua kolom "
            f"tersebut dari sheet {table_name.capitalize()}."
        )
    columns = [
        f"{_quote_identifier(column)} {sql_type} NULL"
        for column, sql_type in column_types.items()
    ]
    cursor.execute(
        f"CREATE TABLE IF NOT EXISTS {_quote_identifier(table_name)} ("
        "`id` BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY, "
        + ", ".join(columns)
        + ", `source_key` CHAR(64) NULL, "
        "UNIQUE KEY `uq_source_key` (`source_key`)"
        ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 "
        "COLLATE=utf8mb4_unicode_ci"
    )
    existing = set(_table_columns(cursor, table_name))
    for column, sql_type in column_types.items():
        if column not in existing:
            cursor.execute(
                f"ALTER TABLE {_quote_identifier(table_name)} "
                f"ADD COLUMN {_quote_identifier(column)} {sql_type} NULL"
            )
    if "source_key" not in existing:
        cursor.execute(
            f"ALTER TABLE {_quote_identifier(table_name)} "
            "ADD COLUMN `source_key` CHAR(64) NULL"
        )
    cursor.execute(
        f"SHOW INDEX FROM {_quote_identifier(table_name)} "
        "WHERE `Key_name` = 'uq_source_key'"
    )
    if cursor.fetchone() is None:
        cursor.execute(
            f"ALTER TABLE {_quote_identifier(table_name)} "
            "ADD UNIQUE KEY `uq_source_key` (`source_key`)"
        )


def _stable_source_key(
    table_name: str,
    row: Mapping[str, object],
    source_row: int | None = None,
) -> str:
    if table_name != "tarif" and source_row is not None:
        parts = [str(source_row)]
    else:
        if table_name == "limiter":
            key_columns = (
                "periode_report",
                "ncli",
                "nd",
                "nd_ref",
                "limiter_dapros_id",
                "limiter_eksekusi_id",
            )
        elif table_name == "tarif":
            key_columns = ("kondisi", "paket", "paket_loy")
        else:
            key_columns = ()
        parts = [_key_value(row.get(column)) or "" for column in key_columns]
        if not key_columns or not any(parts):
            parts = [
                json.dumps(
                    {key: _cell_value(value) for key, value in row.items()},
                    ensure_ascii=False,
                    sort_keys=True,
                    default=str,
                )
            ]
    return hashlib.sha256(
        (table_name + "\x1f" + "\x1f".join(parts)).encode("utf-8")
    ).hexdigest()


def _upsert_reference_row(
    cursor,
    table_name: str,
    row: Mapping[str, object],
    column_names: list[str] | tuple[str, ...],
    source_row: int | None = None,
) -> None:
    values = {column: _cell_value(row.get(column)) for column in column_names}
    if not any(value is not None for value in values.values()):
        return
    source_key = _stable_source_key(table_name, values, source_row)
    cursor.execute(
        f"SELECT `id` FROM {_quote_identifier(table_name)} "
        "WHERE `source_key` = %s LIMIT 1",
        (source_key,),
    )
    existing = cursor.fetchone()
    if existing is None:
        insert_columns = [*column_names, "source_key"]
        cursor.execute(
            f"INSERT INTO {_quote_identifier(table_name)} ("
            + ", ".join(_quote_identifier(column) for column in insert_columns)
            + ") VALUES ("
            + ", ".join(["%s"] * len(insert_columns))
            + ")",
            tuple([*(values[column] for column in column_names), source_key]),
        )
        return
    assignments = ", ".join(
        f"{_quote_identifier(column)} = %s" for column in column_names
    )
    cursor.execute(
        f"UPDATE {_quote_identifier(table_name)} SET {assignments} "
        "WHERE `id` = %s",
        tuple([*(values[column] for column in column_names), existing[0]]),
    )


def _seed_customer_rows(cursor, frame, database_columns: list[str]) -> int:
    seen_ncli = set()
    imported = 0
    parameter_by_column = {
        column: parameter for parameter, column, _ in EXCEL_FIELDS
    }
    insert_query = (
        "INSERT INTO `pelanggan` ("
        + ", ".join(_quote_identifier(column) for column in database_columns)
        + ") VALUES ("
        + ", ".join(["%s"] * len(database_columns))
        + ")"
    )
    for row_number, raw_row in enumerate(
        frame.to_dict(orient="records"), start=2
    ):
        row = {column: _cell_value(raw_row.get(column)) for column in database_columns}
        ncli = _key_value(row.get("NCLI"))
        if ncli is None:
            raise ValueError(
                f"Lengkapi NCLI pada baris {row_number} di sheet Database."
            )
        if ncli in seen_ncli:
            raise ValueError(
                f"NCLI muncul lebih dari sekali pada baris {row_number} di sheet "
                "Database. Pastikan setiap pelanggan memiliki NCLI yang berbeda."
            )
        seen_ncli.add(ncli)
        known_values = _record_fields(
            {
                parameter_by_column[column]: row[column]
                for column in database_columns
                if column in parameter_by_column
            },
            validate_numeric=True,
        )
        row.update(known_values)
        cursor.execute(
            "SELECT `id` FROM `pelanggan` WHERE `NCLI` = %s "
            "ORDER BY `id` LIMIT 1",
            (ncli,),
        )
        existing = cursor.fetchone()
        if existing is None:
            cursor.execute(
                insert_query,
                tuple(row[column] for column in database_columns),
            )
        else:
            updates = {
                column: value
                for column, value in row.items()
                if value is not None
            }
            if updates:
                assignments = ", ".join(
                    f"{_quote_identifier(column)} = %s"
                    for column in updates
                )
                cursor.execute(
                    f"UPDATE `pelanggan` SET {assignments} WHERE `id` = %s",
                    tuple([*updates.values(), existing[0]]),
                )
        imported += 1
    return imported


def _seed_reference_rows(cursor, table_name: str, frame, column_names) -> int:
    imported = 0
    if isinstance(frame, list):
        rows = frame
        columns = list(column_names)
    else:
        rows = frame.to_dict(orient="records")
        columns = list(column_names)
    for source_row, row in enumerate(rows, start=2):
        _upsert_reference_row(
            cursor, table_name, row, columns, source_row=source_row
        )
        if any(_cell_value(row.get(column)) is not None for column in columns):
            imported += 1
    return imported


def _table_columns(cursor, table_name: str) -> list[str]:
    cursor.execute(f"SHOW COLUMNS FROM {_quote_identifier(table_name)}")
    return [column[0] for column in cursor.fetchall()]


def _use_existing_database_without_workbook(
    workbook_path: Path,
    allowed_telegram_user_ids: Iterable[int] = (),
) -> dict[str, int]:
    conn = get_connection()
    cursor = None
    try:
        cursor = conn.cursor()
        cursor.execute("SHOW TABLES")
        tables = {row[0] for row in cursor.fetchall()}
        required_columns = {
            "pelanggan": {
                "id",
                "NCLI",
                *(column for _, column, _ in EXCEL_FIELDS),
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
        missing_tables = set(required_columns) - tables
        if missing_tables:
            raise FileNotFoundError(
                f"Workbook sumber {workbook_path} tidak ditemukan dan database "
                "belum lengkap; tabel yang diperlukan belum tersedia: "
                + ", ".join(sorted(missing_tables))
                + "."
            )

        missing_columns = []
        for table_name, required in required_columns.items():
            missing = required - set(_table_columns(cursor, table_name))
            if missing:
                missing_columns.append(
                    f"{table_name}: {', '.join(sorted(missing))}"
                )
        if missing_columns:
            raise RuntimeError(
                "Workbook sumber tidak ditemukan dan skema database belum "
                "lengkap; kolom yang diperlukan belum tersedia: "
                + "; ".join(missing_columns)
                + "."
            )

        _ensure_telegram_access_table(cursor, allowed_telegram_user_ids)
        conn.commit()
        logger.warning(
            "Workbook sumber %s tidak ditemukan; memakai skema database yang "
            "sudah ada tanpa mengimpor data workbook.",
            workbook_path,
        )
        return {"customers": 0, "limiter": 0, "tarif": 0, "unchanged": 1}
    finally:
        if cursor is not None:
            cursor.close()
        conn.close()


def initialize_database(
    workbook_path: str | Path = WORKBOOK_PATH,
    *,
    allowed_telegram_user_ids: Iterable[int] = (),
) -> dict[str, int]:
    """Migrate customer/reference data and remove obsolete user guide tables."""
    workbook_path = Path(workbook_path)
    if not workbook_path.is_file():
        return _use_existing_database_without_workbook(
            workbook_path,
            allowed_telegram_user_ids,
        )
    workbook_sheets = _load_workbook_sheets(workbook_path)
    database_frame = workbook_sheets["database"]
    database_columns = workbook_sheets["database_columns"]
    source_checksum = hashlib.sha256(workbook_path.read_bytes()).hexdigest()

    conn = get_connection()
    cursor = None
    try:
        cursor = conn.cursor()
        cursor.execute("SHOW TABLES")
        tables = {row[0] for row in cursor.fetchall()}
        cursor.execute("DROP TABLE IF EXISTS `user_biasa`, `user_admin`")

        if "pelanggan" not in tables and "data_excel" in tables:
            if "id" in _table_columns(cursor, "data_excel"):
                cursor.execute("RENAME TABLE `data_excel` TO `pelanggan`")
                tables.remove("data_excel")
                tables.add("pelanggan")
                logger.info("Migrated data_excel to pelanggan without changing rows.")

        if "pelanggan" not in tables:
            cursor.execute(_create_table_sql("pelanggan", database_columns))
            logger.info("Created pelanggan with %d workbook columns.", len(database_columns))
        else:
            existing_columns = set(_table_columns(cursor, "pelanggan"))
            if "id" not in existing_columns:
                raise RuntimeError(
                    "Tabel pelanggan tidak memiliki kolom id; migrasi dihentikan "
                    "agar data lama tidak tertimpa."
                )
            field_types = {
                column: sql_type for _, column, sql_type in EXCEL_FIELDS
            }
            field_types.update(DATABASE_FIELD_TYPES)
            for column in database_columns:
                if column not in existing_columns:
                    cursor.execute(
                        "ALTER TABLE `pelanggan` "
                        f"ADD COLUMN {_quote_identifier(column)} "
                        f"{field_types.get(column, 'TEXT')} NULL"
                    )

        cursor.execute(
            "SHOW INDEX FROM `pelanggan` "
            "WHERE `Key_name` = 'idx_pelanggan_ncli'"
        )
        if cursor.fetchone() is None:
            cursor.execute(
                "CREATE INDEX `idx_pelanggan_ncli` "
                "ON `pelanggan` (`NCLI`(64))"
            )

        limiter_columns = list(workbook_sheets["limiter"].columns)
        for column in limiter_columns:
            if not re.fullmatch(r"[a-z][a-z0-9_]*", column):
                raise ValueError(
                    f"Judul kolom {column!r} pada sheet Limiter belum sesuai. "
                    "Gunakan huruf kecil, angka, dan garis bawah."
                )
        _ensure_reference_table(
            cursor,
            "limiter",
            {
                column: LIMITER_TYPES.get(column, "TEXT")
                for column in limiter_columns
            },
        )
        _ensure_reference_table(cursor, "tarif", TARIFF_TYPES)
        cursor.execute(
            "CREATE TABLE IF NOT EXISTS `activity_log` ("
            "`id` BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY, "
            "`telegram_user_id` BIGINT NULL, "
            "`telegram_name` VARCHAR(255) NULL, "
            "`telegram_username` VARCHAR(255) NULL, "
            "`action` VARCHAR(64) NOT NULL, "
            "`target_id` BIGINT NULL, "
            "`outcome` ENUM('started', 'success', 'failed', 'denied') NOT NULL, "
            "`created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, "
            "INDEX `idx_activity_user_created` "
            "(`telegram_user_id`, `created_at`), "
            "INDEX `idx_activity_created` (`created_at`)"
            ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 "
            "COLLATE=utf8mb4_unicode_ci"
        )
        cursor.execute(
            "SHOW COLUMNS FROM `activity_log` LIKE 'command_preview'"
        )
        if cursor.fetchone() is None:
            cursor.execute(
                "ALTER TABLE `activity_log` "
                "ADD COLUMN `command_preview` VARCHAR(500) NULL AFTER `action`"
            )
        _ensure_telegram_access_table(cursor, allowed_telegram_user_ids)
        conn.commit()

        cursor.execute(
            "CREATE TABLE IF NOT EXISTS `workbook_migrations` ("
            "`source_checksum` CHAR(64) NOT NULL PRIMARY KEY, "
            "`source_name` VARCHAR(255) NOT NULL, "
            "`imported_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP"
            ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 "
            "COLLATE=utf8mb4_unicode_ci"
        )
        cursor.execute(
            "SELECT 1 FROM `workbook_migrations` WHERE `source_checksum` = %s",
            (source_checksum,),
        )
        if cursor.fetchone() is None:
            imported_customers = _seed_customer_rows(
                cursor, database_frame, database_columns
            )
            imported_references = {}
            for table_name in REFERENCE_TABLES:
                frame = workbook_sheets[table_name]
                imported_references[table_name] = _seed_reference_rows(
                    cursor, table_name, frame, list(frame.columns)
                )
            imported_references["tarif"] = _seed_reference_rows(
                cursor,
                "tarif",
                workbook_sheets["tarif"],
                TARIFF_COLUMNS,
            )
            cursor.execute(
                "INSERT INTO `workbook_migrations` (`source_checksum`, `source_name`) "
                "VALUES (%s, %s)",
                (source_checksum, workbook_path.name),
            )
            conn.commit()
            logger.info(
                "Imported workbook data: %d customer rows and reference rows %s.",
                imported_customers,
                imported_references,
            )
            return {
                "customers": imported_customers,
                "limiter": imported_references["limiter"],
                "tarif": imported_references["tarif"],
                "unchanged": 0,
            }
        else:
            logger.info("Workbook checksum already migrated; skipping data import.")
            return {
                "customers": 0,
                "limiter": 0,
                "tarif": 0,
                "unchanged": 1,
            }
    except Exception:
        conn.rollback()
        raise
    finally:
        if cursor is not None:
            cursor.close()
        conn.close()


@contextmanager
def _connection_cursor(dictionary: bool = False):
    conn = get_connection()
    try:
        cursor = conn.cursor(dictionary=dictionary)
        try:
            yield conn, cursor
        finally:
            cursor.close()
    finally:
        conn.close()


def start_activity(
    telegram_user_id: int | None,
    telegram_name: str | None,
    telegram_username: str | None,
    action: str,
    target_id: int | None = None,
    command_preview: str | None = None,
) -> int:
    """Persist an activity attempt and optional redacted command preview."""
    with _connection_cursor() as (conn, cursor):
        cursor.execute(
            "INSERT INTO `activity_log` "
            "(`telegram_user_id`, `telegram_name`, `telegram_username`, "
            "`action`, `command_preview`, `target_id`, `outcome`) "
            "VALUES (%s, %s, %s, %s, %s, %s, 'started')",
            (
                telegram_user_id,
                telegram_name,
                telegram_username,
                action,
                command_preview,
                target_id,
            ),
        )
        conn.commit()
        return cursor.lastrowid


def complete_activity(
    activity_id: int, outcome: str, target_id: int | None = None
) -> None:
    """Set the outcome for a previously started activity."""
    if outcome not in {"success", "failed"}:
        raise ValueError("Activity outcome must be success or failed.")

    with _connection_cursor() as (conn, cursor):
        cursor.execute(
            "UPDATE `activity_log` "
            "SET `outcome` = %s, `target_id` = COALESCE(%s, `target_id`) "
            "WHERE `id` = %s AND `outcome` = 'started'",
            (outcome, target_id, activity_id),
        )
        if cursor.rowcount != 1:
            raise RuntimeError(
                f"Activity log entry {activity_id} was not in started state."
            )
        conn.commit()


def record_activity(
    telegram_user_id: int | None,
    telegram_name: str | None,
    telegram_username: str | None,
    action: str,
    outcome: str,
    target_id: int | None = None,
    command_preview: str | None = None,
) -> None:
    """Persist activity metadata and an optional redacted command preview."""
    if outcome not in {"success", "failed", "denied"}:
        raise ValueError("Activity outcome must be success, failed, or denied.")

    with _connection_cursor() as (conn, cursor):
        cursor.execute(
            "INSERT INTO `activity_log` "
            "(`telegram_user_id`, `telegram_name`, `telegram_username`, "
            "`action`, `command_preview`, `target_id`, `outcome`) "
            "VALUES (%s, %s, %s, %s, %s, %s, %s)",
            (
                telegram_user_id,
                telegram_name,
                telegram_username,
                action,
                command_preview,
                target_id,
                outcome,
            ),
        )
        conn.commit()


def get_recent_activity(
    limit: int = 20, *, oldest_first: bool = False
) -> list[dict[str, object]]:
    """Return ordered activity metadata without message or customer values."""
    if isinstance(limit, bool) or not isinstance(limit, int) or not 1 <= limit <= 500:
        raise ValueError("Activity limit must be an integer between 1 and 500.")
    if not isinstance(oldest_first, bool):
        raise ValueError("oldest_first must be a boolean.")

    direction = "ASC" if oldest_first else "DESC"
    with _connection_cursor(dictionary=True) as (_, cursor):
        cursor.execute("SET time_zone = '+00:00'")
        cursor.execute(
            "SELECT `id`, `created_at`, `telegram_user_id`, `telegram_name`, "
            "`telegram_username`, `action`, `command_preview`, `target_id`, `outcome` "
            f"FROM `activity_log` ORDER BY `id` {direction} LIMIT %s",
            (limit,),
        )
        return cursor.fetchall()


def get_activity_updates(
    after_id: int,
    pending_ids: set[int],
    limit: int = 500,
) -> list[dict[str, object]]:
    """Return new activities and status updates for in-progress activities."""
    if isinstance(after_id, bool) or not isinstance(after_id, int) or after_id < 0:
        raise ValueError("after_id must be a non-negative integer.")
    if isinstance(limit, bool) or not isinstance(limit, int) or not 1 <= limit <= 500:
        raise ValueError("Activity limit must be an integer between 1 and 500.")
    if any(
        isinstance(activity_id, bool)
        or not isinstance(activity_id, int)
        or activity_id < 1
        for activity_id in pending_ids
    ):
        raise ValueError("pending_ids must contain positive integers.")

    conditions = ["`id` > %s"]
    parameters: list[int] = [after_id]
    if pending_ids:
        ordered_ids = sorted(pending_ids)
        placeholders = ", ".join(["%s"] * len(ordered_ids))
        conditions.append(f"`id` IN ({placeholders})")
        parameters.extend(ordered_ids)

    parameters.append(limit)
    with _connection_cursor(dictionary=True) as (_, cursor):
        cursor.execute("SET time_zone = '+00:00'")
        cursor.execute(
            "SELECT `id`, `created_at`, `telegram_user_id`, `telegram_name`, "
            "`telegram_username`, `action`, `command_preview`, `target_id`, `outcome` "
            "FROM `activity_log` "
            f"WHERE ({' OR '.join(conditions)}) "
            "ORDER BY `id` ASC LIMIT %s",
            tuple(parameters),
        )
        return cursor.fetchall()


def _record_fields(
    arguments: Mapping[str, object], *, validate_numeric: bool
) -> dict[str, object]:
    values = {}
    for parameter, column in FIELD_COLUMNS.items():
        value = arguments.get(parameter)
        if value is None:
            continue
        text = str(value).strip()
        if not text:
            continue

        if validate_numeric and column in INTEGER_COLUMNS | DECIMAL_COLUMNS:
            try:
                number = Decimal(text)
            except InvalidOperation as exc:
                raise ValueError(f"{column} harus berisi angka yang valid.") from exc
            if not number.is_finite():
                raise ValueError(f"{column} harus berisi angka yang valid.")
            if column in INTEGER_COLUMNS:
                if number != number.to_integral_value():
                    raise ValueError(f"{column} harus berupa bilangan bulat.")
                values[column] = int(number)
            else:
                try:
                    rounded = number.quantize(Decimal("0.01"))
                except InvalidOperation as exc:
                    raise ValueError(
                        f"{column} melebihi kapasitas angka yang didukung."
                    ) from exc
                if rounded != number:
                    raise ValueError(f"{column} hanya menerima maksimal 2 angka desimal.")
                values[column] = rounded
        else:
            values[column] = text
    return values


def cari_data(
    kw_ih: str = "",
    asset_status: str = "",
    periode_ps: str = "",
    sto: str = "",
    telda: str = "",
    citem: str = "",
    is_indihome: str = "",
    notel: str = "",
    arpu: str = "",
    addon: str = "",
    addon_price: str = "",
    alamat: str = "",
    bln_tgk: str = "",
    cek_bayar: str = "",
    cek_hssp_copy: str = "",
    loy_program: str = "",
    nama: str = "",
    nama_am: str = "",
    nd_reference: str = "",
    tot_tgk: str = "",
    trems_rev: str = "",
    trems_rev_ref: str = "",
    unit_copy: str = "",
) -> str:
    """Cari data dengan filter parsial dari kolom-kolom pada workbook Excel.

    Kosongkan field yang tidak digunakan. `cek_hssp_copy` merujuk ke kolom
    `CEK_HSSP (copy)` dan `unit_copy` merujuk ke `UNIT (copy)`.
    """
    filters = _record_fields(
        {
            "kw_ih": kw_ih,
            "asset_status": asset_status,
            "periode_ps": periode_ps,
            "sto": sto,
            "telda": telda,
            "citem": citem,
            "is_indihome": is_indihome,
            "notel": notel,
            "arpu": arpu,
            "addon": addon,
            "addon_price": addon_price,
            "alamat": alamat,
            "bln_tgk": bln_tgk,
            "cek_bayar": cek_bayar,
            "cek_hssp_copy": cek_hssp_copy,
            "loy_program": loy_program,
            "nama": nama,
            "nama_am": nama_am,
            "nd_reference": nd_reference,
            "tot_tgk": tot_tgk,
            "trems_rev": trems_rev,
            "trems_rev_ref": trems_rev_ref,
            "unit_copy": unit_copy,
        },
        validate_numeric=False,
    )
    query = "SELECT * FROM `pelanggan`"
    params = []
    if filters:
        clauses = [
            f"CAST({_quote_identifier(column)} AS CHAR) LIKE %s"
            for column in filters
        ]
        query += " WHERE " + " AND ".join(clauses)
        params.extend(f"%{value}%" for value in filters.values())
    query += " ORDER BY `id`"

    with _connection_cursor(dictionary=True) as (_, cursor):
        cursor.execute(query, tuple(params))
        results = cursor.fetchall()
    if not results:
        return "Data tidak ditemukan di database."
    return json.dumps(results, ensure_ascii=False, default=str)


USER_CUSTOMER_COLUMNS = (
    "NCLI",
    "NAMA",
    "NOTEL",
    "ND_REFERENCE",
    "STO",
    "ALAMAT",
    "ASSET_STATUS",
    "PERIODE_PS",
    "CITEM",
    "IS_INDIHOME",
    "ARPU",
    "TREMS_REV",
    "TREMS_REV_REF",
    "CEK_BAYAR",
    "BLN_TGK",
    "TOT_TGK",
    "UNIT (copy)",
    "TELDA",
    "NAMA_AM",
)


def _decimal_or_none(value: object) -> Decimal | None:
    value = _cell_value(value)
    if value is None:
        return None
    try:
        number = Decimal(str(value))
    except InvalidOperation:
        return None
    return number if number.is_finite() else None


def _tariff_condition(customer: Mapping[str, object]) -> str:
    service_type = str(customer.get("IS_INDIHOME") or "").upper()
    return (
        "kolom_s_2p_3p"
        if re.search(r"\b(?:2P|3P)\b", service_type)
        else "kolom_s_kosong"
    )


def _customer_tariff_comparison(
    customer: Mapping[str, object],
    tariffs: list[Mapping[str, object]],
) -> dict[str, object] | None:
    arpu = _decimal_or_none(customer.get("ARPU"))
    if arpu is None:
        return None

    condition = _tariff_condition(customer)
    applicable = [
        tariff
        for tariff in tariffs
        if tariff.get("kondisi") == condition
        and _decimal_or_none(tariff.get("arpu")) is not None
    ]
    if not applicable:
        return None

    package_name = str(customer.get("CITEM") or "").strip().casefold()
    matched = next(
        (
            tariff
            for tariff in applicable
            if package_name
            in {
                str(tariff.get("paket") or "").strip().casefold(),
                str(tariff.get("paket_loy") or "").strip().casefold(),
            }
        ),
        None,
    )
    reference = matched or min(
        applicable,
        key=lambda tariff: abs(arpu - _decimal_or_none(tariff.get("arpu"))),
    )
    reference_arpu = _decimal_or_none(reference.get("arpu"))
    reference_arpu_ppn = _decimal_or_none(reference.get("arpu_ppn"))
    customer_arpu_ppn = (arpu * Decimal("1.11")).quantize(Decimal("0.01"))
    reference_arpu_ppn = (
        reference_arpu_ppn
        if reference_arpu_ppn is not None
        else (reference_arpu * Decimal("1.11")).quantize(Decimal("0.01"))
    )
    recommended = min(
        applicable,
        key=lambda tariff: abs(arpu - _decimal_or_none(tariff.get("arpu"))),
    )
    return {
        "kondisi": condition,
        "tarif_acuan": reference.get("paket"),
        "arpu_tarif": reference_arpu,
        "arpu_ppn_tarif": reference_arpu_ppn,
        "selisih_arpu": arpu - reference_arpu,
        "selisih_arpu_ppn": customer_arpu_ppn - reference_arpu_ppn,
        "rekomendasi_paket": recommended.get("paket"),
        "catatan": (
            "Untuk kondisi 2P/3P, perbandingan mengasumsikan TV tidak digunakan."
            if condition == "kolom_s_2p_3p"
            else None
        ),
    }


def _find_user_customers(search_term: str, *, hssp: bool = False) -> list[dict]:
    term = search_term.strip()
    if not term:
        raise ValueError("Masukkan nama atau nomor pelanggan untuk dicari.")
    phone_term = re.sub(r"[ ()-]", "", term)

    columns = ", ".join(_quote_identifier(column) for column in USER_CUSTOMER_COLUMNS)
    search_columns = (
        ("ND_REFERENCE", "NOTEL")
        if hssp
        else ("NAMA", "NOTEL", "ND_REFERENCE")
    )
    clauses = []
    parameters = []
    for column in search_columns:
        clauses.append(f"CAST({_quote_identifier(column)} AS CHAR) LIKE %s")
        search_value = phone_term if column == "NOTEL" else term
        parameters.append(f"%{search_value}%")
    with _connection_cursor(dictionary=True) as (_, cursor):
        cursor.execute(
            f"SELECT `id`, {columns} FROM `pelanggan` "
            f"WHERE {' OR '.join(clauses)} ORDER BY `id`",
            tuple(parameters),
        )
        return cursor.fetchall()


def _read_tariffs() -> list[dict]:
    with _connection_cursor(dictionary=True) as (_, cursor):
        cursor.execute(
            "SELECT `kondisi`, `paket`, `paket_loy`, `arpu`, `arpu_ppn` "
            "FROM `tarif` ORDER BY `id`"
        )
        return cursor.fetchall()


def _user_customer_summary(customer: Mapping[str, object]) -> dict[str, object]:
    summary = dict(customer)
    arpu = _decimal_or_none(customer.get("ARPU"))
    revenue = _decimal_or_none(customer.get("TREMS_REV"))
    revenue_reference = _decimal_or_none(customer.get("TREMS_REV_REF"))
    if arpu is not None:
        summary["ARPU_PPN"] = (arpu * Decimal("1.11")).quantize(
            Decimal("0.01")
        )
    if revenue is not None or revenue_reference is not None:
        summary["TARIF_KOMPONEN"] = (revenue or Decimal(0)) + (
            revenue_reference or Decimal(0)
        )
    return summary


def cari_pelanggan_user_biasa(search_term: str) -> str:
    """Cari pelanggan Telegram berdasarkan nama, nomor telepon, atau ND."""
    customers = _find_user_customers(search_term)
    if not customers:
        return "Data pelanggan tidak ditemukan."
    return json.dumps(
        {"hasil": [_user_customer_summary(customer) for customer in customers]},
        ensure_ascii=False,
        default=str,
    )


def cari_hssp_user_biasa(customer_number: str) -> str:
    """Cari pelanggan berdasarkan ND atau telepon dan bandingkan tarif HSSP."""
    customers = _find_user_customers(customer_number, hssp=True)
    if not customers:
        return "Data pelanggan dengan nomor tersebut tidak ditemukan."
    tariffs = _read_tariffs()
    results = []
    for customer in customers:
        comparison = _customer_tariff_comparison(customer, tariffs)
        if comparison is not None:
            comparison.pop("rekomendasi_paket", None)
        results.append(
            {
                "pelanggan": _user_customer_summary(customer),
                "perbandingan_tarif": comparison,
            }
        )
    return json.dumps({"hasil": results}, ensure_ascii=False, default=str)


def tambah_data(
    kw_ih: str = "",
    asset_status: str = "",
    periode_ps: str = "",
    sto: str = "",
    telda: str = "",
    citem: str = "",
    is_indihome: str = "",
    notel: str = "",
    arpu: str = "",
    addon: str = "",
    addon_price: str = "",
    alamat: str = "",
    bln_tgk: str = "",
    cek_bayar: str = "",
    cek_hssp_copy: str = "",
    loy_program: str = "",
    nama: str = "",
    nama_am: str = "",
    nd_reference: str = "",
    tot_tgk: str = "",
    trems_rev: str = "",
    trems_rev_ref: str = "",
    unit_copy: str = "",
) -> str:
    """Tambah baris dengan kolom Excel yang diketahui; field kosong disimpan NULL."""
    values = _record_fields(
        {
            "kw_ih": kw_ih,
            "asset_status": asset_status,
            "periode_ps": periode_ps,
            "sto": sto,
            "telda": telda,
            "citem": citem,
            "is_indihome": is_indihome,
            "notel": notel,
            "arpu": arpu,
            "addon": addon,
            "addon_price": addon_price,
            "alamat": alamat,
            "bln_tgk": bln_tgk,
            "cek_bayar": cek_bayar,
            "cek_hssp_copy": cek_hssp_copy,
            "loy_program": loy_program,
            "nama": nama,
            "nama_am": nama_am,
            "nd_reference": nd_reference,
            "tot_tgk": tot_tgk,
            "trems_rev": trems_rev,
            "trems_rev_ref": trems_rev_ref,
            "unit_copy": unit_copy,
        },
        validate_numeric=True,
    )
    if not values:
        return "Data tidak ditambahkan karena semua field Excel kosong."

    columns = list(values)
    query = (
        "INSERT INTO `pelanggan` ("
        + ", ".join(_quote_identifier(column) for column in columns)
        + ") VALUES ("
        + ", ".join(["%s"] * len(columns))
        + ")"
    )
    with _connection_cursor() as (conn, cursor):
        cursor.execute(query, tuple(values.values()))
        conn.commit()
        new_id = cursor.lastrowid
    record_name = values.get("NAMA", "-")
    return f"Berhasil menambahkan baris ID {new_id} (NAMA: {record_name})."


def update_data(
    id_pelanggan: int,
    kw_ih: str = "",
    asset_status: str = "",
    periode_ps: str = "",
    sto: str = "",
    telda: str = "",
    citem: str = "",
    is_indihome: str = "",
    notel: str = "",
    arpu: str = "",
    addon: str = "",
    addon_price: str = "",
    alamat: str = "",
    bln_tgk: str = "",
    cek_bayar: str = "",
    cek_hssp_copy: str = "",
    loy_program: str = "",
    nama: str = "",
    nama_am: str = "",
    nd_reference: str = "",
    tot_tgk: str = "",
    trems_rev: str = "",
    trems_rev_ref: str = "",
    unit_copy: str = "",
) -> str:
    """Ubah hanya field Excel yang diisi pada ID baris yang diberikan."""
    values = _record_fields(
        {
            "kw_ih": kw_ih,
            "asset_status": asset_status,
            "periode_ps": periode_ps,
            "sto": sto,
            "telda": telda,
            "citem": citem,
            "is_indihome": is_indihome,
            "notel": notel,
            "arpu": arpu,
            "addon": addon,
            "addon_price": addon_price,
            "alamat": alamat,
            "bln_tgk": bln_tgk,
            "cek_bayar": cek_bayar,
            "cek_hssp_copy": cek_hssp_copy,
            "loy_program": loy_program,
            "nama": nama,
            "nama_am": nama_am,
            "nd_reference": nd_reference,
            "tot_tgk": tot_tgk,
            "trems_rev": trems_rev,
            "trems_rev_ref": trems_rev_ref,
            "unit_copy": unit_copy,
        },
        validate_numeric=True,
    )
    if not values:
        return "Tidak ada data yang diubah karena semua field Excel kosong."

    assignments = ", ".join(
        f"{_quote_identifier(column)} = %s" for column in values
    )
    params = [*values.values(), id_pelanggan]
    with _connection_cursor() as (conn, cursor):
        cursor.execute("SELECT 1 FROM `pelanggan` WHERE `id` = %s", (id_pelanggan,))
        if cursor.fetchone() is None:
            return f"Gagal update: ID {id_pelanggan} tidak ditemukan."
        cursor.execute(
            f"UPDATE `pelanggan` SET {assignments} WHERE `id` = %s",
            tuple(params),
        )
        conn.commit()
    return f"Data ID {id_pelanggan} berhasil diperbarui."


def hapus_data(id_pelanggan: int) -> str:
    """Menghapus satu baris berdasarkan ID; minta konfirmasi sebelum memanggil."""
    with _connection_cursor() as (conn, cursor):
        cursor.execute("DELETE FROM `pelanggan` WHERE `id` = %s", (id_pelanggan,))
        affected = cursor.rowcount
        conn.commit()

    if affected == 0:
        return f"Gagal menghapus: ID {id_pelanggan} tidak ditemukan."
    return f"Baris dengan ID {id_pelanggan} berhasil dihapus permanen."


def export_ke_excel() -> str:
    """Mengekspor seluruh data Excel-shaped di tabel pelanggan ke file .xlsx."""
    file_path = "laporan_pelanggan.xlsx"
    conn = get_connection()
    try:
        df = pd.read_sql("SELECT * FROM `pelanggan` ORDER BY `id`", conn)
        df.to_excel(file_path, index=False)
        return f"Berhasil mengekspor {len(df)} baris data ke file {file_path}."
    finally:
        conn.close()


def import_excel_file(file_path: str) -> dict[str, int]:
    """Import legacy Excel rows by ID and new workbook rows by NCLI."""
    with pd.ExcelFile(file_path, engine="openpyxl") as workbook:
        sheet_names = workbook.sheet_names
    data_sheet = "database" if "database" in sheet_names else 0
    frame = pd.read_excel(
        file_path, sheet_name=data_sheet, dtype=object, engine="openpyxl"
    )
    if len(frame.index) > EXCEL_IMPORT_MAX_ROWS:
        raise ValueError(
            f"File melebihi batas {EXCEL_IMPORT_MAX_ROWS:,} baris."
        )

    canonical_columns = [
        str(column).strip()
        for column in pd.read_excel(
            WORKBOOK_PATH,
            sheet_name="database",
            nrows=0,
            dtype=object,
            engine="openpyxl",
        ).columns
    ]
    if len({column.casefold() for column in canonical_columns}) != len(canonical_columns):
        raise ValueError("Header workbook sumber memiliki kolom duplikat.")
    legacy_columns = [column for _, column, _ in EXCEL_FIELDS]
    normalized_columns = {column.casefold(): column for column in canonical_columns}
    headers = [
        str(header).strip().casefold() if header is not None else ""
        for header in frame.columns
    ]
    if len(set(headers)) != len(headers):
        raise ValueError("Header Excel duplikat; setiap kolom harus unik.")

    allowed_headers = set(normalized_columns) | {"id"}
    unknown_headers = [header for header in headers if header not in allowed_headers]
    provided_columns = {header for header in headers if header != "id"}
    if set(normalized_columns).issubset(provided_columns):
        required_columns = set(normalized_columns)
    else:
        legacy_headers = {column.casefold() for column in legacy_columns}
        required_columns = legacy_headers
    missing_headers = sorted(required_columns - provided_columns)
    if unknown_headers or missing_headers:
        details = []
        if missing_headers:
            missing = ", ".join(
                normalized_columns.get(name, name) for name in missing_headers
            )
            details.append(f"kolom wajib tidak ada: {missing}")
        if unknown_headers:
            unknown = ", ".join(header or "(kosong)" for header in unknown_headers)
            details.append(f"kolom tidak dikenal: {unknown}")
        raise ValueError("Header Excel tidak sesuai; " + "; ".join(details) + ".")

    frame.columns = [
        "id" if header == "id" else normalized_columns[header]
        for header in headers
    ]
    has_id_column = "id" in frame.columns
    column_names = [
        column for column in frame.columns if column != "id"
    ]
    import_columns = (["id"] if has_id_column else []) + column_names
    frame = frame[import_columns].astype(object)
    frame = frame.map(_cell_value)

    parameter_by_column = {
        column: parameter
        for parameter, column, _ in EXCEL_FIELDS
    }
    validated_rows = []
    seen_ids: set[int] = set()
    seen_ncli: set[str] = set()
    for row_index, row in enumerate(frame.to_dict(orient="records"), start=2):
        if has_id_column:
            raw_id = row["id"] if "id" in row else None
            row_id = None
            if raw_id is not None:
                try:
                    id_number = Decimal(str(raw_id).strip())
                    if (
                        not id_number.is_finite()
                        or id_number != id_number.to_integral_value()
                        or id_number <= 0
                    ):
                        raise InvalidOperation
                    row_id = int(id_number)
                except (InvalidOperation, ValueError):
                    raise ValueError(
                        f"ID pada baris Excel {row_index} harus berupa bilangan bulat positif."
                    )
                if row_id in seen_ids:
                    raise ValueError(
                        f"ID {row_id} duplikat pada workbook pada baris {row_index}."
                    )
                seen_ids.add(row_id)
        else:
            row_id = None

        row_values = {column: _cell_value(row.get(column)) for column in column_names}
        ncli = _key_value(row_values.get("NCLI"))
        if not has_id_column and "NCLI" in row_values and ncli is None:
            raise ValueError(
                f"NCLI wajib terisi pada baris Excel {row_index}."
            )
        if not has_id_column and ncli is not None:
            if ncli in seen_ncli:
                raise ValueError(
                    f"NCLI duplikat pada workbook pada baris {row_index}."
                )
            seen_ncli.add(ncli)
        arguments = {
            parameter_by_column[column]: row_values[column]
            for column in column_names
            if column in parameter_by_column
        }
        values = {
            column: value
            for column, value in row_values.items()
            if value is not None
        }
        values.update(_record_fields(arguments, validate_numeric=True))
        if row_id is not None or values:
            validated_rows.append((row_id, ncli, values))

    if not validated_rows:
        raise ValueError("Tidak ada baris berisi data untuk diimpor.")

    conn = get_connection()
    cursor = None
    try:
        cursor = conn.cursor()

        if has_id_column:
            update_ids = [
                row_id
                for row_id, _, _ in validated_rows
                if row_id is not None
            ]
            existing_ids: set[int] = set()
            if update_ids:
                placeholders = ", ".join(["%s"] * len(update_ids))
                cursor.execute(
                    f"SELECT `id` FROM `pelanggan` WHERE `id` IN ({placeholders})",
                    tuple(update_ids),
                )
                existing_ids = {int(row[0]) for row in cursor.fetchall()}

        updated_rows = 0
        inserted_rows = 0
        for row_id, ncli, values in validated_rows:
            if row_id is not None:
                if row_id not in existing_ids:
                    insert_with_id_columns = ["id", *values]
                    insert_with_id_query = (
                        "INSERT INTO `pelanggan` ("
                        + ", ".join(
                            _quote_identifier(column)
                            for column in insert_with_id_columns
                        )
                        + ") VALUES ("
                        + ", ".join(["%s"] * len(insert_with_id_columns))
                        + ")"
                    )
                    cursor.execute(
                        insert_with_id_query,
                        tuple([row_id, *values.values()]),
                    )
                    inserted_rows += 1
                    continue
                if not values:
                    continue
                assignments = ", ".join(
                    f"{_quote_identifier(column)} = %s" for column in values
                )
                cursor.execute(
                    f"UPDATE `pelanggan` SET {assignments} WHERE `id` = %s",
                    tuple([*values.values(), row_id]),
                )
                updated_rows += 1
                continue

            if ncli is not None:
                cursor.execute(
                    "SELECT `id` FROM `pelanggan` WHERE `NCLI` = %s "
                    "ORDER BY `id` LIMIT 1",
                    (ncli,),
                )
                existing = cursor.fetchone()
                if existing is not None:
                    assignments = ", ".join(
                        f"{_quote_identifier(column)} = %s" for column in values
                    )
                    cursor.execute(
                        f"UPDATE `pelanggan` SET {assignments} WHERE `id` = %s",
                        tuple([*values.values(), existing[0]]),
                    )
                    updated_rows += 1
                    continue

            if not values:
                continue
            insert_columns = list(values)
            insert_query = (
                "INSERT INTO `pelanggan` ("
                + ", ".join(
                    _quote_identifier(column) for column in insert_columns
                )
                + ") VALUES ("
                + ", ".join(["%s"] * len(insert_columns))
                + ")"
            )
            cursor.execute(
                insert_query,
                tuple(values[column] for column in insert_columns),
            )
            inserted_rows += 1

        conn.commit()
        return {
            "inserted": inserted_rows,
            "updated": updated_rows,
        }
    except Exception:
        conn.rollback()
        raise
    finally:
        if cursor is not None:
            cursor.close()
        conn.close()
