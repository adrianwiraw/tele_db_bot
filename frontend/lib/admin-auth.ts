import type { NextRequest } from "next/server";

export const COOKIE_NAME = "tele_db_admin";
export const SESSION_MAX_AGE_SECONDS = 7 * 24 * 60 * 60;

function sessionSecret() {
  return process.env.ADMIN_SESSION_SECRET || process.env.ADMIN_PASSWORD || "";
}

function constantTimeEqual(left: string, right: string) {
  const encoder = new TextEncoder();
  const leftBytes = encoder.encode(left);
  const rightBytes = encoder.encode(right);
  if (leftBytes.length !== rightBytes.length) return false;
  let mismatch = 0;
  for (let index = 0; index < leftBytes.length; index += 1) {
    mismatch |= leftBytes[index] ^ rightBytes[index];
  }
  return mismatch === 0;
}

function encodeBase64Url(bytes: Uint8Array) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

async function sign(payload: string, secret: string) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload));
  return encodeBase64Url(new Uint8Array(signature));
}

export function verifyAdminPassword(username: string, password: string) {
  const configuredUsername = process.env.ADMIN_USERNAME || "";
  const configuredPassword = process.env.ADMIN_PASSWORD || "";
  if (!configuredUsername || !configuredPassword) return false;
  const usernameMatch = constantTimeEqual(username, configuredUsername);
  const passwordMatch = constantTimeEqual(password, configuredPassword);
  return usernameMatch && passwordMatch;
}

export async function createSession(username: string) {
  const expiresAt = Date.now() + SESSION_MAX_AGE_SECONDS * 1000;
  const payload = `${username}.${expiresAt}`;
  const signature = await sign(payload, sessionSecret());
  return `${payload}.${signature}`;
}

export async function getAuthenticatedUsername(request: NextRequest): Promise<string | null> {
  const session = request.cookies.get(COOKIE_NAME)?.value;
  if (!session || !sessionSecret()) return null;
  const parts = session.split(".");
  if (parts.length !== 3) return null;
  const [username, expiresText, signature] = parts;
  const payload = `${username}.${expiresText}`;
  const expiresAt = Number(expiresText);
  if (!Number.isSafeInteger(expiresAt) || expiresAt <= Date.now()) return null;
  const expected = await sign(payload, sessionSecret());
  if (!constantTimeEqual(signature, expected)) return null;
  return username;
}

export async function isAuthenticated(request: NextRequest) {
  return (await getAuthenticatedUsername(request)) !== null;
}
