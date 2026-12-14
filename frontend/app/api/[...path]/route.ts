import { NextRequest, NextResponse } from "next/server";
import {
  CustomerRow,
  DatabaseResult,
  getPool,
  quoteIdentifier,
} from "../../../lib/database";
import { isAuthenticated } from "../../../lib/admin-auth";

export const runtime = "nodejs";

const fieldMap: Record<string, string> = {
  kw_ih: "KW_IH",
  asset_status: "ASSET_STATUS",
  periode_ps: "PERIODE_PS",
  sto: "STO",
  telda: "TELDA",
  citem: "CITEM",
  is_indihome: "IS_INDIHOME",
  notel: "NOTEL",
  arpu: "ARPU",
  addon: "ADDON",
  addon_price: "ADDON_PRICE",
  alamat: "ALAMAT",
  bln_tgk: "BLN_TGK",
  cek_bayar: "CEK_BAYAR",
  cek_hssp_copy: "CEK_HSSP (copy)",
  loy_program: "LOY_PROGRAM",
  nama: "NAMA",
  nama_am: "NAMA_AM",
  nd_reference: "ND_REFERENCE",
  tot_tgk: "TOT_TGK",
  trems_rev: "TREMS_REV",
  trems_rev_ref: "TREMS_REV_REF",
  unit_copy: "UNIT (copy)",
};

const searchableColumns = Object.values(fieldMap);
const stringLimits: Record<string, number> = {
  ASSET_STATUS: 255,
  PERIODE_PS: 6,
  STO: 255,
  TELDA: 255,
  CITEM: 255,
  IS_INDIHOME: 255,
  NOTEL: 50,
  ADDON: 16_000,
  ALAMAT: 16_000,
  CEK_BAYAR: 255,
  "CEK_HSSP (copy)": 255,
  LOY_PROGRAM: 255,
  NAMA: 255,
  NAMA_AM: 255,
  ND_REFERENCE: 255,
  "UNIT (copy)": 255,
};
const namePattern = /^[A-Za-zÀ-ÿ][A-Za-zÀ-ÿ0-9 .,'&()/-]{1,254}$/;
const phonePattern = /^(?:08\d{8,11}|\+62\d{9,13})$/;
const legacyPhonePattern = /^14\d{9}$/;
const statuses = new Set(["Active", "Suspended", "Inactive"]);
const paymentStatuses = new Set(["BAYAR_OK", "BAYAR NOK"]);

function json(payload: unknown, status = 200) {
  return NextResponse.json(payload, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

async function recordActivity(
  action: string,
  outcome: "success" | "failed",
  targetId?: number,
) {
  const pool = getPool();
  await pool.execute(
    "INSERT INTO `activity_log` " +
      "(`telegram_user_id`, `telegram_name`, `telegram_username`, `action`, `target_id`, `outcome`) " +
      "VALUES (NULL, NULL, NULL, ?, ?, ?)",
    [action, targetId ?? null, outcome],
  );
}

async function readJson(request: NextRequest): Promise<Record<string, unknown>> {
  const body = await request.json().catch(() => ({}));
  return body && typeof body === "object"
    ? body as Record<string, unknown>
    : {};
}

export async function GET(request: NextRequest) {
  if (!isAuthenticated(request)) {
    return json({ ok: false, error: "Silakan masuk sebagai admin terlebih dahulu." }, 401);
  }
  try {
    const pool = getPool();
    const action = request.nextUrl.searchParams.get("action");
    if (action === "health") {
      await pool.query("SELECT 1");
      return json({ ok: true, database: "connected" });
    }
    if (action === "logs") {
      const requestedLimit = Number(request.nextUrl.searchParams.get("limit") || 100);
      const limit = Number.isFinite(requestedLimit)
        ? Math.min(Math.max(Math.trunc(requestedLimit), 1), 100)
        : 100;
      const [rows] = await pool.query<CustomerRow[]>(
        "SELECT `id`, `telegram_user_id`, `telegram_name`, `telegram_username`, " +
          "`action`, `command_preview`, `target_id`, `outcome`, `created_at` " +
          "FROM `activity_log` ORDER BY `id` DESC LIMIT ?",
        [limit],
      );
      return json({ ok: true, data: rows });
    }
    if (action === "data") {
      const search = (request.nextUrl.searchParams.get("search") || "").trim();
      const values: string[] = [];
      let sql = "SELECT * FROM `pelanggan`";
      if (search) {
        const clauses = searchableColumns.map((column) => {
          values.push(`%${search}%`);
          return `CAST(${quoteIdentifier(column)} AS CHAR) LIKE ?`;
        });
        sql += ` WHERE ${clauses.join(" OR ")}`;
      }
      sql += " ORDER BY `id` DESC";
      const [rows] = await pool.query<CustomerRow[]>(sql, values);
      return json({ ok: true, data: rows });
    }
    return json({ ok: false, error: "Layanan yang diminta tidak ditemukan." }, 404);
  } catch {
    return json({ ok: false, error: "Data pelanggan belum dapat dimuat." }, 503);
  }
}

export async function POST(request: NextRequest) {
  if (!isAuthenticated(request)) {
    return json({ ok: false, error: "Silakan masuk sebagai admin terlebih dahulu." }, 401);
  }
  try {
    const action = request.nextUrl.searchParams.get("action");
    const body = await readJson(request);
    const pool = getPool();

    if (action === "delete") {
      const id = Number(body.id);
      if (!Number.isInteger(id) || id <= 0) {
        return json({ ok: false, error: "Nomor pelanggan tidak valid." }, 400);
      }
      const [result] = await pool.execute(
        "DELETE FROM `pelanggan` WHERE `id` = ?",
        [id],
      ) as [DatabaseResult, unknown];
      if (result.affectedRows === 0) {
        return json({ ok: false, error: "Pelanggan tidak ditemukan." }, 404);
      }
      await recordActivity("web_delete", "success", id);
      return json({ ok: true, message: "Data berhasil dihapus.", id });
    }

    if (action === "save") {
      const id = body.id === undefined ? 0 : Number(body.id);
      if (body.id !== undefined && (!Number.isInteger(id) || id <= 0)) {
        return json({ ok: false, error: "Nomor pelanggan tidak valid." }, 400);
      }

      const values: Record<string, unknown> = {};
      for (const [key, column] of Object.entries(fieldMap)) {
        if (!Object.prototype.hasOwnProperty.call(body, key)) continue;
        const value = body[key];
        if (value === null || value === undefined || value === "") continue;
        values[column] = typeof value === "string" ? value.trim() : value;
      }
      if (Object.keys(values).length === 0) {
        return json({ ok: false, error: "Tidak ada data yang dikirim." }, 400);
      }

      if (id === 0 && (!values.NAMA || !values.NOTEL)) {
        return json({ ok: false, error: "Nama pelanggan dan nomor telepon wajib diisi." }, 400);
      }
      if (values.NAMA !== undefined && (typeof values.NAMA !== "string" || !namePattern.test(values.NAMA))) {
        return json({ ok: false, error: "Nama pelanggan harus 2–255 karakter dan hanya berisi nama yang valid." }, 400);
      }
      if (values.NAMA_AM !== undefined && values.NAMA_AM !== "" && (typeof values.NAMA_AM !== "string" || !namePattern.test(values.NAMA_AM))) {
        return json({ ok: false, error: "Nama pengelola harus 2–255 karakter dan hanya berisi nama yang valid." }, 400);
      }
      if (values.NOTEL !== undefined) {
        if (typeof values.NOTEL !== "string" || !phonePattern.test(values.NOTEL)) {
          let isUnchangedLegacyPhone = false;
          if (id > 0 && typeof values.NOTEL === "string" && legacyPhonePattern.test(values.NOTEL)) {
            const [existingRows] = await pool.query<CustomerRow[]>(
              "SELECT `NOTEL` FROM `pelanggan` WHERE `id` = ?",
              [id],
            );
            isUnchangedLegacyPhone = String(existingRows[0]?.NOTEL ?? "") === values.NOTEL;
          }
          if (!isUnchangedLegacyPhone) {
            return json({ ok: false, error: "Nomor telepon harus diawali 08 atau +62 dengan panjang digit yang valid." }, 400);
          }
        }
      }
      for (const column of ["KW_IH", "BLN_TGK"]) {
        const value = values[column];
        if (value !== undefined && (!/^\d{1,10}$/.test(String(value)) || Number(value) > 2_147_483_647)) {
          return json({ ok: false, error: "Kode wilayah dan bulan tagihan harus berupa bilangan bulat yang valid." }, 400);
        }
      }
      for (const column of ["ARPU", "ADDON_PRICE", "TOT_TGK", "TREMS_REV", "TREMS_REV_REF"]) {
        if (values[column] !== undefined && !/^\d{1,16}(?:\.\d{1,2})?$/.test(String(values[column]))) {
          return json({ ok: false, error: "Nilai tagihan dan pendapatan harus angka positif dengan maksimal 2 angka desimal." }, 400);
        }
      }
      if (values.ASSET_STATUS !== undefined && !statuses.has(String(values.ASSET_STATUS))) {
        return json({ ok: false, error: "Pilih status layanan yang tersedia." }, 400);
      }
      if (values["CEK_BAYAR"] !== undefined && !paymentStatuses.has(String(values["CEK_BAYAR"]))) {
        return json({ ok: false, error: "Pilih status pembayaran yang tersedia." }, 400);
      }
      if (values.CITEM !== undefined && values.CITEM !== "" && !/^[A-Za-z0-9][A-Za-z0-9_-]{0,254}$/.test(String(values.CITEM))) {
        return json({ ok: false, error: "Kode paket hanya boleh berisi huruf, angka, garis bawah, dan tanda hubung." }, 400);
      }
      if (values.STO !== undefined && values.STO !== "" && !/^[A-Za-z0-9][A-Za-z0-9 .,'()/&_-]{0,254}$/.test(String(values.STO))) {
        return json({ ok: false, error: "Lokasi layanan berisi karakter yang tidak valid." }, 400);
      }
      if (values.TELDA !== undefined && values.TELDA !== "" && !/^[A-Za-zÀ-ÿ0-9][A-Za-zÀ-ÿ0-9 .,'()/&-]{0,254}$/.test(String(values.TELDA))) {
        return json({ ok: false, error: "Wilayah berisi karakter yang tidak valid." }, 400);
      }
      for (const [column, limit] of Object.entries(stringLimits)) {
        const value = values[column];
        if (typeof value === "string" && value.length > limit) {
          return json({ ok: false, error: `Kolom ${column} maksimal ${limit} karakter.` }, 400);
        }
      }

      if (Number.isInteger(id) && id > 0) {
        const assignments = Object.keys(values).map(
          (column) => `${quoteIdentifier(column)} = ?`,
        );
        const [result] = await pool.query(
          `UPDATE ` + "`pelanggan`" + ` SET ${assignments.join(", ")} WHERE ` + "`id`" + ` = ?`,
          [...Object.values(values), id],
        ) as [DatabaseResult, unknown];
        if (result.affectedRows === 0) {
          return json({ ok: false, error: "Pelanggan tidak ditemukan." }, 404);
        }
        await recordActivity("web_update", "success", id);
        return json({ ok: true, message: "Data berhasil diperbarui.", id });
      }

      const columns = Object.keys(values);
      const [result] = await pool.query(
        "INSERT INTO `pelanggan` (" +
          columns.map(quoteIdentifier).join(", ") +
          ") VALUES (" +
          columns.map(() => "?").join(", ") +
          ")",
        Object.values(values),
      ) as [DatabaseResult, unknown];
      await recordActivity("web_create", "success", result.insertId);
      return json({
        ok: true,
        message: "Data berhasil ditambahkan.",
        id: result.insertId,
      }, 201);
    }

    return json({ ok: false, error: "Layanan yang diminta tidak ditemukan." }, 404);
  } catch {
    return json({ ok: false, error: "Perubahan pelanggan belum berhasil." }, 500);
  }
}
