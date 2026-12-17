import { NextRequest, NextResponse } from "next/server";
import {
  CustomerRow,
  DatabaseResult,
  getPool,
  quoteIdentifier,
} from "../../../lib/database";
import { isAuthenticated } from "../../../lib/admin-auth";

export const runtime = "nodejs";

const maxWorkbookUploadBytes = 50 * 1024 * 1024;
const maxMultipartOverheadBytes = 1024 * 1024;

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

const referenceTables = new Set([
  "limiter",
  "tarif",
]);
const referencePageSize = 50;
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
const adminCustomerColumns = [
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
] as const;

type Tariff = {
  kondisi: string;
  paket: string;
  paket_loy: string | null;
  arpu: unknown;
  arpu_ppn: unknown;
};

function numericValue(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function normalizePhoneNumber(value: string): string {
  return value.replace(/[ ()-]/g, "");
}

function tariffComparison(customer: CustomerRow, tariffs: Tariff[]) {
  const arpu = numericValue(customer.ARPU);
  if (arpu === null) return null;
  const serviceType = String(customer.IS_INDIHOME || "");
  const condition = /(?:^|\W)(?:2P|3P)(?:\W|$)/i.test(serviceType)
    ? "kolom_s_2p_3p"
    : "kolom_s_kosong";
  const applicable = tariffs.filter(
    (tariff) => tariff.kondisi === condition && numericValue(tariff.arpu) !== null,
  );
  if (applicable.length === 0) return null;
  const packageName = String(customer.CITEM || "").trim().toLowerCase();
  const reference =
    applicable.find(
      (tariff) =>
        packageName !== "" &&
        [tariff.paket, tariff.paket_loy]
          .filter(Boolean)
          .some((name) => String(name).trim().toLowerCase() === packageName),
    ) ||
    applicable.reduce((closest, tariff) =>
      Math.abs(arpu - Number(tariff.arpu)) < Math.abs(arpu - Number(closest.arpu))
        ? tariff
        : closest,
    );
  const recommended = applicable.reduce((closest, tariff) =>
    Math.abs(arpu - Number(tariff.arpu)) < Math.abs(arpu - Number(closest.arpu))
      ? tariff
      : closest,
  );
  const referenceArpu = Number(reference.arpu);
  const customerArpuWithTax = Math.round(arpu * 1.11 * 100) / 100;
  const referenceArpuWithTax =
    numericValue(reference.arpu_ppn) ?? Math.round(referenceArpu * 1.11 * 100) / 100;
  return {
    condition,
    referencePackage: reference.paket,
    referenceArpu,
    referenceArpuWithTax,
    difference: Math.round((arpu - referenceArpu) * 100) / 100,
    differenceWithTax:
      Math.round((customerArpuWithTax - referenceArpuWithTax) * 100) / 100,
    recommendedPackage: recommended.paket,
    note:
      condition === "kolom_s_2p_3p"
        ? "Selisih 2P/3P dengan asumsi TV tidak digunakan."
        : null,
  };
}

function csvCell(value: unknown): string {
  let text = value === null || value === undefined ? "" : String(value);
  if (/^[=+\-@]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

function csvResponse(
  filename: string,
  rows: Array<Record<string, unknown>>,
  emptyColumns: readonly string[] = [],
) {
  const columns = rows.length > 0 ? Object.keys(rows[0]) : [...emptyColumns];
  const contents = [
    columns.map(csvCell).join(","),
    ...rows.map((row) => columns.map((column) => csvCell(row[column])).join(",")),
  ].join("\r\n");
  return new NextResponse(`\uFEFF${contents}`, {
    headers: {
      "Cache-Control": "no-store",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Content-Type": "text/csv; charset=utf-8",
    },
  });
}

function json(payload: unknown, status = 200) {
  return NextResponse.json(payload, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

async function proxyToDockerBackend(request: NextRequest): Promise<NextResponse | null> {
  const configuredUrl = process.env.BACKEND_API_URL?.trim();
  if (!configuredUrl) return null;
  const basicAuth =
    process.env.BACKEND_API_BASIC_AUTH?.trim() ||
    process.env.NGROK_BASIC_AUTH?.trim();
  const authSeparator = basicAuth?.indexOf(":") ?? -1;
  if (!basicAuth || authSeparator < 1 || authSeparator === basicAuth.length - 1) {
    console.error("Docker backend proxy authentication is not configured.");
    return json({ ok: false, error: "Autentikasi backend belum dikonfigurasi." }, 503);
  }

  let target: URL;
  try {
    const backendUrl = new URL(configuredUrl);
    if (
      (backendUrl.protocol !== "https:" && backendUrl.protocol !== "http:") ||
      backendUrl.username ||
      backendUrl.password ||
      backendUrl.pathname !== "/" ||
      backendUrl.search ||
      backendUrl.hash ||
      (process.env.VERCEL === "1" && backendUrl.protocol !== "https:")
    ) {
      throw new Error("Invalid backend URL");
    }
    target = new URL(
      `${request.nextUrl.pathname}${request.nextUrl.search}`,
      `${backendUrl.origin}/`,
    );
  } catch {
    console.error("Docker backend proxy URL is invalid.");
    return json({ ok: false, error: "Koneksi backend belum dikonfigurasi dengan benar." }, 503);
  }

  const headers = new Headers();
  for (const name of ["accept", "content-type", "cookie"]) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  headers.set(
    "authorization",
    `Basic ${Buffer.from(basicAuth).toString("base64")}`,
  );
  headers.set("ngrok-skip-browser-warning", "true");

  try {
    const response = await fetch(target, {
      method: request.method,
      headers,
      body: request.method === "GET" ? undefined : await request.arrayBuffer(),
      cache: "no-store",
      redirect: "manual",
    });
    const responseHeaders = new Headers();
    for (const name of ["cache-control", "content-disposition", "content-type"]) {
      const value = response.headers.get(name);
      if (value) responseHeaders.set(name, value);
    }
    return new NextResponse(response.body, {
      status: response.status,
      headers: responseHeaders,
    });
  } catch (caught) {
    console.error(
      "Docker backend request failed.",
      caught instanceof Error ? caught.name : "UnknownError",
    );
    return json({ ok: false, error: "Backend Docker belum dapat dijangkau." }, 503);
  }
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

async function loadTariffs(pool: ReturnType<typeof getPool>): Promise<Tariff[]> {
  const [rows] = await pool.query<CustomerRow[]>(
    "SELECT `kondisi`, `paket`, `paket_loy`, `arpu`, `arpu_ppn` " +
      "FROM `tarif` ORDER BY `id`",
  );
  return rows.map((row) => ({
    kondisi: String(row.kondisi || ""),
    paket: String(row.paket || ""),
    paket_loy: row.paket_loy === null ? null : String(row.paket_loy || ""),
    arpu: row.arpu,
    arpu_ppn: row.arpu_ppn,
  }));
}

async function loadCustomerColumns(pool: ReturnType<typeof getPool>): Promise<string[]> {
  const [rows] = await pool.query<CustomerRow[]>("SHOW COLUMNS FROM `pelanggan`");
  return rows
    .map((column) => String(column.Field))
    .filter((column) => column !== "source_key");
}

async function loadLimiterByNcli(
  pool: ReturnType<typeof getPool>,
  customers: CustomerRow[],
) {
  const nclis = [...new Set(customers.map((row) => String(row.NCLI || "")).filter(Boolean))];
  if (nclis.length === 0) return new Map<string, CustomerRow>();
  const limiterByNcli = new Map<string, CustomerRow>();
  for (let offset = 0; offset < nclis.length; offset += 500) {
    const batch = nclis.slice(offset, offset + 500);
    const [rows] = await pool.query<CustomerRow[]>(
      "SELECT `ncli`, `usage_group`, `conn_device_group`, `bcp_jumlah_device`, " +
        "`radius_usage_kb`, `ekosistem_group` FROM `limiter` " +
        `WHERE \`ncli\` IN (${batch.map(() => "?").join(", ")}) ORDER BY \`id\` DESC`,
      batch,
    );
    for (const row of rows) {
      const ncli = String(row.ncli || "");
      if (ncli && !limiterByNcli.has(ncli)) limiterByNcli.set(ncli, row);
    }
  }
  return limiterByNcli;
}

function adminSearchResult(
  customer: CustomerRow,
  limiter: CustomerRow | undefined,
  comparison: ReturnType<typeof tariffComparison> = null,
) {
  const arpu = numericValue(customer.ARPU);
  const radiusUsageKb = numericValue(limiter?.radius_usage_kb);
  return {
    id: customer.id,
    NCLI: customer.NCLI,
    NAMA: customer.NAMA,
    NOTEL: customer.NOTEL,
    ND_REFERENCE: customer.ND_REFERENCE,
    STO: customer.STO,
    ALAMAT: customer.ALAMAT,
    ASSET_STATUS: customer.ASSET_STATUS,
    PERIODE_PS: customer.PERIODE_PS,
    CITEM: customer.CITEM,
    IS_INDIHOME: customer.IS_INDIHOME,
    ARPU: customer.ARPU,
    ARPU_PPN: arpu === null ? null : Math.round(arpu * 1.11 * 100) / 100,
    TREMS_REV: customer.TREMS_REV,
    TREMS_REV_REF: customer.TREMS_REV_REF,
    CEK_BAYAR: customer.CEK_BAYAR,
    BLN_TGK: customer.BLN_TGK,
    TOT_TGK: customer.TOT_TGK,
    "UNIT (copy)": customer["UNIT (copy)"],
    TELDA: customer.TELDA,
    NAMA_AM: customer.NAMA_AM,
    usage_group: limiter?.usage_group ?? null,
    conn_device_group: limiter?.conn_device_group ?? null,
    bcp_jumlah_device: limiter?.bcp_jumlah_device ?? null,
    radius_usage_tb: radiusUsageKb === null
      ? null
      : Math.round((radiusUsageKb / 1_000_000_000) * 100) / 100,
    ekosistem_group: limiter?.ekosistem_group ?? null,
    tariff_comparison: comparison,
  };
}

async function readJson(request: NextRequest): Promise<Record<string, unknown>> {
  const body = await request.json().catch(() => ({}));
  return body && typeof body === "object"
    ? body as Record<string, unknown>
    : {};
}

export async function GET(request: NextRequest) {
  if (!(await isAuthenticated(request))) {
    return json({ ok: false, error: "Silakan masuk sebagai admin terlebih dahulu." }, 401);
  }
  const proxiedResponse = await proxyToDockerBackend(request);
  if (proxiedResponse) return proxiedResponse;
  const action = request.nextUrl.searchParams.get("action");
  try {
    const pool = getPool();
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
    if (action === "customer") {
      const id = Number(request.nextUrl.searchParams.get("id"));
      if (!Number.isInteger(id) || id <= 0) {
        return json({ ok: false, error: "Nomor pelanggan tidak valid." }, 400);
      }
      const columns = await loadCustomerColumns(pool);
      const [rows] = await pool.query<CustomerRow[]>(
        `SELECT ${columns.map(quoteIdentifier).join(", ")} ` +
          "FROM `pelanggan` WHERE `id` = ? LIMIT 1",
        [id],
      );
      if (rows.length === 0) {
        return json({ ok: false, error: "Pelanggan tidak ditemukan." }, 404);
      }
      return json({ ok: true, data: rows[0] });
    }
    if (action === "data") {
      const search = (request.nextUrl.searchParams.get("search") || "").trim();
      const values: string[] = [];
      const [columnRows] = await pool.query<CustomerRow[]>(
        "SHOW COLUMNS FROM `pelanggan`",
      );
      const columns = columnRows
        .map((column) => String(column.Field))
        .filter((column) => column !== "source_key");
      let sql = `SELECT ${columns.map(quoteIdentifier).join(", ")} FROM \`pelanggan\``;
      if (search) {
        const clauses = columns.map((column) => {
          values.push(`%${search}%`);
          return `CAST(${quoteIdentifier(column)} AS CHAR) LIKE ?`;
        });
        sql += ` WHERE ${clauses.join(" OR ")}`;
      }
      sql += " ORDER BY `id` DESC";
      const [rows] = await pool.query<CustomerRow[]>(sql, values);
      return json({ ok: true, columns, data: rows });
    }
    if (action === "admin-search") {
      const searchType = request.nextUrl.searchParams.get("type");
      const search = (request.nextUrl.searchParams.get("search") || "").trim();
      if (searchType !== "cari" && searchType !== "hssp") {
        return json({ ok: false, error: "Jenis pencarian admin tidak dikenali." }, 400);
      }
      if (!search) {
        return json({ ok: false, error: "Masukkan nama atau nomor pelanggan." }, 400);
      }
      const searchColumns = searchType === "hssp"
        ? ["ND_REFERENCE", "NOTEL"]
        : ["NAMA", "NOTEL", "ND_REFERENCE"];
      const clauses = searchColumns.map(
        (column) => `CAST(${quoteIdentifier(column)} AS CHAR) LIKE ?`,
      );
      const [rows] = await pool.query<CustomerRow[]>(
        `SELECT \`id\`, ${adminCustomerColumns.map(quoteIdentifier).join(", ")} ` +
          `FROM \`pelanggan\` WHERE ${clauses.join(" OR ")} ` +
          "ORDER BY `id`",
        searchColumns.map((column) =>
          `%${column === "NOTEL" ? search.replace(/[ ()-]/g, "") : search}%`,
        ),
      );
      const [tariffs, limiterByNcli] = await Promise.all([
        searchType === "hssp" ? loadTariffs(pool) : Promise.resolve([] as Tariff[]),
        loadLimiterByNcli(pool, rows),
      ]);
      const data = rows.map((customer) =>
        adminSearchResult(
          customer,
          limiterByNcli.get(String(customer.NCLI || "")),
          searchType === "hssp" ? tariffComparison(customer, tariffs) : null,
        ),
      );
      return json({ ok: true, type: searchType, data });
    }
    if (action === "admin-download") {
      const report = request.nextUrl.searchParams.get("report");
      if (report === "tunggakan") {
        const columns = await loadCustomerColumns(pool);
        const [rows] = await pool.query<CustomerRow[]>(
          `SELECT ${columns.map(quoteIdentifier).join(", ")} ` +
            "FROM `pelanggan` " +
            "WHERE UPPER(TRIM(CAST(`CEK_BAYAR` AS CHAR))) = 'BAYAR NOK' " +
            "ORDER BY CAST(`TOT_TGK` AS DECIMAL(18,2)) DESC",
        );
        return csvResponse("data-tunggakan.csv", rows, columns);
      }
      if (report === "hssp") {
        const columns = await loadCustomerColumns(pool);
        const [rows] = await pool.query<CustomerRow[]>(
          `SELECT ${columns.map(quoteIdentifier).join(", ")} ` +
            "FROM `pelanggan` WHERE `ARPU` IS NOT NULL AND `ARPU` <> ''",
        );
        const tariffs = await loadTariffs(pool);
        const data = rows
          .map((customer) => {
            const comparison = tariffComparison(customer, tariffs);
            const calculated = adminSearchResult(customer, undefined, comparison);
            const customerData = Object.fromEntries(
              columns.map((column) => [column, customer[column]]),
            );
            return {
              ...customerData,
              ARPU_PPN: calculated.ARPU_PPN,
              selisih_arpu: comparison?.difference ?? null,
              selisih_arpu_ppn: comparison?.differenceWithTax ?? null,
              rekomendasi_paket: comparison?.recommendedPackage ?? null,
              catatan: comparison?.note ?? "",
            };
          })
          .sort((left, right) => {
            const leftDifference = numericValue(left.selisih_arpu);
            const rightDifference = numericValue(right.selisih_arpu);
            if (leftDifference === null) return rightDifference === null ? 0 : 1;
            if (rightDifference === null) return -1;
            return Math.abs(rightDifference) - Math.abs(leftDifference);
          });
        return csvResponse("data-hssp-selisih.csv", data, [
          ...columns,
          "ARPU_PPN",
          "selisih_arpu",
          "selisih_arpu_ppn",
          "rekomendasi_paket",
          "catatan",
        ]);
      }
      return json({ ok: false, error: "Jenis unduhan admin tidak dikenali." }, 400);
    }
    if (action === "reference") {
      const table = request.nextUrl.searchParams.get("table") || "";
      if (!referenceTables.has(table)) {
        return json({ ok: false, error: "Tabel referensi tidak dikenali." }, 400);
      }

      const requestedPage = Number(request.nextUrl.searchParams.get("page") || 1);
      const pageInput = Number.isFinite(requestedPage)
        ? Math.max(Math.trunc(requestedPage), 1)
        : 1;
      const search = (request.nextUrl.searchParams.get("search") || "").trim();
      const tableName = quoteIdentifier(table);
      const [columnRows] = await pool.query<CustomerRow[]>(
        `SHOW COLUMNS FROM ${tableName}`,
      );
      const columns = columnRows
        .map((column) => String(column.Field))
        .filter((column) => column !== "source_key");
      if (columns.length === 0) {
        return json({ ok: false, error: "Struktur tabel referensi belum tersedia." }, 503);
      }

      const values: string[] = [];
      let where = "";
      if (search) {
        const clauses = columns.map((column) => {
          values.push(`%${search}%`);
          return `CAST(${quoteIdentifier(column)} AS CHAR) LIKE ?`;
        });
        where = ` WHERE ${clauses.join(" OR ")}`;
      }
      const [countRows] = await pool.query<CustomerRow[]>(
        `SELECT COUNT(*) AS \`total\` FROM ${tableName}${where}`,
        values,
      );
      const total = Number(countRows[0]?.total || 0);
      const pageCount = Math.max(Math.ceil(total / referencePageSize), 1);
      const page = Math.min(pageInput, pageCount);
      const offset = (page - 1) * referencePageSize;
      const selectColumns = columns.map(quoteIdentifier).join(", ");
      const [rows] = await pool.query<CustomerRow[]>(
        `SELECT ${selectColumns} FROM ${tableName}${where} ` +
          `ORDER BY \`id\` DESC LIMIT ${referencePageSize} OFFSET ?`,
        [...values, offset],
      );
      return json({
        ok: true,
        table,
        columns,
        data: rows,
        page,
        pageSize: referencePageSize,
        total,
      });
    }
    return json({ ok: false, error: "Layanan yang diminta tidak ditemukan." }, 404);
  } catch (caught) {
    if (action === "admin-search" || action === "admin-download") {
      console.error(
        "Admin workbook request failed.",
        caught instanceof Error ? caught.name : "UnknownError",
      );
    }
    const error = action === "reference"
      ? "Data referensi belum dapat dimuat."
      : action === "admin-search" || action === "admin-download"
        ? "Fitur pencarian atau unduhan admin belum dapat digunakan."
        : "Data pelanggan belum dapat dimuat.";
    return json({ ok: false, error }, 503);
  }
}

export async function POST(request: NextRequest) {
  if (!(await isAuthenticated(request))) {
    return json({ ok: false, error: "Silakan masuk sebagai admin terlebih dahulu." }, 401);
  }
  const proxiedResponse = await proxyToDockerBackend(request);
  if (proxiedResponse) return proxiedResponse;
  try {
    const action = request.nextUrl.searchParams.get("action");
    if (action === "import-excel") {
      const requestLength = request.headers.get("content-length");
      if (!requestLength || !/^\d+$/.test(requestLength)) {
        return json(
          { ok: false, error: "Ukuran unggahan tidak dapat diverifikasi." },
          411,
        );
      }
      if (Number(requestLength) > maxWorkbookUploadBytes + maxMultipartOverheadBytes) {
        return json({ ok: false, error: "Ukuran workbook maksimal 50 MB." }, 413);
      }

      const formData = await request.formData();
      const file = formData.get("file");
      if (!(file instanceof File)) {
        return json({ ok: false, error: "Pilih file workbook .xlsx terlebih dahulu." }, 400);
      }
      if (!file.name.toLowerCase().endsWith(".xlsx")) {
        return json({ ok: false, error: "Format file harus berupa workbook .xlsx." }, 400);
      }
      if (file.size === 0) {
        return json({ ok: false, error: "Workbook kosong." }, 400);
      }
      if (file.size > maxWorkbookUploadBytes) {
        return json({ ok: false, error: "Ukuran workbook maksimal 50 MB." }, 413);
      }

      const secret = process.env.ADMIN_SESSION_SECRET?.trim();
      if (!secret) {
        return json({ ok: false, error: "Layanan impor belum dikonfigurasi." }, 503);
      }

      const importResponse = await fetch("http://telegram:8000/import-excel", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${secret}`,
          "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        },
        body: file,
        cache: "no-store",
        signal: AbortSignal.timeout(10 * 60 * 1000),
      });
      const importPayload = await importResponse.json().catch(() => ({}));
      if (!importResponse.ok) {
        return json(
          {
            ok: false,
            error:
              typeof importPayload.error === "string"
                ? importPayload.error
                : "Workbook belum dapat diimpor.",
          },
          importResponse.status,
        );
      }

      let auditWarning: string | undefined;
      try {
        await recordActivity("import_excel", "success");
      } catch (caught) {
        console.error(
          "Workbook imported but its activity could not be recorded.",
          caught instanceof Error ? caught.name : "UnknownError",
        );
        auditWarning = "Workbook terimpor, tetapi riwayat aktivitas gagal disimpan.";
      }

      return json({
        ok: true,
        data: importPayload.data,
        warning: auditWarning,
      });
    }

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
        if (typeof values.NOTEL === "string") {
          values.NOTEL = normalizePhoneNumber(values.NOTEL);
        }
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
            return json({ ok: false, error: "Nomor telepon harus diawali 08 atau +62 dengan panjang digit yang valid. Spasi, tanda hubung, dan tanda kurung boleh digunakan." }, 400);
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
  } catch (caught) {
    if (request.nextUrl.searchParams.get("action") === "import-excel") {
      console.error(
        "Workbook import request failed.",
        caught instanceof Error ? caught.name : "UnknownError",
      );
      return json(
        { ok: false, error: "Layanan impor workbook belum dapat dijangkau." },
        503,
      );
    }
    return json({ ok: false, error: "Perubahan pelanggan belum berhasil." }, 500);
  }
}
