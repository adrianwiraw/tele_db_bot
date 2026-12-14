import { NextRequest, NextResponse } from "next/server";
import { COOKIE_NAME, createSession, getAuthenticatedUsername, isAuthenticated, verifyAdminPassword } from "../../../lib/admin-auth";
import { editableEnvKeys, listEditableEnv, updateEnvValue } from "../../../lib/env-manager";
import { resetPool } from "../../../lib/database";

export const runtime = "nodejs";

function json(payload: unknown, status = 200) {
  return NextResponse.json(payload, { status, headers: { "Cache-Control": "no-store" } });
}

const vercelEnvironmentGuidance =
  "Deployment Vercel mengelola environment variable dari Project Settings > Environment Variables. Simpan perubahan di sana lalu redeploy.";

let nextGeminiApiKeyIndex = 0;

function getGeminiApiKeys() {
  const keys = Array.from({ length: 5 }, (_, index) =>
    (process.env[`GEMINI_API_KEY_${index + 1}`] || "").trim(),
  ).filter((key) => key && !/ganti|yourgemini/i.test(key));
  const legacyKey = (process.env.GEMINI_API_KEY || "").trim();
  if (legacyKey && !/ganti|yourgemini/i.test(legacyKey)) keys.push(legacyKey);
  return [...new Set(keys)];
}

function isQuotaFailure(
  status: number,
  payload: { error?: { status?: string; message?: string } } | null,
) {
  const detail = `${payload?.error?.status || ""} ${payload?.error?.message || ""}`.toLowerCase();
  return status === 429 || /quota|resource_exhausted|rate.?limit|limit exceeded|requests per day/.test(detail);
}

function shouldTryNextGeminiKey(
  status: number,
  payload: { error?: { status?: string; message?: string } } | null,
) {
  return isQuotaFailure(status, payload) || status === 401 || status === 403 || status >= 500;
}

function friendlyGeminiError(kind: "quota" | "configuration" | "unavailable") {
  if (kind === "quota") {
    return "Asisten sedang mencapai batas penggunaan. Silakan coba kembali nanti atau periksa kuota layanan.";
  }
  if (kind === "configuration") {
    return "Asisten belum dapat digunakan. Silakan periksa konfigurasi layanan Gemini.";
  }
  return "Maaf, asisten sedang mengalami kendala. Silakan coba kembali beberapa saat lagi.";
}

export async function GET(request: NextRequest) {
  try {
    const action = request.nextUrl.searchParams.get("action");
    if (action === "me") {
      const username = getAuthenticatedUsername(request);
      return json({ ok: username !== null, username });
    }
    if (!isAuthenticated(request)) return json({ ok: false, error: "Akses admin sudah berakhir. Silakan masuk kembali." }, 401);
    if (action === "env") return json({ ok: true, data: await listEditableEnv(true) });
    return json({ ok: false, error: "Permintaan tidak dikenali." }, 404);
  } catch (caught) {
    console.error("Admin data request failed.", caught instanceof Error ? caught.name : "UnknownError");
    return json({
      ok: false,
      error: "Pengaturan belum dapat dimuat. Silakan coba kembali.",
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
    if (!verifyAdminPassword(username, password)) {
      return json({ ok: false, error: "Nama pengguna atau kata sandi tidak sesuai." }, 401);
    }
    const response = json({ ok: true, message: "Masuk sebagai admin berhasil." });
    response.cookies.set(COOKIE_NAME, createSession(username), {
      httpOnly: true,
      sameSite: "strict",
      path: "/",
      maxAge: 8 * 60 * 60,
    });
    return response;
  }

  if (action === "logout") {
    const response = json({ ok: true, message: "Anda telah keluar dari panel admin." });
    response.cookies.set(COOKIE_NAME, "", { httpOnly: true, path: "/", maxAge: 0 });
    return response;
  }

  if (!isAuthenticated(request)) return json({ ok: false, error: "Akses admin sudah berakhir. Silakan masuk kembali." }, 401);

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
      message: `Pengaturan ${key} berhasil diperbarui.`,
      restartNote: needsRestart
        ? "Mulai ulang layanan terkait agar pengaturan baru aktif."
        : undefined,
    });
  }

  if (action === "chat") {
    const message = String(body.message || "").trim();
    if (!message) return json({ ok: false, error: "Tuliskan pertanyaan atau perintah terlebih dahulu." }, 400);

    const envCommand = message.match(/^(?:ubah|ganti|set)\s+([A-Z][A-Z0-9_]*)\s+(?:jadi|menjadi|=)\s+(.+)$/i);
    if (envCommand) {
      const [, key, value] = envCommand;
      if (!editableEnvKeys.includes(key.toUpperCase() as (typeof editableEnvKeys)[number])) {
        return json({ ok: false, error: "Pengaturan ini tidak boleh diubah dari panel admin." }, 400);
      }
      if (process.env.VERCEL === "1") {
        return json({
          ok: true,
          message: `${vercelEnvironmentGuidance} Variabel ${key.toUpperCase()} belum diubah.`,
        });
      }
      await updateEnvValue(key.toUpperCase() as (typeof editableEnvKeys)[number], value.trim());
      if (key.toUpperCase().startsWith("DB_")) resetPool();
      return json({
        ok: true,
        message: `Pengaturan ${key.toUpperCase()} berhasil diperbarui.`,
        restartNote: "Mulai ulang layanan terkait agar pengaturan baru aktif.",
      });
    }

    if (/^(list|daftar|lihat|tampilkan)\s*(pengaturan|konfigurasi|lingkungan)?$/i.test(message)) {
      return json({ ok: true, data: await listEditableEnv(true), message: "Daftar pengaturan" });
    }

    const apiKeys = getGeminiApiKeys();
    if (apiKeys.length === 0) {
      return json({ ok: false, error: friendlyGeminiError("configuration") }, 503);
    }

    const model = process.env.GEMINI_MODEL || "gemini-3-flash-preview";
    const envSummary = (await listEditableEnv(true))
      .map((item) => `${item.key}=${item.value || "(kosong)"}`)
      .join("\n");
    const systemInstruction = [
      "Kamu adalah asisten admin yang hangat, sopan, ramah, ringkas, dan profesional.",
      'Gunakan sapaan "Bapak/Ibu" bila terasa alami.',
      "Layani sapaan, percakapan ringan, ucapan terima kasih, pertanyaan umum, dan permintaan penjelasan dengan natural.",
      "Tugas utamamu khusus membantu admin mengelola pengaturan aplikasi.",
      "Jika aplikasi berjalan di Vercel, arahkan perubahan environment ke Project Settings > Environment Variables lalu redeploy; jangan mengklaim sudah mengubah nilainya.",
      "Jangan mengelola atau mengubah data pelanggan melalui percakapan ini; dashboard melakukan pengelolaan data pelanggan secara terpisah.",
      "Jawab singkat untuk percakapan biasa; jawab faktual dan langkah demi langkah untuk tugas konfigurasi.",
      "Jika maksud admin belum jelas, ajukan satu pertanyaan singkat untuk mengarahkan kebutuhan.",
      "Jangan mengarang informasi, hasil perubahan, maupun keberhasilan tindakan.",
      "Jangan menampilkan atau mengulang nilai rahasia secara lengkap.",
      "Gunakan bahasa pelanggan yang hangat dan hindari istilah teknis internal yang tidak diperlukan.",
      "Daftar pengaturan yang boleh digunakan: " + editableEnvKeys.join(", "),
      "Untuk permintaan perubahan pengaturan yang jelas, jawab hanya JSON:",
      '{"action":"update_env","key":"NAMA_KEY","value":"nilai_baru"}',
      "Untuk permintaan daftar pengaturan, jawab hanya JSON:",
      '{"action":"list_env"}',
      "Untuk percakapan biasa, jawab sebagai teks biasa.",
      "Ringkasan pengaturan saat ini dengan data rahasia yang sudah disamarkan:",
      envSummary,
    ].join("\n");

    let payload: {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    } | null = null;
    const startIndex = nextGeminiApiKeyIndex % apiKeys.length;
    for (let attempt = 0; attempt < apiKeys.length; attempt += 1) {
      const keyIndex = (startIndex + attempt) % apiKeys.length;
      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-goog-api-key": apiKeys[keyIndex],
          },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: systemInstruction }] },
            contents: [{ role: "user", parts: [{ text: message }] }],
            generationConfig: { temperature: 0.2, maxOutputTokens: 700 },
          }),
        },
      );
      const responsePayload = await response.json().catch(() => null);
      if (response.ok) {
        payload = responsePayload;
        nextGeminiApiKeyIndex = (keyIndex + 1) % apiKeys.length;
        break;
      }

      const quotaFailure = isQuotaFailure(response.status, responsePayload);
      const configurationFailure = response.status === 401 || response.status === 403;
      console.warn("Gemini admin request failed for key slot %d (HTTP %d).", keyIndex + 1, response.status);
      if (!shouldTryNextGeminiKey(response.status, responsePayload) || attempt === apiKeys.length - 1) {
        const kind = quotaFailure ? "quota" : configurationFailure ? "configuration" : "unavailable";
        return json({ ok: false, error: friendlyGeminiError(kind) }, quotaFailure ? 429 : 503);
      }
    }

    if (!payload) {
      return json({ ok: false, error: friendlyGeminiError("unavailable") }, 502);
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
            return json({ ok: true, data: await listEditableEnv(true), message: "Daftar pengaturan" });
          }
          if (intent.action === "update_env" && intent.key && intent.value !== undefined) {
            const key = intent.key.trim().toUpperCase();
            if (!editableEnvKeys.includes(key as (typeof editableEnvKeys)[number])) {
              return json({ ok: false, error: "Kunci environment tidak diizinkan." }, 400);
            }
            if (process.env.VERCEL === "1") {
              return json({
                ok: true,
                message: `${vercelEnvironmentGuidance} Variabel ${key} belum diubah.`,
              });
            }
            await updateEnvValue(key as (typeof editableEnvKeys)[number], intent.value.trim());
            if (key.startsWith("DB_")) resetPool();
            return json({
              ok: true,
              message: `Pengaturan ${key} berhasil diperbarui.`,
              restartNote: "Mulai ulang layanan terkait agar pengaturan baru aktif.",
            });
          }
        } catch {
          // Treat malformed Gemini JSON as normal text.
        }
      }
      return json({ ok: true, message: text || "Asisten belum memberikan jawaban." });
  }

  return json({ ok: false, error: "Permintaan tidak dikenali." }, 404);
  } catch (caught) {
    console.error("Admin API request failed.", caught instanceof Error ? caught.name : "UnknownError");
    return json({
      ok: false,
      error: "Permintaan belum dapat diproses. Silakan coba kembali beberapa saat lagi.",
    }, 500);
  }
}
