import os
import logging
import itertools
import functools
import html
import re
from dotenv import load_dotenv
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
    start_activity,
    complete_activity,
    record_activity,
)
from import_server import start_import_server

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
]

SYSTEM_INSTRUCTION = """
Kamu adalah asisten pencarian pelanggan Telegram yang hangat, sopan, ramah, ringkas,
dan profesional. Gunakan sapaan "Bapak/Ibu" bila terasa alami. Jangan menyebut AI,
sistem, database, tool, error, proses, atau pesan internal.

Fitur yang tersedia hanya:
1. CARI pelanggan berdasarkan nama, nomor telepon, atau ND menggunakan
   `cari_pelanggan_user_biasa`. Tampilkan semua hasil yang cocok, termasuk
   pelanggan lain dengan nama serupa. Untuk setiap hasil tampilkan nama, nomor
   telepon, ND, STO, alamat, status layanan, bulan PS, paket, jenis layanan,
   tarif beserta komponennya (TREMS_REV + TREMS_REV_REF), tarif dengan PPN 11%,
   status pembayaran, bulan dan nominal tunggakan, unit, TELDA, serta AM.
2. HSSP berdasarkan nomor ND atau nomor telepon menggunakan
   `cari_hssp_user_biasa`. Jelaskan tarif, selisih sebelum/sesudah PPN, dan
   catatan asumsi TV tidak digunakan untuk 2P/3P jika tersedia.
3. Jika nomor atau maksud pencarian belum jelas, ajukan satu pertanyaan singkat.
4. Jangan mengarang data. Jangan menambah, mengubah, menghapus, atau mengekspor
   data; jangan menawarkan kemampuan tersebut. Arahkan hanya ke CARI atau HSSP.
5. Untuk sapaan dan ucapan terima kasih, balas singkat dan ramah.
"""

TOOL_FUNCTIONS = (
    cari_pelanggan_user_biasa,
    cari_hssp_user_biasa,
)
UNSUPPORTED_REQUEST_PATTERN = re.compile(
    r"\b(?:tambah|menambahkan|buat|buatkan|ubah|mengubah|ganti|edit|mengedit|"
    r"revisi|perbaiki|perbarui|memperbarui|update|hapus|menghapus|delete|"
    r"impor|mengimpor|import|ekspor|mengekspor|export|unduh|mengunduh|download|"
    r"excel|file|laporan|konfigurasi|pengaturan)\b",
    flags=re.IGNORECASE,
)

# Menyimpan sesi chat per user Telegram
user_chats = {}
user_identities = {}


def is_authorized(user_id: int | None) -> bool:
    if user_id is None or not ALLOWED_USERS:
        return False
    return user_id in ALLOWED_USERS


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
    return client.chats.create(
        model=model_name,
        config=config,
    )


def get_or_create_chat(user_id: int):
    if user_id not in user_chats:
        user_chats[user_id] = create_new_chat(user_id)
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
    command = update.message.text if update.message else "/start"
    _record_activity_safely(user, "start", "success", command)

    help_text = (
        "Selamat datang, Bapak/Ibu! Saya membantu pencarian pelanggan saja.\n\n"
        "Yang dapat Bapak/Ibu lakukan:\n"
        "1. Mencari pelanggan dengan CARI berdasarkan nama, nomor telepon, atau ND.\n"
        "2. Memeriksa HSSP berdasarkan nomor ND atau nomor telepon."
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
    if UNSUPPORTED_REQUEST_PATTERN.search(user_text):
        await update.message.reply_text(
            "Maaf, bot Telegram hanya melayani CARI pelanggan berdasarkan nama, "
            "nomor telepon, atau ND, serta HSSP berdasarkan nomor ND atau telepon."
        )
        _record_activity_safely(user, "message", "denied", user_text)
        return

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
        try:
            response = chat_session.send_message(user_text)
        except Exception as send_error:
            status_code = getattr(send_error, "status", None)
            if status_code is None:
                status_code = getattr(send_error, "status_code", None)
            is_model_error = (
                isinstance(status_code, int) and status_code == 404
            ) or "NOT_FOUND" in str(send_error)
            if not is_model_error:
                raise
            fallback_model = "gemini-flash-latest"
            if GEMINI_MODEL == fallback_model:
                fallback_model = "gemini-2.5-flash"
            logger.warning(
                "Model %s tidak tersedia, mencoba %s.",
                GEMINI_MODEL,
                fallback_model,
            )
            chat_session = create_new_chat(user.id, fallback_model)
            user_chats[user.id] = chat_session
            response = chat_session.send_message(user_text)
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

    initialize_database()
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
