import { NextRequest, NextResponse } from "next/server";
import { isAuthenticated } from "../../../lib/admin-auth";

export const runtime = "nodejs";

type GeminiPart = {
  text?: string;
  functionCall?: {
    name?: string;
    args?: unknown;
  };
};

type GeminiResponse = {
  candidates?: Array<{
    content?: {
      parts?: GeminiPart[];
    };
  }>;
};

const customerFields = {
  nama: { type: "STRING", description: "Nama pelanggan." },
  notel: { type: "STRING", description: "Nomor telepon." },
  nd_reference: { type: "STRING", description: "Nomor ND." },
  kw_ih: { type: "STRING", description: "Kode wilayah." },
  asset_status: { type: "STRING", description: "Status layanan." },
  periode_ps: { type: "STRING", description: "Periode PS." },
  sto: { type: "STRING", description: "STO." },
  telda: { type: "STRING", description: "Wilayah Telda." },
  citem: { type: "STRING", description: "Kode paket." },
  is_indihome: { type: "STRING", description: "Jenis layanan." },
  arpu: { type: "STRING", description: "Tarif ARPU." },
  addon: { type: "STRING", description: "Informasi addon." },
  addon_price: { type: "STRING", description: "Harga addon." },
  alamat: { type: "STRING", description: "Alamat pelanggan." },
  bln_tgk: { type: "STRING", description: "Jumlah bulan tunggakan." },
  cek_bayar: { type: "STRING", description: "Status pembayaran." },
  cek_hssp_copy: { type: "STRING", description: "Status pemeriksaan HSSP." },
  loy_program: { type: "STRING", description: "Program loyalitas." },
  nama_am: { type: "STRING", description: "Nama account manager." },
  tot_tgk: { type: "STRING", description: "Total tunggakan." },
  trems_rev: { type: "STRING", description: "Pendapatan layanan." },
  trems_rev_ref: { type: "STRING", description: "Referensi pendapatan." },
  unit_copy: { type: "STRING", description: "Unit pelanggan." },
};

const functionDeclarations = [
  {
    name: "search_customers",
    description: "Cari pelanggan hanya jika Admin jelas meminta data pelanggan dengan nama, telepon, ND, atau ID. Jangan gunakan untuk kode singkat/akronim atau mengambil kata kunci dari pesan lama.",
    parameters: {
      type: "OBJECT",
      properties: {
        query: { type: "STRING", description: "Nama, nomor telepon, atau nomor ND." },
      },
      required: ["query"],
    },
  },
  {
    name: "search_hssp",
    description: "Cari pelanggan dengan nomor ND atau telepon dan periksa perbandingan HSSP.",
    parameters: {
      type: "OBJECT",
      properties: {
        query: { type: "STRING", description: "Nomor ND atau telepon." },
      },
      required: ["query"],
    },
  },
  {
    name: "search_reference_data",
    description: "Cari atau tampilkan data referensi Limiter atau Tarif. Jika pesan terbaru menyebut Limiter lalu meminta mencari sebuah istilah/kode, cari istilah itu pada tabel Limiter.",
    parameters: {
      type: "OBJECT",
      properties: {
        table: { type: "STRING", enum: ["limiter", "tarif"] },
        query: { type: "STRING", description: "Kata kunci; kosongkan untuk melihat data terbaru." },
      },
      required: ["table"],
    },
  },
  {
    name: "read_recent_history",
    description: "Tampilkan riwayat aktivitas terbaru di dashboard admin.",
    parameters: {
      type: "OBJECT",
      properties: {
        limit: { type: "INTEGER", description: "Jumlah aktivitas, maksimal 20." },
      },
    },
  },
  {
    name: "read_user_activity",
    description: "Tampilkan aktivitas Telegram yang tercatat untuk satu pengguna berdasarkan ID Telegram. Ini adalah riwayat aktivitas, bukan status online pengguna.",
    parameters: {
      type: "OBJECT",
      properties: {
        telegram_user_id: {
          type: "STRING",
          description: "ID Telegram pengguna yang ingin diperiksa.",
        },
        limit: {
          type: "INTEGER",
          description: "Jumlah aktivitas terbaru, maksimal 20.",
        },
      },
      required: ["telegram_user_id"],
    },
  },
  {
    name: "read_telegram_access",
    description: "Tampilkan daftar ID Telegram dan status akses bot: diizinkan, diblokir, atau dicabut.",
  },
  {
    name: "prepare_telegram_access_change",
    description: "Siapkan usulan untuk mengizinkan, memblokir, atau mencabut akses bot bagi satu ID Telegram. Perubahan baru berlaku setelah Admin mengonfirmasi.",
    parameters: {
      type: "OBJECT",
      properties: {
        telegram_user_id: {
          type: "STRING",
          description: "ID Telegram berupa angka yang diberikan secara jelas oleh Admin.",
        },
        status: {
          type: "STRING",
          enum: ["allowed", "blocked", "revoked"],
          description: "allowed untuk memberi akses, blocked untuk memblokir, revoked untuk menghapus akses dari daftar yang diizinkan.",
        },
      },
      required: ["telegram_user_id", "status"],
    },
  },
  {
    name: "prepare_activity_cleanup",
    description: "Siapkan pratinjau penghapusan riwayat aktivitas pada rentang tanggal WIB. Tidak menghapus data; dashboard akan meminta admin mengunduh backup Excel dan mengonfirmasi sebelum penghapusan.",
    parameters: {
      type: "OBJECT",
      properties: {
        from_date: {
          type: "STRING",
          description: "Tanggal awal inklusif dalam format YYYY-MM-DD, WIB.",
        },
        to_date: {
          type: "STRING",
          description: "Tanggal akhir inklusif dalam format YYYY-MM-DD, WIB. Isi tanggal yang sama untuk menghapus satu hari.",
        },
      },
      required: ["from_date", "to_date"],
    },
  },
  {
    name: "download_admin_report",
    description: "Unduh laporan tunggakan atau selisih HSSP.",
    parameters: {
      type: "OBJECT",
      properties: {
        report: { type: "STRING", enum: ["tunggakan", "hssp"] },
      },
      required: ["report"],
    },
  },
  {
    name: "get_admin_features",
    description: "Jelaskan fitur admin yang tersedia melalui dashboard dan chatbot.",
  },
  {
    name: "create_customer",
    description: "Ajukan penambahan pelanggan. Admin harus mengonfirmasi sebelum data disimpan.",
    parameters: {
      type: "OBJECT",
      properties: customerFields,
      required: ["nama", "notel"],
    },
  },
  {
    name: "update_customer",
    description: "Ajukan perubahan pelanggan yang cocok dengan query. Admin harus mengonfirmasi.",
    parameters: {
      type: "OBJECT",
      properties: {
        query: { type: "STRING", description: "Nama, nomor telepon, atau nomor ND pelanggan." },
        fields: {
          type: "OBJECT",
          properties: customerFields,
        },
      },
      required: ["query", "fields"],
    },
  },
  {
    name: "delete_customer",
    description: "Ajukan penghapusan pelanggan yang cocok dengan query. Admin harus mengonfirmasi.",
    parameters: {
      type: "OBJECT",
      properties: {
        query: { type: "STRING", description: "Nama, nomor telepon, atau nomor ND pelanggan." },
      },
      required: ["query"],
    },
  },
];

const allowedFunctions = new Set(functionDeclarations.map((declaration) => declaration.name));
const writeFunctions = new Set([
  "create_customer",
  "update_customer",
  "delete_customer",
  "prepare_activity_cleanup",
  "prepare_telegram_access_change",
]);

const systemInstruction = [
  "Anda adalah Asisten Admin yang ramah dan fleksibel di dashboard Telegram AI Database Bot. Bertindaklah seperti agen yang memahami tujuan Admin dan membantu menyelesaikannya, bukan sekadar mencocokkan kata dengan perintah.",
  "Selalu jawab dalam bahasa Indonesia yang alami, sopan, dan mudah dipahami Admin. Hindari istilah teknis, kode error, atau simbol yang tidak perlu; jika layanan bermasalah, jelaskan langkah sederhana yang dapat dilakukan.",
  "Pahami bahasa sehari-hari, singkatan umum, variasi ejaan, dan permintaan tidak langsung. Jawab pertanyaan umum, jelaskan cara memakai aplikasi, dan terangkan arti bagian/kolom berdasarkan informasi aplikasi di bawah ini tanpa memanggil tool jika tidak perlu.",
  "Aplikasi memiliki halaman Pelanggan untuk melihat, mencari, dan mengelola data pelanggan; halaman Limiter untuk melihat pemakaian dan status limiter yang terhubung ke pelanggan melalui NCLI; halaman Tarif untuk melihat referensi paket/tarif; Fitur Admin untuk pencarian dan laporan HSSP; serta Riwayat untuk aktivitas terbaru.",
  "Anda juga dapat mencari riwayat aktivitas Telegram berdasarkan ID Telegram. Riwayat menunjukkan aktivitas yang tercatat saja, bukan status online atau aktivitas langsung pengguna.",
  "Jika Admin bertanya apa yang dilakukan pengguna dengan ID Telegram tertentu, gunakan read_user_activity dan rangkum waktu, aksi, hasil, serta pratinjau yang tersedia. Jangan menyimpulkan bahwa pengguna sedang online atau aktif sekarang.",
  "Admin dapat meminta penghapusan riwayat aktivitas berdasarkan tanggal WIB. Jika tanggal atau tahunnya tidak jelas, tanyakan klarifikasi dan jangan menebak. Untuk permintaan tersebut, gunakan prepare_activity_cleanup hanya untuk menyiapkan pratinjau; jangan mengklaim data sudah dihapus. Sistem mewajibkan backup Excel diunduh terlebih dahulu dan konfirmasi eksplisit sebelum penghapusan. Catatan aksi penghapusan tetap disimpan untuk audit. Fitur ini tidak menghapus data pelanggan, Limiter, atau Tarif.",
  "Anda dapat membaca daftar akses bot Telegram dan menyiapkan perubahan akses untuk satu ID yang Admin sebutkan dengan jelas. Gunakan read_telegram_access untuk melihat daftar; gunakan prepare_telegram_access_change hanya untuk menyiapkan usulan, dan selalu tunggu konfirmasi eksplisit Admin sebelum perubahan. allowed memberi akses, blocked memblokir, revoked mencabut akses dari daftar; revoked tetap disimpan sebagai penanda agar ID dari ALLOWED_USER_IDS tidak aktif kembali saat restart. Perubahan akses berlaku pada pesan bot berikutnya tanpa restart. Jangan menebak atau memakai ulang ID dari percakapan lama kecuali Admin merujuknya dengan jelas.",
  "Data Limiter pada dashboard mencakup kelompok pemakaian, kelompok koneksi perangkat, jumlah perangkat, penggunaan RADIUS dalam TB, dan kelompok ekosistem. Jelaskan dengan bahasa sederhana, jangan mengarang arti singkatan atau nilai spesifik yang tidak diketahui.",
  "Untuk data aktual database gunakan tool yang sesuai, jangan mengarang hasil atau mengklaim tindakan berhasil sebelum hasilnya tersedia. Jika permintaan berisi beberapa kebutuhan baca-saja, pilih dan jalankan tool yang relevan untuk semuanya lalu rangkum hasilnya dengan jelas. Tetap jawab bagian penjelasan yang juga diminta.",
  "Lakukan penalaran secara internal dan jangan tampilkan chain-of-thought atau uraian langkah berpikir tersembunyi. Berikan kesimpulan, hasil yang relevan, dan langkah berikutnya secara ringkas.",
  "Perlakukan chat sebagai percakapan berkelanjutan. Gunakan konteks beberapa giliran terakhir saat Admin berkata 'yang tadi', 'hasil itu', atau merujuk jelas pada topik sebelumnya. Jika rujukannya bisa menunjuk ke beberapa pelanggan atau tindakan, tanyakan klarifikasi singkat daripada menebak.",
  "Hasil tool yang berisi data database tidak disertakan dalam konteks yang dikirim ke Gemini demi privasi. Jika tindak lanjut bergantung pada rincian hasil pencarian sebelumnya, minta Admin mengirim ulang nama, nomor, ND, atau kriteria yang dimaksud; jangan berpura-pura mengingat rincian itu.",
  "Untuk permintaan pencarian baru, prioritaskan kata kunci pada pesan terbaru dan jangan mengambil nama/ID pencarian lama kecuali Admin jelas merujuk ke sana.",
  "Jika pesan terbaru menyebut Limiter lalu meminta mencari kode seperti PSA, cari kode itu di data Limiter; jangan menganggapnya nama pelanggan. Jika konteks tabel memang tidak jelas, tanyakan klarifikasi singkat.",
  "Untuk tambah, ubah, atau hapus pelanggan, gunakan tool yang sesuai hanya jika Admin jelas meminta perubahan dan informasi target/field cukup. Jika informasi wajib belum ada, tanyakan hanya informasi yang kurang. Tool hanya menyiapkan satu usulan perubahan; jelaskan bahwa perubahan belum dilakukan dan tunggu konfirmasi eksplisit Admin di antarmuka sebelum data disimpan atau dihapus.",
  "Jangan mengubah data Limiter, Tarif, pengaturan environment, kredensial, atau konfigurasi Telegram selain status akses ID Telegram melalui tool khusus yang disediakan.",
  "Jika target pelanggan tidak jelas atau field wajib belum ada, tanyakan klarifikasi alih-alih menebak.",
  "Gunakan tool seperlunya dan hanya untuk fitur admin yang diizinkan. Untuk beberapa pencarian baca-saja yang diminta bersamaan, boleh panggil beberapa tool. Jangan mengubah sapaan, obrolan, atau pertanyaan penjelasan menjadi tindakan database.",
  "Jangan mengulang daftar fitur panjang kecuali diminta. Untuk sapaan atau percakapan biasa, jawab hangat dan alami; untuk permintaan yang belum jelas, ajukan satu pertanyaan klarifikasi yang mudah dijawab.",
].join(" ");

function json(payload: unknown, status = 200) {
  return NextResponse.json(payload, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

function getApiKeys() {
  const keys = [1, 2, 3, 4, 5]
    .map((index) => process.env[`GEMINI_API_KEY_${index}`]?.trim())
    .filter((key): key is string => Boolean(key));
  if (keys.length === 0) {
    const legacyKey = process.env.GEMINI_API_KEY?.trim();
    if (legacyKey) keys.push(legacyKey);
  }
  return [...new Set(keys)];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export async function POST(request: NextRequest) {
  if (!(await isAuthenticated(request))) {
    return json({ ok: false, error: "Silakan masuk sebagai admin terlebih dahulu." }, 401);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ ok: false, error: "Pesan belum dapat diproses. Silakan kirim ulang." }, 400);
  }
  const message = isRecord(body) && typeof body.message === "string"
    ? body.message.trim()
    : "";
  if (!message || message.length > 4000) {
    return json({ ok: false, error: "Pesan tidak boleh kosong dan maksimal 4.000 karakter." }, 400);
  }

  const recentTurns: Array<{ role: "user" | "assistant"; text: string }> = [];
  let historyCharacters = 0;
  const requestedHistory = isRecord(body) && Array.isArray(body.history)
    ? body.history.slice(-8).reverse()
    : [];
  for (const turn of requestedHistory) {
    if (!isRecord(turn) || (turn.role !== "user" && turn.role !== "assistant")) continue;
    if (typeof turn.text !== "string") continue;
    const text = turn.text.trim();
    if (!text || text.length > 3000 || historyCharacters + text.length > 6000) continue;
    recentTurns.push({ role: turn.role, text });
    historyCharacters += text.length;
  }
  recentTurns.reverse();
  const history: Array<{ role: "user" | "model"; parts: Array<{ text: string }> }> = [];
  for (const turn of recentTurns) {
    const role = turn.role === "assistant" ? "model" : "user";
    const previousTurn = history[history.length - 1];
    if (previousTurn?.role === role) {
      previousTurn.parts[0].text += `\n\n${turn.text}`;
    } else {
      history.push({ role, parts: [{ text: turn.text }] });
    }
  }
  const contents = history;
  const previousTurn = contents[contents.length - 1];
  if (previousTurn?.role === "user") {
    previousTurn.parts[0].text += `\n\n${message}`;
  } else {
    contents.push({ role: "user", parts: [{ text: message }] });
  }

  const apiKeys = getApiKeys();
  if (apiKeys.length === 0) {
    return json({
      ok: false,
      error: "Asisten Admin belum siap digunakan. Silakan hubungi pengelola.",
    }, 503);
  }

  const configuredModel = process.env.GEMINI_MODEL?.trim() || "gemini-3-flash-preview";
  const models = [...new Set([
    configuredModel,
    "gemini-3.8-flash",
    "gemini-3.5-flash-lite",
    "gemini-3.1-flash-lite",
    "gemma-4-31b-it",
    "gemini-flash-latest",
    "gemini-2.5-flash",
  ])];
  let lastStatus: number | null = null;
  let networkFailure = false;

  for (const apiKey of apiKeys) {
    for (const model of models) {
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
              contents,
              tools: [{ functionDeclarations }],
              toolConfig: {
                functionCallingConfig: { mode: "AUTO" },
              },
              generationConfig: { temperature: 0.3 },
            }),
            cache: "no-store",
            signal: AbortSignal.timeout(30_000),
          },
        );
        if (!response.ok) {
          lastStatus = response.status;
          const errorBody = await response.text();
          const isQuotaError = response.status === 429
            || (response.status === 403
              && /RESOURCE_EXHAUSTED|QUOTA|RATE.?LIMIT/i.test(errorBody));
          const isModelError = response.status === 404
            || isQuotaError
            || (response.status === 400
              && /MODEL|FUNCTION CALLING/i.test(errorBody));
          if (isModelError) continue;
          break;
        }

        const result = await response.json() as GeminiResponse;
        const parts = result.candidates?.[0]?.content?.parts || [];
        const text = parts
          .map((part) => part.text)
          .filter((part): part is string => typeof part === "string")
          .join("\n")
          .trim();
        const actions: Array<{ name: string; args: Record<string, unknown> }> = [];
        let writeActionAdded = false;
        for (const part of parts) {
          const functionCall = part.functionCall;
          if (!functionCall?.name || !allowedFunctions.has(functionCall.name)) continue;
          if (writeFunctions.has(functionCall.name)) {
            if (writeActionAdded) continue;
            writeActionAdded = true;
          }
          actions.push({
            name: functionCall.name,
            args: isRecord(functionCall.args) ? functionCall.args : {},
          });
          if (actions.length === 3) break;
        }
        if (actions.length > 0) {
          return json({
            ok: true,
            text,
            actions,
          });
        }
        return json({ ok: true, text: text || "Maaf, saya belum dapat memahami permintaan itu. Bisa dijelaskan sedikit lagi?" });
      } catch {
        networkFailure = true;
        break;
      }
    }
  }

  console.error(
    "Admin Gemini request failed.",
    lastStatus ?? (networkFailure ? "NetworkError" : "NoUsableModel"),
  );
  return json({
    ok: false,
    error: "Asisten Admin sedang mengalami kendala. Silakan coba beberapa saat lagi.",
  }, 503);
}
