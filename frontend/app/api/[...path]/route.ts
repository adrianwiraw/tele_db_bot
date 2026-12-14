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
    return json({ ok: false, error: "Login admin diperlukan." }, 401);
  }
  try {
    const pool = getPool();
    const action = request.nextUrl.searchParams.get("action");
    if (action === "health") {
      await pool.query("SELECT 1");
      return json({ ok: true, database: "connected" });
    }
    if (action === "logs") {
      const limit = Math.min(
        Math.max(Number(request.nextUrl.searchParams.get("limit") || 30), 1),
        100,
      );
      const [rows] = await pool.query<CustomerRow[]>(
        "SELECT `id`, `telegram_user_id`, `telegram_name`, `telegram_username`, " +
          "`action`, `target_id`, `outcome`, `created_at` " +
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
    return json({ ok: false, error: "Endpoint tidak ditemukan." }, 404);
  } catch {
    return json({ ok: false, error: "Database tidak tersedia." }, 503);
  }
}

export async function POST(request: NextRequest) {
  if (!isAuthenticated(request)) {
    return json({ ok: false, error: "Login admin diperlukan." }, 401);
  }
  try {
    const action = request.nextUrl.searchParams.get("action");
    const body = await readJson(request);
    const pool = getPool();

    if (action === "delete") {
      const id = Number(body.id);
      if (!Number.isInteger(id) || id <= 0) {
        return json({ ok: false, error: "ID tidak valid." }, 400);
      }
      const [result] = await pool.execute(
        "DELETE FROM `pelanggan` WHERE `id` = ?",
        [id],
      ) as [DatabaseResult, unknown];
      if (result.affectedRows === 0) {
        return json({ ok: false, error: "Data tidak ditemukan." }, 404);
      }
      await recordActivity("web_delete", "success", id);
      return json({ ok: true, message: "Data berhasil dihapus.", id });
    }

    if (action === "save") {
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

      const id = body.id === undefined ? 0 : Number(body.id);
      if (Number.isInteger(id) && id > 0) {
        const assignments = Object.keys(values).map(
          (column) => `${quoteIdentifier(column)} = ?`,
        );
        const [result] = await pool.query(
          `UPDATE ` + "`pelanggan`" + ` SET ${assignments.join(", ")} WHERE ` + "`id`" + ` = ?`,
          [...Object.values(values), id],
        ) as [DatabaseResult, unknown];
        if (result.affectedRows === 0) {
          return json({ ok: false, error: "Data tidak ditemukan." }, 404);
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

    return json({ ok: false, error: "Endpoint tidak ditemukan." }, 404);
  } catch {
    return json({ ok: false, error: "Operasi database gagal." }, 500);
  }
}
