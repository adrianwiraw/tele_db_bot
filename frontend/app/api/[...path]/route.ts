import { NextRequest, NextResponse } from "next/server";
import { createHash } from "node:crypto";
import {
  CustomerRow,
  DatabaseResult,
  getPool,
  quoteIdentifier,
} from "../../../lib/database";
import { isAuthenticated } from "../../../lib/admin-auth";
import {
  applyLoginRateLimit,
  verifyInternalRateLimitSecret,
} from "../../../lib/login-rate-limit";
import { createXlsxWorkbook } from "../../../lib/xlsx";
import { userVisibleError } from "../../../lib/user-messages";

export const runtime = "nodejs";

const maxWorkbookUploadBytes = 50 * 1024 * 1024;
const maxMultipartOverheadBytes = 1024 * 1024;
const maxActivityCleanupRows = 10_000;
const telegramUserIdPattern = /^[1-9]\d{0,15}$/;

const activityBackupFields = [
  "id",
  "created_at",
  "created_at_wib",
  "telegram_user_id",
  "telegram_name",
  "telegram_username",
  "action",
  "command_preview",
  "target_id",
  "outcome",
] as const;

const activityBackupColumnLabels: Record<(typeof activityBackupFields)[number], string> = {
  id: "ID Riwayat",
  created_at: "Waktu (UTC)",
  created_at_wib: "Waktu (WIB)",
  telegram_user_id: "ID Telegram",
  telegram_name: "Nama Telegram",
  telegram_username: "Username Telegram",
  action: "Aksi",
  command_preview: "Pratinjau (disamarkan)",
  target_id: "ID Target",
  outcome: "Hasil",
};

function isValidCalendarDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return year >= 1000
    && date.getUTCFullYear() === year
    && date.getUTCMonth() === month - 1
    && date.getUTCDate() === day;
}

function mysqlUtcBoundary(value: string, nextDay = false): string {
  const date = new Date(`${value}T00:00:00.000+07:00`);
  if (nextDay) date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 19).replace("T", " ");
}

function activityDateRange(body: Record<string, unknown>) {
  const fromDate = body.fromDate;
  const toDate = body.toDate;
  if (
    !isValidCalendarDate(fromDate) ||
    !isValidCalendarDate(toDate) ||
    fromDate > toDate
  ) {
    return null;
  }
  return {
    fromDate,
    toDate,
    startUtc: mysqlUtcBoundary(fromDate),
    endUtc: mysqlUtcBoundary(toDate, true),
  };
}

function expectedActivityCount(value: unknown): number | null {
  return typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value > 0 &&
    value <= maxActivityCleanupRows
    ? value
    : null;
}

function activitySnapshotHash(rows: readonly CustomerRow[]): string {
  const snapshot = rows.map((row) =>
    activityBackupFields.map((field) => {
      const value = row[field];
      return value instanceof Date ? value.toISOString() : value ?? null;
    }),
  );
  return createHash("sha256").update(JSON.stringify(snapshot)).digest("hex");
}

const activityRangeSelect =
  "SELECT `id`, `created_at`, " +
  "DATE_FORMAT(DATE_ADD(`created_at`, INTERVAL 7 HOUR), '%Y-%m-%d %H:%i:%s') " +
  "AS `created_at_wib`, `telegram_user_id`, `telegram_name`, " +
  "`telegram_username`, `action`, `command_preview`, `target_id`, `outcome` " +
  "FROM `activity_log` WHERE `created_at` >= ? AND `created_at` < ?";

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
const customerPageSize = 50;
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
const customerFieldLabels: Record<string, string> = {
  ASSET_STATUS: "Status layanan",
  PERIODE_PS: "Periode layanan",
  STO: "Lokasi layanan",
  TELDA: "Wilayah",
  CITEM: "Paket layanan",
  IS_INDIHOME: "Jenis layanan",
  NOTEL: "Nomor telepon",
  ADDON: "Layanan tambahan",
  ALAMAT: "Alamat",
  CEK_BAYAR: "Status pembayaran",
  "CEK_HSSP (copy)": "Status HSSP",
  LOY_PROGRAM: "Program loyalitas",
  NAMA: "Nama pelanggan",
  NAMA_AM: "Nama pengelola",
  ND_REFERENCE: "Nomor ND",
  "UNIT (copy)": "Unit",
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

function xlsxResponse(
  filename: string,
  worksheetName: string,
  rows: Array<Record<string, unknown>>,
  emptyColumns: readonly string[] = [],
) {
  const columns = rows.length > 0 ? Object.keys(rows[0]) : [...emptyColumns];
  const workbook = createXlsxWorkbook(worksheetName, columns, rows);
  return new NextResponse(Buffer.from(workbook), {
    headers: {
      "Cache-Control": "no-store",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Content-Type":
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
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
    return json({
      ok: false,
      error: "Layanan data belum siap. Silakan hubungi pengelola.",
    }, 503);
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
    return json({
      ok: false,
      error: "Koneksi ke layanan data bermasalah. Silakan hubungi pengelola.",
    }, 503);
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
    for (const name of [
      "cache-control",
      "content-disposition",
      "content-type",
      "x-activity-backup-hash",
    ]) {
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
    return json({
      ok: false,
      error: "Layanan data sedang tidak dapat dihubungi. Silakan coba beberapa saat lagi.",
    }, 503);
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
    if (action === "telegram-access") {
      const telegramUserId = request.nextUrl.searchParams.get("telegram_user_id");
      if (
        telegramUserId !== null &&
        (!telegramUserIdPattern.test(telegramUserId) ||
          !Number.isSafeInteger(Number(telegramUserId)))
      ) {
        return json({ ok: false, error: "ID Telegram harus berupa angka yang valid." }, 400);
      }
      const whereClause = telegramUserId === null
        ? ""
        : " WHERE `telegram_user_id` = ?";
      const parameters = telegramUserId === null ? [] : [telegramUserId];
      const [countRows] = await pool.query<CustomerRow[]>(
        `SELECT COUNT(*) AS \`total\` FROM \`telegram_user_access\`${whereClause}`,
        parameters,
      );
      const [rows] = await pool.query<CustomerRow[]>(
        "SELECT CAST(`telegram_user_id` AS CHAR) AS `telegram_user_id`, " +
          "`status`, `source`, `updated_at` " +
          `FROM \`telegram_user_access\`${whereClause} ` +
          "ORDER BY FIELD(`status`, 'allowed', 'blocked', 'revoked'), `telegram_user_id` " +
          "LIMIT 100",
        parameters,
      );
      return json({
        ok: true,
        data: rows,
        total: Number(countRows[0]?.total || 0),
        limit: 100,
      });
    }
    if (action === "logs") {
      const requestedLimit = Number(request.nextUrl.searchParams.get("limit") || 100);
      const limit = Number.isFinite(requestedLimit)
        ? Math.min(Math.max(Math.trunc(requestedLimit), 1), 100)
        : 100;
      const telegramUserId = request.nextUrl.searchParams.get("telegram_user_id");
      const search = (request.nextUrl.searchParams.get("search") || "").trim();
      if (
        telegramUserId !== null &&
        (!/^[1-9]\d{0,15}$/.test(telegramUserId) ||
          !Number.isSafeInteger(Number(telegramUserId)))
      ) {
        return json({ ok: false, error: "ID Telegram harus berupa angka yang valid." }, 400);
      }
      if (search.length > 255) {
        return json({ ok: false, error: "Kata kunci riwayat maksimal 255 karakter." }, 400);
      }

      const conditions: string[] = [];
      const parameters: (number | string)[] = [];
      if (telegramUserId !== null) {
        conditions.push("`telegram_user_id` = ?");
        parameters.push(telegramUserId);
      }
      if (search) {
        const escapedSearch = search.replace(/[!%_]/g, "!$&");
        const searchPattern = `%${escapedSearch}%`;
        conditions.push(
          "(" +
            "CAST(`telegram_user_id` AS CHAR) LIKE ? ESCAPE '!' OR " +
            "`telegram_name` LIKE ? ESCAPE '!' OR " +
            "`telegram_username` LIKE ? ESCAPE '!' OR " +
            "`action` LIKE ? ESCAPE '!' OR " +
            "`command_preview` LIKE ? ESCAPE '!'" +
          ")",
        );
        parameters.push(
          searchPattern,
          searchPattern,
          searchPattern,
          searchPattern,
          searchPattern,
        );
      }
      const whereClause = conditions.length > 0
        ? ` WHERE ${conditions.join(" AND ")}`
        : "";
      parameters.push(limit);
      const [rows] = await pool.query<CustomerRow[]>(
        "SELECT `id`, `telegram_user_id`, `telegram_name`, `telegram_username`, " +
          "`action`, `command_preview`, `target_id`, `outcome`, `created_at` " +
          `FROM \`activity_log\`${whereClause} ORDER BY \`id\` DESC LIMIT ?`,
        parameters,
      );
      return json({ ok: true, data: rows });
    }
    if (action === "customer") {
      const id = Number(request.nextUrl.searchParams.get("id"));
      if (!Number.isInteger(id) || id <= 0) {
        return json({ ok: false, error: "ID pelanggan tidak valid. Muat ulang data, lalu coba lagi." }, 400);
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
      const requestedPage = Number(request.nextUrl.searchParams.get("page") || 1);
      const pageInput = Number.isFinite(requestedPage)
        ? Math.max(Math.trunc(requestedPage), 1)
        : 1;
      const requestedPageSize = Number(
        request.nextUrl.searchParams.get("limit") || customerPageSize,
      );
      const pageSize = Number.isFinite(requestedPageSize)
        ? Math.min(Math.max(Math.trunc(requestedPageSize), 1), 100)
        : customerPageSize;
      const values: string[] = [];
      const [columnRows] = await pool.query<CustomerRow[]>(
        "SHOW COLUMNS FROM `pelanggan`",
      );
      const columns = columnRows
        .map((column) => String(column.Field))
        .filter((column) => column !== "source_key");
      let where = "";
      if (search) {
        const clauses = columns.map((column) => {
          values.push(`%${search}%`);
          return `CAST(${quoteIdentifier(column)} AS CHAR) LIKE ?`;
        });
        where = ` WHERE ${clauses.join(" OR ")}`;
      }
      const [countRows] = await pool.query<CustomerRow[]>(
        `SELECT COUNT(*) AS \`total\` FROM \`pelanggan\`${where}`,
        values,
      );
      const total = Number(countRows[0]?.total || 0);
      const pageCount = Math.max(Math.ceil(total / pageSize), 1);
      const page = Math.min(pageInput, pageCount);
      const offset = (page - 1) * pageSize;
      const [rows] = await pool.query<CustomerRow[]>(
        `SELECT ${columns.map(quoteIdentifier).join(", ")} FROM \`pelanggan\`${where} ` +
          "ORDER BY `id` DESC LIMIT ? OFFSET ?",
        [...values, pageSize, offset],
      );
      return json({ ok: true, columns, data: rows, total, page, pageSize });
    }
    if (action === "admin-search") {
      const searchType = request.nextUrl.searchParams.get("type");
      const search = (request.nextUrl.searchParams.get("search") || "").trim();
      if (searchType !== "cari" && searchType !== "hssp") {
        return json({
          ok: false,
          error: "Pilihan pencarian belum tersedia. Muat ulang halaman, lalu coba lagi.",
        }, 400);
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
        return xlsxResponse("data-tunggakan.xlsx", "Tunggakan", rows, columns);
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
        return xlsxResponse("data-hssp-selisih.xlsx", "Selisih HSSP", data, [
          ...columns,
          "ARPU_PPN",
          "selisih_arpu",
          "selisih_arpu_ppn",
          "rekomendasi_paket",
          "catatan",
        ]);
      }
      return json({
        ok: false,
        error: "Jenis laporan belum tersedia. Muat ulang halaman, lalu coba lagi.",
      }, 400);
    }
    if (action === "reference") {
      const table = request.nextUrl.searchParams.get("table") || "";
      if (!referenceTables.has(table)) {
        return json({
          ok: false,
          error: "Data referensi yang diminta belum tersedia.",
        }, 400);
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
        return json({
          ok: false,
          error: "Data referensi belum siap ditampilkan. Silakan coba lagi nanti.",
        }, 503);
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
    return json({ ok: false, error: "Fitur yang diminta belum tersedia." }, 404);
  } catch (caught) {
    if (
      action === "admin-search" ||
      action === "admin-download" ||
      action === "telegram-access"
    ) {
      console.error(
        action === "telegram-access"
          ? "Telegram access list request failed."
          : "Admin workbook request failed.",
        caught instanceof Error ? caught.name : "UnknownError",
      );
    }
    const error = action === "reference"
      ? "Data referensi belum dapat dimuat."
      : action === "telegram-access"
        ? "Daftar akses Telegram belum dapat dimuat."
      : action === "admin-search" || action === "admin-download"
        ? "Fitur pencarian atau unduhan admin belum dapat digunakan."
        : "Data pelanggan belum dapat dimuat.";
    return json({ ok: false, error }, 503);
  }
}

export async function POST(request: NextRequest) {
  if (request.nextUrl.pathname === "/api/login-limit") {
    if (!verifyInternalRateLimitSecret(request.headers.get("x-admin-rate-limit-secret"))) {
      return json({ ok: false, error: "Sesi admin tidak valid. Silakan masuk kembali." }, 401);
    }
    let body: Record<string, unknown>;
    try {
      const parsed: unknown = await request.json();
      body = parsed && typeof parsed === "object" ? parsed as Record<string, unknown> : {};
    } catch {
      return json({ ok: false, error: "Permintaan belum dapat diproses." }, 400);
    }
    const action = body.action;
    const username = typeof body.username === "string" ? body.username.trim() : "";
    const clientIp = typeof body.clientIp === "string" ? body.clientIp.trim() : "";
    if (
      (action !== "reserve" && action !== "clear") ||
      username.length > 255 ||
      clientIp.length > 64
    ) {
      return json({ ok: false, error: "Permintaan belum dapat diproses." }, 400);
    }
    try {
      const retryAfter = await applyLoginRateLimit(action, username, clientIp);
      if (retryAfter > 0) {
        const response = json({ ok: false, error: "Terlalu banyak percobaan masuk." }, 429);
        response.headers.set("Retry-After", String(retryAfter));
        return response;
      }
      return json({ ok: true });
    } catch (caught) {
      console.error(
        "Admin login rate-limit storage failed.",
        caught instanceof Error ? caught.name : "UnknownError",
      );
      return json({
        ok: false,
        error: "Proses masuk sementara belum tersedia. Silakan coba beberapa saat lagi.",
      }, 503);
    }
  }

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
          { ok: false, error: "Ukuran file belum dapat diperiksa. Silakan unggah ulang." },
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
        return json({
          ok: false,
          error: "Fitur impor workbook belum siap. Silakan hubungi pengelola.",
        }, 503);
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
        const importError = userVisibleError(
          importPayload.error,
          "Workbook belum dapat diproses. Periksa format file lalu coba lagi.",
        );
        return json(
          {
            ok: false,
            error: importError.message,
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
        auditWarning =
          "Workbook berhasil diimpor, tetapi aktivitasnya belum tercatat pada riwayat.";
      }

      return json({
        ok: true,
        data: importPayload.data,
        warning: auditWarning,
      });
    }

    const body = await readJson(request);
    const pool = getPool();

    if (action === "telegram-access") {
      const rawTelegramUserId = body.telegramUserId;
      const telegramUserId = typeof rawTelegramUserId === "string"
        ? rawTelegramUserId.trim()
        : typeof rawTelegramUserId === "number" && Number.isSafeInteger(rawTelegramUserId)
          ? String(rawTelegramUserId)
          : "";
      const status = body.status;
      const statusLabels = {
        allowed: "diizinkan",
        blocked: "diblokir",
        revoked: "dicabut aksesnya",
      } as const;
      if (body.confirm !== true) {
        return json({ ok: false, error: "Konfirmasi perubahan akses Telegram belum diberikan." }, 400);
      }
      if (
        !telegramUserIdPattern.test(telegramUserId) ||
        !Number.isSafeInteger(Number(telegramUserId)) ||
        (status !== "allowed" && status !== "blocked" && status !== "revoked")
      ) {
        return json({ ok: false, error: "ID Telegram atau status akses tidak valid." }, 400);
      }

      const connection = await pool.getConnection();
      let transactionStarted = false;
      try {
        await connection.beginTransaction();
        transactionStarted = true;
        await connection.execute(
          "INSERT INTO `telegram_user_access` " +
            "(`telegram_user_id`, `status`, `source`) VALUES (?, ?, 'admin') " +
            "ON DUPLICATE KEY UPDATE `status` = VALUES(`status`), " +
            "`source` = 'admin', `updated_at` = CURRENT_TIMESTAMP",
          [telegramUserId, status],
        );
        await connection.execute(
          "INSERT INTO `activity_log` " +
            "(`telegram_user_id`, `telegram_name`, `telegram_username`, `action`, " +
            "`command_preview`, `target_id`, `outcome`) " +
            "VALUES (NULL, NULL, NULL, 'web_telegram_access_update', ?, NULL, 'success')",
          [`Akses bot untuk ID Telegram ${telegramUserId} diubah menjadi ${statusLabels[status]}.`],
        );
        await connection.commit();
        transactionStarted = false;
        return json({
          ok: true,
          message: `ID Telegram ${telegramUserId} sekarang ${statusLabels[status]}. Perubahan berlaku pada pesan bot berikutnya tanpa restart.`,
          data: { telegram_user_id: telegramUserId, status, source: "admin" },
        });
      } catch (caught) {
        if (transactionStarted) await connection.rollback();
        throw caught;
      } finally {
        connection.release();
      }
    }

    if (action === "activity-cleanup-preview") {
      const range = activityDateRange(body);
      if (!range) {
        return json({ ok: false, error: "Pilih rentang tanggal WIB yang valid." }, 400);
      }
      const connection = await pool.getConnection();
      try {
        await connection.query("SET time_zone = '+00:00'");
        const [rows] = await connection.query<CustomerRow[]>(
          "SELECT COUNT(*) AS `count` FROM `activity_log` " +
            "WHERE `created_at` >= ? AND `created_at` < ?",
          [range.startUtc, range.endUtc],
        );
        const count = Number(rows[0]?.count || 0);
        if (!Number.isSafeInteger(count) || count < 0) {
          throw new Error("Activity preview count is invalid.");
        }
        return json({
          ok: true,
          data: {
            count,
            maxRows: maxActivityCleanupRows,
            fromDate: range.fromDate,
            toDate: range.toDate,
          },
        });
      } finally {
        connection.release();
      }
    }

    if (action === "activity-cleanup-backup") {
      const range = activityDateRange(body);
      const expectedCount = expectedActivityCount(body.expectedCount);
      if (!range || !expectedCount) {
        return json({ ok: false, error: "Rentang tanggal atau jumlah aktivitas tidak valid." }, 400);
      }
      const connection = await pool.getConnection();
      try {
        await connection.query("SET time_zone = '+00:00'");
        const [rows] = await connection.query<CustomerRow[]>(
          `${activityRangeSelect} ORDER BY \`id\` ASC LIMIT ${maxActivityCleanupRows + 1}`,
          [range.startUtc, range.endUtc],
        );
        if (rows.length !== expectedCount) {
          return json({
            ok: false,
            error: "Jumlah aktivitas berubah sejak pratinjau. Minta pratinjau baru sebelum mengunduh backup.",
          }, 409);
        }
        const snapshotHash = activitySnapshotHash(rows);
        const workbookRows = rows.map((row) =>
          Object.fromEntries(
            activityBackupFields.map((field) => [
              activityBackupColumnLabels[field],
              row[field] instanceof Date ? row[field].toISOString() : row[field],
            ]),
          ),
        );
        const workbook = createXlsxWorkbook(
          "Backup Riwayat",
          activityBackupFields.map((field) => activityBackupColumnLabels[field]),
          workbookRows,
        );
        return new NextResponse(Buffer.from(workbook), {
          status: 200,
          headers: {
            "Cache-Control": "no-store",
            "Content-Disposition":
              `attachment; filename="backup-riwayat-${range.fromDate}-${range.toDate}.xlsx"`,
            "Content-Type":
              "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            "X-Activity-Backup-Hash": snapshotHash,
          },
        });
      } finally {
        connection.release();
      }
    }

    if (action === "activity-cleanup-delete") {
      const range = activityDateRange(body);
      const expectedCount = expectedActivityCount(body.expectedCount);
      const backupHash = typeof body.backupHash === "string" ? body.backupHash : "";
      if (body.confirm !== true) {
        return json({ ok: false, error: "Konfirmasi penghapusan riwayat belum diberikan." }, 400);
      }
      if (!range || !expectedCount || !/^[a-f0-9]{64}$/.test(backupHash)) {
        return json({ ok: false, error: "Pratinjau atau backup riwayat tidak valid. Siapkan ulang penghapusan." }, 400);
      }

      const connection = await pool.getConnection();
      let transactionStarted = false;
      try {
        await connection.beginTransaction();
        transactionStarted = true;
        await connection.query("SET time_zone = '+00:00'");
        const [rows] = await connection.query<CustomerRow[]>(
          `${activityRangeSelect} ORDER BY \`id\` ASC LIMIT ${maxActivityCleanupRows + 1} FOR UPDATE`,
          [range.startUtc, range.endUtc],
        );
        if (rows.length !== expectedCount) {
          await connection.rollback();
          transactionStarted = false;
          return json({
            ok: false,
            error: "Jumlah aktivitas berubah sejak pratinjau. Tidak ada data yang dihapus; siapkan pratinjau dan backup baru.",
          }, 409);
        }
        if (activitySnapshotHash(rows) !== backupHash) {
          await connection.rollback();
          transactionStarted = false;
          return json({
            ok: false,
            error: "Isi riwayat berubah setelah backup dibuat. Tidak ada data yang dihapus; unduh backup baru sebelum mencoba lagi.",
          }, 409);
        }

        const ids = rows.map((row) => Number(row.id));
        if (ids.some((id) => !Number.isSafeInteger(id) || id <= 0)) {
          throw new Error("Activity record IDs are invalid.");
        }
        const [deleteResult] = await connection.execute<DatabaseResult>(
          `DELETE FROM \`activity_log\` WHERE \`id\` IN (${ids.map(() => "?").join(", ")})`,
          ids,
        );
        if (deleteResult.affectedRows !== expectedCount) {
          throw new Error("Deleted activity count did not match the preview.");
        }
        await connection.execute(
          "INSERT INTO `activity_log` " +
            "(`telegram_user_id`, `telegram_name`, `telegram_username`, `action`, " +
            "`command_preview`, `target_id`, `outcome`) " +
            "VALUES (NULL, NULL, NULL, ?, ?, NULL, 'success')",
          [
            "web_delete_activity_range",
            `Hapus riwayat ${range.fromDate} s.d. ${range.toDate} WIB (${expectedCount} aktivitas). Backup Excel diunduh.`,
          ],
        );
        await connection.commit();
        transactionStarted = false;
        return json({
          ok: true,
          message: `${expectedCount} aktivitas pada ${range.fromDate} sampai ${range.toDate} WIB berhasil dihapus setelah backup dibuat.`,
          deletedCount: expectedCount,
        });
      } catch (caught) {
        if (transactionStarted) await connection.rollback();
        throw caught;
      } finally {
        connection.release();
      }
    }

    if (action === "delete") {
      const id = Number(body.id);
      if (!Number.isInteger(id) || id <= 0) {
        return json({ ok: false, error: "ID pelanggan tidak valid. Muat ulang data, lalu coba lagi." }, 400);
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
        return json({ ok: false, error: "ID pelanggan tidak valid. Muat ulang data, lalu coba lagi." }, 400);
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
        return json({ ok: false, error: "Nama pelanggan harus terdiri dari 2–255 karakter. Gunakan huruf, angka, spasi, titik, atau tanda baca yang umum." }, 400);
      }
      if (values.NAMA_AM !== undefined && values.NAMA_AM !== "" && (typeof values.NAMA_AM !== "string" || !namePattern.test(values.NAMA_AM))) {
        return json({ ok: false, error: "Nama pengelola harus terdiri dari 2–255 karakter. Gunakan huruf, angka, spasi, titik, atau tanda baca yang umum." }, 400);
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
            return json({ ok: false, error: "Gunakan nomor Indonesia yang diawali 08 atau +62 dengan jumlah digit yang sesuai. Spasi, tanda hubung, dan tanda kurung boleh digunakan." }, 400);
          }
        }
      }
      for (const column of ["KW_IH", "BLN_TGK"]) {
        const value = values[column];
        if (value !== undefined && (!/^\d{1,10}$/.test(String(value)) || Number(value) > 2_147_483_647)) {
          return json({ ok: false, error: "Kode wilayah dan jumlah bulan tunggakan harus berupa bilangan bulat." }, 400);
        }
      }
      for (const column of ["ARPU", "ADDON_PRICE", "TOT_TGK", "TREMS_REV", "TREMS_REV_REF"]) {
        if (values[column] !== undefined && !/^\d{1,16}(?:\.\d{1,2})?$/.test(String(values[column]))) {
          return json({ ok: false, error: "Isi nilai tagihan dan pendapatan dengan angka, maksimal 2 angka desimal." }, 400);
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
        return json({ ok: false, error: "Lokasi layanan hanya boleh berisi huruf, angka, spasi, dan tanda baca yang umum." }, 400);
      }
      if (values.TELDA !== undefined && values.TELDA !== "" && !/^[A-Za-zÀ-ÿ0-9][A-Za-zÀ-ÿ0-9 .,'()/&-]{0,254}$/.test(String(values.TELDA))) {
        return json({ ok: false, error: "Nama wilayah hanya boleh berisi huruf, angka, spasi, dan tanda baca yang umum." }, 400);
      }
      for (const [column, limit] of Object.entries(stringLimits)) {
        const value = values[column];
        if (typeof value === "string" && value.length > limit) {
          return json({
            ok: false,
            error: `${customerFieldLabels[column] || "Data"} maksimal ${limit.toLocaleString("id-ID")} karakter.`,
          }, 400);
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

    return json({ ok: false, error: "Fitur yang diminta belum tersedia." }, 404);
  } catch (caught) {
    if (request.nextUrl.searchParams.get("action") === "import-excel") {
      console.error(
        "Workbook import request failed.",
        caught instanceof Error ? caught.name : "UnknownError",
      );
      return json(
        { ok: false, error: "Layanan impor workbook sedang tidak dapat dihubungi. Silakan coba lagi." },
        503,
      );
    }
    if (
      request.nextUrl.searchParams.get("action") === "activity-cleanup-preview" ||
      request.nextUrl.searchParams.get("action") === "activity-cleanup-backup" ||
      request.nextUrl.searchParams.get("action") === "activity-cleanup-delete"
    ) {
      console.error(
        "Activity cleanup request failed.",
        caught instanceof Error ? caught.name : "UnknownError",
      );
      return json({
        ok: false,
        error: "Pengelolaan riwayat aktivitas belum dapat diproses. Pastikan koneksi tersedia; data belum dipastikan terhapus.",
      }, 503);
    }
    if (request.nextUrl.searchParams.get("action") === "telegram-access") {
      console.error(
        "Telegram access management failed.",
        caught instanceof Error ? caught.name : "UnknownError",
      );
      return json({
        ok: false,
        error: "Pengaturan akses Telegram belum dapat diproses. Periksa koneksi database lalu coba lagi.",
      }, 503);
    }
    return json({ ok: false, error: "Perubahan pelanggan belum berhasil." }, 500);
  }
}
