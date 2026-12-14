import { NextRequest, NextResponse } from "next/server";
import { COOKIE_NAME, createSession, isAuthenticated, verifyAdminPassword } from "../../../lib/admin-auth";
import { editableEnvKeys, listEditableEnv, updateEnvValue } from "../../../lib/env-manager";
import { resetPool } from "../../../lib/database";

export const runtime = "nodejs";

function json(payload: unknown, status = 200) {
  return NextResponse.json(payload, { status, headers: { "Cache-Control": "no-store" } });
}

export async function GET(request: NextRequest) {
  const action = request.nextUrl.searchParams.get("action");
  if (action === "me") return json({ ok: isAuthenticated(request) });
  if (!isAuthenticated(request)) return json({ ok: false, error: "Sesi admin tidak valid." }, 401);
  if (action === "env") return json({ ok: true, data: await listEditableEnv(true) });
  return json({ ok: false, error: "Aksi tidak ditemukan." }, 404);
}

export async function POST(request: NextRequest) {
  const action = request.nextUrl.searchParams.get("action");
  const body = await request.json().catch(() => ({}));

  if (action === "login") {
    const username = String(body.username || "").trim();
    const password = String(body.password || "");
    if (!verifyAdminPassword(username, password)) {
      return json({ ok: false, error: "Username atau password salah." }, 401);
    }
    const response = json({ ok: true, message: "Login admin berhasil." });
    response.cookies.set(COOKIE_NAME, createSession(username), {
      httpOnly: true,
      sameSite: "strict",
      path: "/",
      maxAge: 8 * 60 * 60,
    });
    return response;
  }

  if (action === "logout") {
    const response = json({ ok: true, message: "Sesi admin diakhiri." });
    response.cookies.set(COOKIE_NAME, "", { httpOnly: true, path: "/", maxAge: 0 });
    return response;
  }

  if (!isAuthenticated(request)) return json({ ok: false, error: "Sesi admin tidak valid." }, 401);

  if (action === "env") {
    const key = String(body.key || "").trim().toUpperCase();
    const value = String(body.value ?? "");
    if (!editableEnvKeys.includes(key as (typeof editableEnvKeys)[number])) {
      return json({ ok: false, error: "Kunci environment tidak diizinkan." }, 400);
    }
    if (/TOKEN|PASSWORD|API_KEY/.test(key) && value.trim() === "") {
      return json({ ok: false, error: "Nilai rahasia tidak boleh kosong." }, 400);
    }
    await updateEnvValue(key as (typeof editableEnvKeys)[number], value.trim());
    if (key.startsWith("DB_")) resetPool();
    const needsRestart = key === "TELEGRAM_BOT_TOKEN"
      || key.startsWith("GEMINI")
      || key === "ALLOWED_USER_IDS"
      || key.startsWith("DB_");
    return json({
      ok: true,
      message: `Konfigurasi ${key} berhasil diperbarui.`,
      restartNote: needsRestart
        ? "Restart container terkait agar konfigurasi baru aktif."
        : undefined,
    });
  }

  if (action === "chat") {
    const message = String(body.message || "").trim();
    if (!message) return json({ ok: false, error: "Pesan kosong." }, 400);

    const envCommand = message.match(/^(?:ubah|ganti|set)\s+([A-Z][A-Z0-9_]*)\s+(?:jadi|menjadi|=)\s+(.+)$/i);
    if (envCommand) {
      const [, key, value] = envCommand;
      if (!editableEnvKeys.includes(key.toUpperCase() as (typeof editableEnvKeys)[number])) {
        return json({ ok: false, error: "Kunci environment tidak diizinkan." }, 400);
      }
      await updateEnvValue(key.toUpperCase() as (typeof editableEnvKeys)[number], value.trim());
      if (key.toUpperCase().startsWith("DB_")) resetPool();
      return json({
        ok: true,
        message: `Konfigurasi ${key.toUpperCase()} berhasil diperbarui.`,
        restartNote: "Restart container terkait agar konfigurasi baru aktif.",
      });
    }

    if (/^(list|daftar|tampilkan)\s*(env|environment|konfigurasi)?$/i.test(message)) {
      return json({ ok: true, data: await listEditableEnv(true), message: "Daftar environment" });
    }

    let apiKey = "";
    for (let index = 1; index <= 5; index += 1) {
      const candidate = process.env[`GEMINI_API_KEY_${index}`] || "";
      if (candidate && !candidate.includes("GANTI") && !candidate.includes("YourGemini")) {
        apiKey = candidate;
        break;
      }
    }
    apiKey = apiKey || process.env.GEMINI_API_KEY || "";
    if (!apiKey) {
      return json({ ok: false, error: "GEMINI_API_KEY belum tersedia pada environment." }, 503);
    }

    const model = process.env.GEMINI_MODEL || "gemini-3-flash-preview";
    const envSummary = (await listEditableEnv(true))
      .map((item) => `${item.key}=${item.value || "(kosong)"}`)
      .join("\n");
    const systemInstruction = [
      "Anda adalah asisten admin frontend Telegram Database.",
      "Jawab singkat, jelas, dan dalam Bahasa Indonesia.",
      "Bantu mengelola data pelanggan dan environment.",
      "Jangan pernah menampilkan atau mengulang nilai rahasia tanpa disamarkan.",
      "Daftar kunci environment yang boleh digunakan:",
      editableEnvKeys.join(", "),
      'Untuk permintaan perubahan environment yang jelas, jawab hanya JSON: {"action":"update_env","key":"NAMA_KEY","value":"nilai_baru"}',
      'Untuk permintaan daftar environment, jawab hanya JSON: {"action":"list_env"}',
      "Untuk percakapan biasa, jawab sebagai teks biasa.",
      "Environment saat ini:",
      envSummary,
    ].join("\n");

    try {
      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-goog-api-key": apiKey,
          },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: systemInstruction }] },
            contents: [{ role: "user", parts: [{ text: message }] }],
            generationConfig: { temperature: 0.2, maxOutputTokens: 700 },
          }),
        },
      );
      const payload = await response.json();
      if (!response.ok) {
        const detail = payload.error?.message || `Gemini gagal dengan status ${response.status}.`;
        return json({ ok: false, error: detail }, response.status);
      }
      const text = payload.candidates?.[0]?.content?.parts
        ?.map((part: { text?: string }) => part.text || "")
        .join("")
        .trim() || "";
      const jsonMatch = text.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        try {
          const intent = JSON.parse(jsonMatch[0]) as { action?: string; key?: string; value?: string };
          if (intent.action === "list_env") {
            return json({ ok: true, data: await listEditableEnv(true), message: "Daftar environment" });
          }
          if (intent.action === "update_env" && intent.key && intent.value !== undefined) {
            const key = intent.key.trim().toUpperCase();
            if (!editableEnvKeys.includes(key as (typeof editableEnvKeys)[number])) {
              return json({ ok: false, error: "Kunci environment tidak diizinkan." }, 400);
            }
            await updateEnvValue(key as (typeof editableEnvKeys)[number], intent.value.trim());
            if (key.startsWith("DB_")) resetPool();
            return json({
              ok: true,
              message: `Konfigurasi ${key} berhasil diperbarui.`,
              restartNote: "Restart container terkait agar konfigurasi baru aktif.",
            });
          }
        } catch {
          // Treat malformed Gemini JSON as normal text.
        }
      }
      return json({ ok: true, message: text || "Gemini tidak memberikan respons." });
    } catch (caught) {
      return json({
        ok: false,
        error: caught instanceof Error ? caught.message : "Koneksi ke Gemini gagal.",
      }, 502);
    }
  }

  return json({ ok: false, error: "Aksi tidak ditemukan." }, 404);
}
