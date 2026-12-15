# Telegram AI Database Bot (Gemini + MySQL + Docker)

Bot Telegram berbasis **Python**, **Google Gemini (`google-genai`)**, dan
**MySQL**. Kemampuan chatbot Telegram dibatasi pada pencarian CARI dan HSSP.
Dashboard web admin menyediakan pengelolaan pelanggan serta chatbot admin untuk
pencarian dan laporan sesuai panduan `user admin`.

## Fitur utama

- **Chatbot Telegram:** CARI pelanggan berdasarkan nama, nomor telepon, atau ND;
  HSSP berdasarkan nomor ND atau telepon dengan perbandingan tarif
  sebelum/sesudah PPN dan catatan asumsi 2P/3P.
  Bot hanya membaca data dan menolak permintaan tambah, ubah, hapus, impor,
  ekspor, atau lampiran file.
- **Chatbot admin:** CARI dengan data pelanggan dan limiter, HSSP berdasarkan ND
  atau telepon, unduhan CSV tunggakan, dan unduhan CSV selisih HSSP yang diurutkan
  dari selisih absolut terbesar. Semua hasil pencarian yang cocok ditampilkan.
  Permintaan pengaturan aplikasi tidak dijalankan.
- **Dashboard admin:** CRUD pelanggan tervalidasi, pencarian seluruh kolom
  workbook, detail pelanggan, referensi `limiter`/`tarif`, riwayat aktivitas,
  halaman fitur pencarian dan laporan, serta impor workbook terbaru.
- **Migrasi workbook:** Sheet `database` dimigrasikan ke `pelanggan` dengan
  seluruh 158 kolom dan dicocokkan berdasarkan `NCLI`. Sheet `limiter` dan
  `tarif` menjadi tabel referensi. Sheet `user biasa` dan `user admin` hanya
  menjadi panduan fitur, tidak disimpan dalam MySQL. Saat startup, tabel lama
  `user_biasa` dan `user_admin` dihapus.
- **Kontrol akses:** Bot Telegram membatasi pengguna berdasarkan
  `ALLOWED_USER_IDS`. Dashboard dan API admin dilindungi sesi HTTP-only.
- **Docker Compose:** Menjalankan bot, frontend Next.js, dan MySQL dengan
  penyimpanan persisten.

## Impor workbook oleh admin

Setelah login ke dashboard, pilih **Unggah workbook** dan konfirmasi file
`.xlsx` (maksimal 50 MB dan 50.000 baris per sheet). Sheet `database`,
`limiter`, dan `tarif` diperbarui bersama. Pelanggan dicocokkan berdasarkan
`NCLI`; nilai kosong dan baris yang tidak ada di workbook tidak menghapus data
lama. Fitur ini tersedia melalui service internal Docker, bukan port upload
publik.

## Batas kemampuan chatbot

Fungsi Gemini yang tersedia di Telegram hanya pencarian CARI dan HSSP.
Permintaan perubahan data atau pengiriman file ditolak, dan dokumen yang
dikirim ke bot tidak diproses.

Chatbot admin pada dashboard menerima perintah seperti:

```text
CARI Budi
HSSP 295470000
Unduh laporan tunggakan
Unduh laporan selisih HSSP
```

Chatbot admin menjalankan pencarian dan unduhan melalui API yang memvalidasi
sesi admin. Perubahan data pelanggan tetap dilakukan melalui fitur CRUD
dashboard, bukan melalui chatbot.

## Pengembangan lokal

Jalankan layanan dari root repository:

```bash
docker compose up -d --build
```

Frontend dapat dibuka di `http://127.0.0.1:3000`. Konfigurasi kredensial,
database, Telegram, dan Gemini disimpan dalam `.env`; jangan commit nilai
rahasia. Panduan instalasi lengkap tersedia di [INSTALIZATION.md](./INSTALIZATION.md).

## Catatan privasi dan jaringan

MySQL tidak memublikasikan port ke host dan dashboard Docker hanya terikat ke
`127.0.0.1`. Namun, penggunaan bot Telegram dan Google Gemini berarti pesan
pencarian serta hasil data yang dipakai untuk menjawab dapat diproses oleh
layanan Telegram dan Google; aplikasi ini tidak menjamin data hanya berada di
laptop. Folder proyek pada jalur OneDrive juga dapat tersinkron jika fitur
sinkronisasi aktif. Untuk data riil, gunakan folder lokal yang tidak disinkronkan
dan jangan membagikan file `.env` atau kredensial.

## Struktur

- `backend/`: bot Telegram, modul MySQL, workbook, dan tes migrasi.
- `frontend/`: dashboard Next.js dan API TypeScript.
- `docker-compose.yml`: layanan bot, frontend, dan MySQL.
