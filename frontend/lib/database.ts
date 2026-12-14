import mysql, { Pool, RowDataPacket, ResultSetHeader } from "mysql2/promise";

declare global {
  var __telegramDbPool: Pool | undefined;
}

export function getPool(): Pool {
  if (!global.__telegramDbPool) {
    global.__telegramDbPool = mysql.createPool({
      host: process.env.DB_HOST || "localhost",
      port: Number(process.env.DB_PORT || 3306),
      user: process.env.DB_USER,
      password: process.env.DB_PASSWORD,
      database: process.env.DB_NAME,
      waitForConnections: true,
      connectionLimit: 5,
      queueLimit: 0,
      charset: "utf8mb4",
    });
  }
  return global.__telegramDbPool;
}

export function resetPool(): void {
  if (global.__telegramDbPool) {
    void global.__telegramDbPool.end().catch(() => undefined);
    global.__telegramDbPool = undefined;
  }
}

export function quoteIdentifier(identifier: string): string {
  return `\`${identifier.replace(/`/g, "``")}\``;
}

export type CustomerRow = RowDataPacket & Record<string, unknown>;
export type DatabaseResult = ResultSetHeader;
