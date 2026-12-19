import os
import logging
import itertools
import functools
import html
import re
from dotenv import load_dotenv
import mysql.connector
from telegram import Update
from telegram.error import TelegramError
from telegram.ext import (
    Application,
    CommandHandler,
    MessageHandler,
    filters,
    ContextTypes,
)
from google import genai
from google.genai import types

# Import fungsi pencarian dan audit dari database.py
from database import (
    cari_hssp_user_biasa,
    cari_pelanggan_user_biasa,
    initialize_database,
    is_telegram_user_authorized,
    start_activity,
    complete_activity,
    record_activity,
)
from import_server import start_import_server
from gemini_fallback import get_fallback_models, is_model_fallback_error

load_dotenv()

# Konfigurasi logging
logging.basicConfig(
    format="%(asctime)s - %(name)s - %(levelname)s - %(message)s",
    level=logging.INFO,
)
logging.getLogger("httpx").setLevel(logging.WARNING)
logger = logging.getLogger(__name__)

# Konfigurasi model Gemini
GEMINI_MODEL = os.getenv("GEMINI_MODEL", "gemini-3-flash-preview").strip()

# Inisialisasi beberapa Gemini Client. Fallback GEMINI_API_KEY dipertahankan
# agar konfigurasi lama tetap kompatibel.
gemini_api_keys = [os.getenv(f"GEMINI_API_KEY_{index}") for index in range(1, 6)]
gemini_api_keys = [key.strip() for key in gemini_api_keys if key and key.strip()]

if not gemini_api_keys:
    legacy_key = os.getenv("GEMINI_API_KEY")
    if legacy_key and legacy_key.strip():
        gemini_api_keys = [legacy_key.strip()]

if not gemini_api_keys:
    raise ValueError(
        "Minimal satu GEMINI_API_KEY_1 atau GEMINI_API_KEY harus diatur "
        "di environment / file .env"
    )

gemini_clients = [
    genai.Client(
        api_key=api_key,
        http_options={"api_version": "v1beta"},
    )
    for api_key in gemini_api_keys
]
gemini_client_cycle = itertools.cycle(gemini_clients)

# Daftar Telegram User ID yang diizinkan
ALLOWED_USERS = [
    int(uid.strip())
    for uid in os.getenv("ALLOWED_USER_IDS", "").split(",")
    if uid.strip().isdigit()
    and 1 <= int(uid.strip()) <= 9_223_372_036_854_775_807
]

SYSTEM_INSTRUCTION = """
Kamu adalah asisten Telegram yang membantu pengguna mencari informasi pelanggan
dengan hangat, sopan, ramah, ringkas, dan profesional. Gunakan sapaan
"Bapak/Ibu" bila terasa alami, tetapi jangan memaksakannya di setiap kalimat.
Pahami bahasa sehari-hari, typo, singkatan, dan permintaan tidak langsung;
pengguna tidak harus memakai format perintah tertentu.

Kamu boleh bercakap-cakap secara wajar, menjawab pertanyaan singkat tentang cara
mencari data, dan membantu pengguna merumuskan pencarian. Jangan mengarang
kemampuan atau fakta aplikasi. Untuk obrolan di luar konteks, jawab seperlunya
dengan ramah lalu arahkan kembali ke pencarian pelanggan.

Fitur data yang tersedia hanya:
1. CARI pelanggan berdasarkan nama, nomor telepon, atau ND menggunakan
   `cari_pelanggan_user_biasa`. Jalankan pencarian saat maksud dan kata kuncinya
   cukup jelas. Tampilkan semua hasil yang cocok, termasuk pelanggan lain
   dengan nama serupa. Untuk pencarian umum, tampilkan nama, nomor telepon, ND,
   STO, alamat, status layanan, bulan PS, paket, jenis layanan, tarif beserta
   komponennya (TREMS_REV + TREMS_REV_REF), tarif dengan PPN 11%, status
   pembayaran, bulan dan nominal tunggakan, unit, TELDA, serta AM. Jika pengguna
   meminta field tertentu, dahulukan informasi yang diminta dan tetap sertakan
   identitas yang cukup untuk membedakan pelanggan.
2. HSSP berdasarkan nomor ND atau nomor telepon menggunakan
   `cari_hssp_user_biasa`. Jelaskan tarif, selisih sebelum/sesudah PPN, dan
   catatan asumsi TV tidak digunakan untuk 2P/3P jika tersedia.

Gunakan konteks percakapan sebelumnya untuk memahami tindak lanjut seperti
"yang tadi" atau "berapa tunggakannya?". Jangan minta pengguna mengulang
informasi jika konteks dan hasil pencarian sebelumnya sudah cukup jelas. Jika
ada beberapa pelanggan yang mungkin dimaksud atau nomor/kriteria pencarian
belum cukup, ajukan satu pertanyaan klarifikasi yang singkat dan spesifik.
Untuk permintaan yang memuat beberapa pencarian baca-saja, bantu semuanya
sejauh informasinya cukup.

Jangan mengarang hasil; gunakan fungsi pencarian untuk data aktual. Penalaran
dilakukan secara internal—berikan jawaban atau ringkasan yang berguna tanpa
menampilkan uraian langkah berpikir tersembunyi.

Kamu tidak dapat menambah, mengubah, menghapus, atau mengekspor data maupun
mengirim file. Tolak permintaan tindakan tersebut dengan ramah, jangan pernah
mengatakan perubahan telah dilakukan, dan tawarkan bantuan CARI atau HSSP
sebagai alternatif. Bedakan permintaan tindakan dari pertanyaan atau obrolan
yang hanya menyebut kata seperti "hapus", "ubah", "Excel", atau "laporan";
jangan menolak pertanyaan penjelasan hanya karena kata-kata itu muncul.
Untuk sapaan dan ucapan terima kasih, balas singkat dan ramah.
"""

TOOL_FUNCTIONS = (
    cari_pelanggan_user_biasa,
    cari_hssp_user_biasa,
)
# Menyimpan sesi chat per user Telegram
user_chats = {}
user_identities = {}
user_chat_models = {}


def is_authorized(user_id: int | None) -> bool:
    if user_id is None:
        return False
    try:
        return is_telegram_user_authorized(user_id)
    except mysql.connector.Error:
        logger.exception("Could not check Telegram access for user_id=%s.", user_id)
        return False


def _identity_for_user(user):
    if user is None:
        return {
            "telegram_user_id": None,
            "telegram_name": None,
            "telegram_username": None,
        }

    name = " ".join(
        part for part in (user.first_name, user.last_name) if part
    )
    return {
        "telegram_user_id": user.id,
        "telegram_name": name or None,
        "telegram_username": user.username,
    }


def _remember_user(user) -> None:
    if user is not None:
        user_identities[user.id] = _identity_for_user(user)


def _redact_command_preview(text: str | None) -> str | None:
    if not text:
        return None

    preview = text[:2_000]
    preview = re.sub(
        r"(?i)\b(?:api[\s_-]?key|token|password|passwd|secret|db_password)"
        r"\s*[:=]\s*(['\"]?)[^\s,'\"]+\1",
        "[rahasia disamarkan]",
        preview,
    )
    preview = re.sub(
        r"\b\d{6,}:[A-Za-z0-9_-]{20,}\b|AIza[0-9A-Za-z_-]{20,}",
        "[token disamarkan]",
        preview,
    )
    preview = re.sub(
        r"(?i)\b(?:bearer\s+|gh[pousr]_)[A-Za-z0-9._~+/-]{20,}|"
        r"github_pat_[A-Za-z0-9_]{20,}|sk-[A-Za-z0-9_-]{20,}|"
        r"xox[baprs]-[A-Za-z0-9-]{10,}|ya29\.[A-Za-z0-9._-]{20,}",
        "[token disamarkan]",
        preview,
    )
    preview = re.sub(
        r"(?i)\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b",
        "[email disamarkan]",
        preview,
    )
    preview = re.sub(
        r"(?<!\w)(?:\+?62[\s().-]*|0)8(?:[\s().-]*\d){8,13}(?!\w)",
        "[nomor disamarkan]",
        preview,
    )
    preview = re.sub(r"\s+", " ", preview).strip()
    return preview[:500] or None


def _record_activity_safely(
    user, action: str, outcome: str, command_text: str | None = None
) -> None:
    identity = _identity_for_user(user)
    try:
        record_activity(
            **identity,
            action=action,
            outcome=outcome,
            command_preview=_redact_command_preview(command_text),
        )
    except Exception:
        logger.exception(
            "Could not persist Telegram activity (action=%s, user_id=%s).",
            action,
            identity["telegram_user_id"],
        )


def _tool_succeeded(result) -> bool:
    return (
        isinstance(result, str)
        and result.startswith('{"hasil":')
    )


def _complete_activity_safely(
    activity_id: int, outcome: str, target_id: int | None
) -> None:
    try:
        complete_activity(activity_id, outcome, target_id)
    except Exception:
        logger.exception(
            "Could not finalize activity log entry %s; it remains started.",
            activity_id,
        )


def _audited_tool(function, user_id: int):
    @functools.wraps(function)
    def execute(*args, **kwargs):
        identity = user_identities.get(user_id)
        if identity is None:
            raise RuntimeError("Telegram actor context is missing for tool call.")

        action = function.__name__
        activity_id = start_activity(
            **identity,
            action=action,
        )
        try:
            result = function(*args, **kwargs)
        except Exception:
            _complete_activity_safely(activity_id, "failed", None)
            raise

        outcome = "success" if _tool_succeeded(result) else "failed"
        _complete_activity_safely(activity_id, outcome, None)
        return result

    return execute


def create_new_chat(user_id: int, model_name: str = GEMINI_MODEL):
    client = next(gemini_client_cycle)
    config = types.GenerateContentConfig(
        system_instruction=SYSTEM_INSTRUCTION,
        tools=[_audited_tool(function, user_id) for function in TOOL_FUNCTIONS],
        temperature=0.3,
    )
    chat = client.chats.create(
        model=model_name,
        config=config,
    )
    return chat


def get_or_create_chat(user_id: int):
    if user_id not in user_chats:
        user_chats[user_id] = create_new_chat(user_id)
        user_chat_models[user_id] = GEMINI_MODEL
    return user_chats[user_id]


def format_telegram_html(text: str) -> str:
    escaped_text = html.escape(text)
    escaped_text = re.sub(r"(?m)^([ \t]*)\* (?=\S)", r"\1• ", escaped_text)
    return re.sub(r"\*\*(.+?)\*\*", r"<b>\1</b>", escaped_text)


def split_telegram_message(text: str, max_length: int = 3500) -> list[str]:
    chunks = []
    while len(text) > max_length:
        split_at = text.rfind("\n", 0, max_length)
        if split_at <= 0:
            split_at = max_length
        chunks.append(text[:split_at].rstrip())
        text = text[split_at:].lstrip()
    if text:
        chunks.append(text)
    return chunks


async def start(update: Update, context: ContextTypes.DEFAULT_TYPE):
    user = update.effective_user
    if not is_authorized(user.id if user else None):
        command = update.message.text if update.message else None
        _record_activity_safely(user, "start", "denied", command)
        if update.message:
            await update.message.reply_text(
                "⛔ Akses ditolak. ID Anda tidak terdaftar."
            )
        return

    _remember_user(user)
    user_chats[user.id] = create_new_chat(user.id)
    user_chat_models[user.id] = GEMINI_MODEL
    command = update.message.text if update.message else "/start"
    _record_activity_safely(user, "start", "success", command)

    help_text = (
        "Halo, Bapak/Ibu! Saya siap membantu mencari informasi pelanggan dan "
        "memeriksa perbandingan HSSP.\n\n"
        "Cukup tulis dengan bahasa sehari-hari, misalnya nama, nomor telepon, "
        "atau ND pelanggan yang ingin dicari. Bapak/Ibu juga bisa bertanya "
        "lanjutan tentang hasil pencarian. Jika informasinya belum cukup, saya "
        "akan menanyakan detail yang diperlukan."
    )
    await update.message.reply_text(help_text, parse_mode="Markdown")


async def reset_chat(update: Update, context: ContextTypes.DEFAULT_TYPE):
    user = update.effective_user
    if not is_authorized(user.id if user else None):
        command = update.message.text if update.message else None
        _record_activity_safely(user, "reset", "denied", command)
        if update.message:
            await update.message.reply_text("⛔ Akses ditolak.")
        return

    _remember_user(user)
    user_chats[user.id] = create_new_chat(user.id)
    user_chat_models[user.id] = GEMINI_MODEL
    command = update.message.text if update.message else "/reset"
    _record_activity_safely(user, "reset", "success", command)
    await update.message.reply_text("🔄 Sesi percakapan telah direset.")


async def handle_unsupported_document(update: Update, context: ContextTypes.DEFAULT_TYPE):
    user = update.effective_user
    message = update.message
    if not is_authorized(user.id if user else None):
        if message:
            await message.reply_text("⛔ Akses ditolak.")
        return
    _record_activity_safely(
        user,
        "document",
        "denied",
        message.caption if message else None,
    )
    if message:
        await message.reply_text(
            "Maaf, bot Telegram ini hanya melayani pencarian CARI dan HSSP. "
            "Silakan kirim nama/nomor pelanggan, ND, atau nomor telepon untuk HSSP."
        )


async def handle_message(update: Update, context: ContextTypes.DEFAULT_TYPE):
    user = update.effective_user
    if not is_authorized(user.id if user else None):
        command = update.message.text if update.message and update.message.text else None
        _record_activity_safely(user, "message", "denied", command)
        if update.message:
            await update.message.reply_text("⛔ Akses ditolak.")
        return

    if not update.message or not update.message.text:
        return

    _remember_user(user)
    user_text = update.message.text.strip()
    chat_session = get_or_create_chat(user.id)

    try:
        await context.bot.send_chat_action(
            chat_id=update.effective_chat.id,
            action="typing",
        )
    except TelegramError:
        logger.warning(
            "Gagal mengirim indikator mengetik; pesan tetap diproses.",
            exc_info=True,
        )

    try:
        active_model = user_chat_models.get(user.id, GEMINI_MODEL)
        try:
            response = chat_session.send_message(user_text)
        except Exception as send_error:
            if not is_model_fallback_error(send_error):
                raise

            last_model_error = send_error
            for fallback_model in get_fallback_models(
                GEMINI_MODEL, active_model
            ):
                logger.warning(
                    "Model %s mengalami limit atau tidak tersedia; mencoba %s.",
                    active_model,
                    fallback_model,
                )
                fallback_chat = create_new_chat(user.id, fallback_model)
                try:
                    response = fallback_chat.send_message(user_text)
                except Exception as fallback_error:
                    if not is_model_fallback_error(fallback_error):
                        raise
                    last_model_error = fallback_error
                    active_model = fallback_model
                    continue

                chat_session = fallback_chat
                user_chats[user.id] = fallback_chat
                user_chat_models[user.id] = fallback_model
                break
            else:
                raise last_model_error
        reply_text = response.text or "Permintaan Bapak/Ibu sudah selesai."
        for reply_chunk in split_telegram_message(reply_text):
            await update.message.reply_text(
                format_telegram_html(reply_chunk),
                parse_mode="HTML",
            )

        _record_activity_safely(user, "message", "success", user_text)

    except Exception:
        _record_activity_safely(user, "message", "failed", user_text)
        logger.exception("Gagal memproses pesan user")
        await update.message.reply_text(
            "Mohon maaf, permintaan Bapak/Ibu belum dapat diproses. "
            "Silakan coba kembali."
        )


def main():
    token = os.getenv("TELEGRAM_BOT_TOKEN")
    if not token:
        raise ValueError("TELEGRAM_BOT_TOKEN belum diatur di environment / file .env")

    initialize_database(allowed_telegram_user_ids=ALLOWED_USERS)
    start_import_server()
    app = Application.builder().token(token).build()

    app.add_handler(CommandHandler("start", start))
    app.add_handler(CommandHandler("reset", reset_chat))
    app.add_handler(MessageHandler(filters.Document.ALL, handle_unsupported_document))
    app.add_handler(MessageHandler(filters.TEXT & ~filters.COMMAND, handle_message))

    logger.info("Bot Telegram sedang berjalan dengan model %s...", GEMINI_MODEL)
    app.run_polling(drop_pending_updates=True)


if __name__ == "__main__":
    main()
