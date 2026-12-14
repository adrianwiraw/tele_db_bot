import { createHmac, timingSafeEqual } from "node:crypto";
import { NextRequest } from "next/server";

export const COOKIE_NAME = "tele_db_admin";

function sessionSecret() {
  return process.env.ADMIN_SESSION_SECRET || process.env.ADMIN_PASSWORD || "";
}

export function verifyAdminPassword(username: string, password: string) {
  const configuredUsername = process.env.ADMIN_USERNAME || "";
  const configuredPassword = process.env.ADMIN_PASSWORD || "";
  if (!configuredUsername || !configuredPassword) return false;
  if (username.length !== configuredUsername.length) return false;
  if (password.length !== configuredPassword.length) return false;
  const usernameMatch = timingSafeEqual(Buffer.from(username), Buffer.from(configuredUsername));
  const passwordMatch = timingSafeEqual(Buffer.from(password), Buffer.from(configuredPassword));
  return usernameMatch && passwordMatch;
}

export function createSession(username: string) {
  const expiresAt = Date.now() + 8 * 60 * 60 * 1000;
  const payload = `${username}.${expiresAt}`;
  const signature = createHmac("sha256", sessionSecret()).update(payload).digest("base64url");
  return `${payload}.${signature}`;
}

export function getAuthenticatedUsername(request: NextRequest): string | null {
  const session = request.cookies.get(COOKIE_NAME)?.value;
  if (!session || !sessionSecret()) return null;
  const parts = session.split(".");
  if (parts.length !== 3) return null;
  const [username, expiresText, signature] = parts;
  const payload = `${username}.${expiresText}`;
  const expected = createHmac("sha256", sessionSecret()).update(payload).digest("base64url");
  if (signature.length !== expected.length) return null;
  if (!timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) return null;
  if (Number(expiresText) <= Date.now()) return null;
  return username;
}

export function isAuthenticated(request: NextRequest) {
  return getAuthenticatedUsername(request) !== null;
}
