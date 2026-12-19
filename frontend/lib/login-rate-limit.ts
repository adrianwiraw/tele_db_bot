import { createHmac, timingSafeEqual } from "node:crypto";
import type { Pool, RowDataPacket } from "mysql2/promise";
import { getPool } from "./database";

const windowMinutes = 15;
const accountLimit = 5;
const ipLimit = 20;
const internalSecretHeader = "x-admin-rate-limit-secret";

type Bucket = {
  type: "account" | "ip";
  hash: string;
  limit: number;
};

type LoginAttemptRow = RowDataPacket & {
  bucket_type: Bucket["type"];
  identifier_hash: string;
  attempt_count: number;
  retry_after: number;
};

let initializedPool: Pool | undefined;
let schemaPromise: Promise<void> | undefined;
let cleanupCount = 0;

function sharedSecret() {
  return process.env.ADMIN_SESSION_SECRET || process.env.ADMIN_PASSWORD || "";
}

function makeBuckets(username: string, clientIp: string): Bucket[] {
  const secret = sharedSecret();
  if (!secret) throw new Error("Admin rate-limit secret is not configured.");

  const identifiers: Array<{ type: Bucket["type"]; value: string; limit: number }> = [
    { type: "account", value: username.trim().toLowerCase(), limit: accountLimit },
  ];
  if (clientIp) identifiers.push({ type: "ip", value: clientIp, limit: ipLimit });

  return identifiers
    .map(({ type, value, limit }) => ({
      type,
      hash: createHmac("sha256", secret).update(`${type}\0${value}`).digest("hex"),
      limit,
    }))
    .sort((left, right) => left.type.localeCompare(right.type) || left.hash.localeCompare(right.hash));
}

async function ensureTable(pool: Pool) {
  if (initializedPool !== pool) {
    initializedPool = pool;
    schemaPromise = undefined;
  }
  if (!schemaPromise) {
    schemaPromise = pool.query(
      "CREATE TABLE IF NOT EXISTS `admin_login_attempts` (" +
        "`bucket_type` VARCHAR(16) NOT NULL, " +
        "`identifier_hash` CHAR(64) NOT NULL, " +
        "`attempt_count` SMALLINT UNSIGNED NOT NULL, " +
        "`window_started_at` DATETIME(6) NOT NULL, " +
        "PRIMARY KEY (`bucket_type`, `identifier_hash`), " +
        "KEY `idx_admin_login_attempts_window` (`window_started_at`)" +
        ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4",
    )
      .then(() => undefined)
      .catch((caught: unknown) => {
        schemaPromise = undefined;
        throw caught;
      });
  }
  await schemaPromise;
}

async function cleanupExpiredRows(pool: Pool) {
  cleanupCount += 1;
  if (cleanupCount % 64 !== 0) return;
  try {
    await pool.execute(
      "DELETE FROM `admin_login_attempts` " +
        "WHERE `window_started_at` < DATE_SUB(UTC_TIMESTAMP(6), INTERVAL 1 DAY) LIMIT 1000",
    );
  } catch (caught) {
    console.error(
      "Admin login rate-limit cleanup failed.",
      caught instanceof Error ? caught.name : "UnknownError",
    );
  }
}

export async function applyLoginRateLimit(
  action: "reserve" | "clear",
  username: string,
  clientIp: string,
): Promise<number> {
  const pool = getPool();
  await ensureTable(pool);
  await cleanupExpiredRows(pool);
  const buckets = makeBuckets(username, clientIp);
  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();
    if (action === "clear") {
      for (const bucket of buckets) {
        await connection.execute(
          "DELETE FROM `admin_login_attempts` WHERE `bucket_type` = ? AND `identifier_hash` = ?",
          [bucket.type, bucket.hash],
        );
      }
      await connection.commit();
      return 0;
    }

    for (const bucket of buckets) {
      await connection.execute(
        "INSERT INTO `admin_login_attempts` " +
          "(`bucket_type`, `identifier_hash`, `attempt_count`, `window_started_at`) " +
          "VALUES (?, ?, 1, UTC_TIMESTAMP(6)) " +
          "ON DUPLICATE KEY UPDATE " +
          "`attempt_count` = IF(`window_started_at` <= DATE_SUB(UTC_TIMESTAMP(6), INTERVAL 15 MINUTE), " +
          "1, LEAST(`attempt_count` + 1, 65535)), " +
          "`window_started_at` = IF(`window_started_at` <= DATE_SUB(UTC_TIMESTAMP(6), INTERVAL 15 MINUTE), " +
          "UTC_TIMESTAMP(6), `window_started_at`)",
        [bucket.type, bucket.hash],
      );
    }

    const predicates = buckets.map(() => "(`bucket_type` = ? AND `identifier_hash` = ?)").join(" OR ");
    const values = buckets.flatMap((bucket) => [bucket.type, bucket.hash]);
    const [rows] = await connection.execute<LoginAttemptRow[]>(
      "SELECT `bucket_type`, `identifier_hash`, `attempt_count`, " +
        "GREATEST(1, TIMESTAMPDIFF(SECOND, UTC_TIMESTAMP(6), " +
        "DATE_ADD(`window_started_at`, INTERVAL 15 MINUTE))) AS `retry_after` " +
        `FROM \`admin_login_attempts\` WHERE ${predicates}`,
      values,
    );
    await connection.commit();

    const blockedBuckets = rows.filter((row) => {
      const bucket = buckets.find(
        (candidate) =>
          candidate.type === row.bucket_type && candidate.hash === row.identifier_hash,
      );
      return bucket !== undefined && Number(row.attempt_count) > bucket.limit;
    });
    return blockedBuckets.reduce(
      (retryAfter, row) => Math.max(retryAfter, Number(row.retry_after)),
      0,
    );
  } catch (caught) {
    await connection.rollback();
    throw caught;
  } finally {
    connection.release();
  }
}

export function verifyInternalRateLimitSecret(received: string | null): boolean {
  const expected = sharedSecret();
  if (!expected || !received) return false;
  const expectedBytes = Buffer.from(expected);
  const receivedBytes = Buffer.from(received);
  return expectedBytes.length === receivedBytes.length && timingSafeEqual(expectedBytes, receivedBytes);
}

export function getClientIp(request: Request): string {
  const realIp = request.headers.get("x-real-ip")?.trim();
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const address = realIp || forwarded || "";
  return address.length <= 64 ? address : "";
}

export async function requestLoginRateLimit(
  action: "reserve" | "clear",
  username: string,
  clientIp: string,
): Promise<number> {
  const configuredUrl = process.env.BACKEND_API_URL?.trim();
  if (!configuredUrl) return applyLoginRateLimit(action, username, clientIp);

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
    throw new Error("Login rate-limit backend URL is invalid.");
  }

  const basicAuth =
    process.env.BACKEND_API_BASIC_AUTH?.trim() || process.env.NGROK_BASIC_AUTH?.trim();
  const separator = basicAuth?.indexOf(":") ?? -1;
  if (!basicAuth || separator < 1 || separator === basicAuth.length - 1) {
    throw new Error("Login rate-limit backend authentication is not configured.");
  }
  const secret = sharedSecret();
  if (!secret) throw new Error("Admin rate-limit secret is not configured.");

  const response = await fetch(new URL("/api/login-limit", backendUrl.origin), {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Basic ${Buffer.from(basicAuth).toString("base64")}`,
      [internalSecretHeader]: secret,
      "ngrok-skip-browser-warning": "true",
    },
    body: JSON.stringify({ action, username, clientIp }),
    cache: "no-store",
    redirect: "manual",
    signal: AbortSignal.timeout(8000),
  });

  if (response.status === 429) {
    return Math.max(1, Number(response.headers.get("Retry-After")) || windowMinutes * 60);
  }
  if (!response.ok) throw new Error(`Login rate-limit backend returned ${response.status}.`);
  return 0;
}
