# Telegram AI Database Bot (Gemini + MySQL + Docker)

Chatbot Telegram berbasis **Python**, **Google Gemini (`google-genai`)**, dan **MySQL** untuk mengelola data dari workbook Excel secara interaktif menggunakan bahasa alami (**CRUD**: Create, Read, Update, Delete), pencarian filter pada kolom Excel, konfirmasi sebelum hapus data, serta *export* ke file Excel (`.xlsx`) yang dikirim langsung ke chat Telegram.

---

## Fitur Utama

- **Chatbot Percakapan & Bantuan Tugas:** Bot melayani sapaan, obrolan ringan,
  pertanyaan umum, dan permintaan yang belum jelas dengan jawaban ramah; tugas
  database dijalankan melalui function calling hanya saat benar-benar diperlukan.
- **Pencarian & Filter Cerdas (`cari_data`):** Mencari dengan pencocokan parsial pada kolom-kolom workbook seperti `NAMA`, `NOTEL`, `STO`, dan `ASSET_STATUS`.
- **Operasi CRUD (`tambah_data`, `update_data`, `hapus_data`):** Mendukung pengisian field sebagian atau seluruh 23 kolom; field yang tidak diberikan saat tambah menjadi `NULL`, sedangkan update hanya mengubah field yang diberikan.
- **Baca & hapus data:** Filter baca bersifat parsial; tanpa filter, bot membaca semua baris. Penghapusan hanya untuk satu baris berdasarkan ID dan memerlukan konfirmasi—tidak tersedia penghapusan massal.
- **Riwayat aktivitas Telegram:** Halaman admin menampilkan 100 aktivitas
  terbaru beserta waktu WIB, identitas pengguna, hasil, dan cuplikan pesan/
  perintah Telegram. Cuplikan dibatasi 500 karakter dan menyamarkan nomor
  telepon, email, serta token. Data tersimpan tanpa batas waktu di MySQL
  `activity_log`; log runtime tetap tersedia melalui `docker compose logs`.
- **Ekspor ke Excel (`export_ke_excel`):** Saat pengguna meminta ekspor atau menampilkan rekap dalam file Excel, bot membuat tabel `pelanggan` menjadi file `.xlsx` lalu mengirimnya sebagai lampiran Telegram.
- **Impor Excel:** Saat pengguna ingin mengimpor atau memperbarui data dari Excel, pengguna mengirim file `.xlsx` sebagai lampiran dokumen Telegram. Baris dengan `id` yang sudah ada diperbarui, sedangkan baris tanpa `id` atau dengan `id` baru ditambahkan sebagai baris baru. Nilai kosong tidak menimpa data lama, dan duplikat ID ditolak.
- **Kontrol Akses Whitelist:** Membatasi penggunaan bot hanya untuk Telegram User ID yang terdaftar di `ALLOWED_USER_IDS`.
- **Siap Jalan di Docker:** Terorkestrasi bersama layanan MySQL 8.0 menggunakan `docker-compose.yml` dengan volume data persisten (`mysql_data`); mendukung Docker Engine dan Compose native di WSL tanpa Docker Desktop.
- **Struktur Backend Terpisah:** Bot Telegram, database Python, workbook data, dan
  Dockerfile bot berada dalam folder `backend/`. Frontend Next.js berada dalam
  folder `frontend/`; folder root berfungsi sebagai root Docker Compose.
- **Frontend Web Next.js:** Menampilkan dan mengelola tabel `pelanggan`,
  pencarian, CRUD, serta chatbot admin pada `http://127.0.0.1:3000`.
  Seluruh dashboard dan API data dilindungi login berbasis sesi HTTP-only;
  chatbot admin dapat menampilkan daftar environment yang disamarkan dan
  memperbarui kunci environment yang diizinkan saat berjalan di Docker.
  Pada Vercel, environment dikelola melalui pengaturan project Vercel dan
  perubahan memerlukan redeploy.
  Pengaturan akses menggunakan `ADMIN_USERNAME`, `ADMIN_PASSWORD`, dan
  `ADMIN_SESSION_SECRET`.
  Frontend dan API dijalankan sepenuhnya oleh Next.js/TypeScript. Untuk Docker,
  Next.js terhubung ke MySQL melalui jaringan Compose. Untuk Vercel, atur
  `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`, dan kredensial
  admin pada environment project ke MySQL yang dapat dijangkau Vercel;
  `localhost` dan hostname Compose `mysql` tidak dapat dijangkau dari Vercel.

---

## Alur Cara Kerja Aplikasi

### 1. Alur Pesan & Function Calling (End-to-End)

1. **Penerimaan Pesan (`main.py`):** User mengirim pesan teks ke bot Telegram. `python-telegram-bot` meneruskan event ke handler `handle_message`.
2. **Validasi Akses:** `is_authorized()` memeriksa apakah `user.id` pengirim ada di `ALLOWED_USER_IDS`. Jika tidak terdaftar, bot menolak akses.
3. **Sesi Chat & Indikator Status:** Bot mengambil atau membuat sesi chat per user dari model `GEMINI_MODEL` dengan fallback `gemini-3-flash-preview` (`client.chats.create(model=GEMINI_MODEL, config=gemini_config)`) dan mengirim status `typing` ke chat Telegram.
4. **Keputusan AI (`google-genai`):** Gemini membaca pesan user bersama `SYSTEM_INSTRUCTION` dan daftar fungsi (`cari_data`, `tambah_data`, `update_data`, `hapus_data`, `export_ke_excel`).
   - Jika butuh data/aksi database, Gemini memanggil fungsi yang sesuai dengan argumen terstruktur.
   - Jika butuh konfirmasi hapus data, AI menampilkan ID, `NAMA`, `ALAMAT`, `NOTEL`, dan `ASSET_STATUS` terlebih dahulu sebelum memanggil `hapus_data`.
5. **Eksekusi Layer Database (`database.py`):** Fungsi Python membuka koneksi MySQL (`get_connection()`), menjalankan query berparameter (`%s`) untuk mencegah SQL Injection, melakukan `commit()` untuk perubahan data, dan menutup koneksi.
6. **Penyusunan Jawaban & Export Excel (`main.py`):**
   - Hasil fungsi dikembalikan ke sesi Gemini untuk dirangkum menjadi balasan yang rapi.
   - Bot mengubah format tebal Markdown Gemini ke HTML Telegram dan
     meng-*escape* teks sebelum mengirim balasan agar format tampil rapi tanpa
     membiarkan karakter data terbaca sebagai tag HTML.
   - Jika `export_ke_excel` benar-benar berhasil dan `laporan_pelanggan.xlsx` tersedia, bot mengunggah file `.xlsx` ke chat lalu menghapus file lokal setelah terkirim. Bot tidak mengklaim file terkirim jika tool ekspor tidak berjalan atau file tidak tersedia.

### 2. Alur Konfirmasi Hapus Data

```text
[User: "Hapus data Andi Wijaya"]
       │
       ▼
[Gemini memanggil cari_data(nama="Andi Wijaya")] ──► [MySQL mengembalikan data ID]
       │
       ▼
[AI menahan hapus_data & menampilkan detail ID, NAMA, ALAMAT, NOTEL]
       │
       ▼
[User: "Ya, konfirmasi hapus ID 3"]
       │
       ▼
[Gemini memanggil hapus_data(id_pelanggan=3)] ──► [DELETE di MySQL] ──► [Balasan sukses]
