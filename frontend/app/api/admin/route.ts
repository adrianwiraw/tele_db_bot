import { NextRequest, NextResponse } from "next/server";
import {
  COOKIE_NAME,
  createSession,
  getAuthenticatedUsername,
  isAuthenticated,
  SESSION_MAX_AGE_SECONDS,
  verifyAdminPassword,
} from "../../../lib/admin-auth";
import { editableEnvKeys, listEditableEnv, updateEnvValue } from "../../../lib/env-manager";
import { resetPool } from "../../../lib/database";
import { getClientIp, requestLoginRateLimit } from "../../../lib/login-rate-limit";

export const runtime = "nodejs";

function json(payload: unknown, status = 200) {
  return NextResponse.json(payload, { status, headers: { "Cache-Control": "no-store" } });
}

const vercelEnvironmentGuidance =
  "Pengaturan variabel lingkungan untuk Vercel dikelola melalui dashboard Vercel. Buka Project Settings > Environment Variables, simpan perubahan, lalu deploy ulang.";

export async function GET(request: NextRequest) {
  try {
    const action = request.nextUrl.searchParams.get("action");
    if (action === "me") {
      const username = await getAuthenticatedUsername(request);
      return json({ ok: username !== null, username });
    }
    if (!(await isAuthenticated(request))) return json({ ok: false, error: "Akses admin sudah berakhir. Silakan masuk kembali." }, 401);
    if (action === "env") return json({ ok: true, data: await listEditableEnv(true) });
    return json({ ok: false, error: "Fitur yang diminta belum tersedia." }, 404);
  } catch (caught) {
    console.error("Admin data request failed.", caught instanceof Error ? caught.name : "UnknownError");
    return json({
      ok: false,
      error: "Pengaturan belum dapat dimuat. Silakan coba lagi beberapa saat.",
    }, 500);
  }
}

export async function POST(request: NextRequest) {
  try {
  const action = request.nextUrl.searchParams.get("action");
  const body = await request.json().catch(() => ({}));

  if (action === "login") {
    const username = String(body.username || "").trim();
    const password = String(body.password || "");
    let retryAfter: number;
    try {
      retryAfter = await requestLoginRateLimit("reserve", username, getClientIp(request));
    } catch (caught) {
      console.error(
        "Admin login rate limiter failed.",
        caught instanceof Error ? caught.name : "UnknownError",
      );
      return json({
        ok: false,
        error: "Proses masuk sementara belum tersedia. Silakan coba beberapa saat lagi.",
      }, 503);
    }
    if (retryAfter > 0) {
      const response = json(
        { ok: false, error: "Terlalu banyak percobaan masuk. Silakan tunggu sebentar, lalu coba lagi." },
        429,
      );
      response.headers.set("Retry-After", String(retryAfter));
      return response;
    }
    if (!verifyAdminPassword(username, password)) {
      return json({ ok: false, error: "Nama pengguna atau kata sandi tidak sesuai." }, 401);
    }
    try {
      await requestLoginRateLimit("clear", username, getClientIp(request));
    } catch (caught) {
      console.error(
        "Admin login rate-limit reset failed.",
        caught instanceof Error ? caught.name : "UnknownError",
      );
    }
    const response = json({ ok: true, message: "Masuk sebagai admin berhasil." });
    response.cookies.set(COOKIE_NAME, await createSession(username), {
      httpOnly: true,
      sameSite: "strict",
      path: "/",
      maxAge: SESSION_MAX_AGE_SECONDS,
      secure: request.nextUrl.protocol === "https:",
    });
    return response;
  }

  if (action === "logout") {
    const response = json({ ok: true, message: "Anda telah keluar dari panel admin." });
    response.cookies.set(COOKIE_NAME, "", { httpOnly: true, path: "/", maxAge: 0 });
    return response;
  }

  if (!(await isAuthenticated(request))) return json({ ok: false, error: "Akses admin sudah berakhir. Silakan masuk kembali." }, 401);

  if (action === "env") {
    if (process.env.VERCEL === "1") {
      return json({ ok: false, error: vercelEnvironmentGuidance }, 409);
    }
    const key = String(body.key || "").trim().toUpperCase();
    const value = String(body.value ?? "");
    if (!editableEnvKeys.includes(key as (typeof editableEnvKeys)[number])) {
      return json({ ok: false, error: "Pengaturan ini tidak boleh diubah dari panel admin." }, 400);
    }
    if (/TOKEN|PASSWORD|API_KEY/.test(key) && value.trim() === "") {
      return json({ ok: false, error: "Data rahasia belum diisi." }, 400);
    }
    await updateEnvValue(key as (typeof editableEnvKeys)[number], value.trim());
    if (key.startsWith("DB_")) resetPool();
    const needsRestart = key === "TELEGRAM_BOT_TOKEN"
      || key.startsWith("GEMINI")
      || key === "ALLOWED_USER_IDS"
      || key.startsWith("DB_");
    return json({
      ok: true,
      message: `Pengaturan ${key} berhasil disimpan.`,
      restartNote: needsRestart
        ? "Mulai ulang layanan terkait agar pengaturan baru aktif."
        : undefined,
    });
  }

  return json({ ok: false, error: "Fitur yang diminta belum tersedia." }, 404);
  } catch (caught) {
    console.error("Admin API request failed.", caught instanceof Error ? caught.name : "UnknownError");
    return json({
      ok: false,
      error: "Permintaan belum dapat diproses. Silakan coba lagi beberapa saat.",
    }, 500);
  }
}
