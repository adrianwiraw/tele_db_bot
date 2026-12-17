# Telegram AI Database Bot (Gemini + MySQL + Docker)

Bot Telegram berbasis **Python**, **Google Gemini (`google-genai`)**, dan
**MySQL**. Kemampuan chatbot Telegram dibatasi pada pencarian CARI dan HSSP.
Dashboard web admin menyediakan pengelolaan pelanggan serta chatbot Gemini
dengan tool yang dibatasi sesuai akses admin.

## Fitur utama

- **Chatbot Telegram:** CARI pelanggan berdasarkan nama, nomor telepon, atau ND;
  HSSP berdasarkan nomor ND atau telepon dengan perbandingan tarif
  sebelum/sesudah PPN dan catatan asumsi 2P/3P.
  Bot hanya membaca data dan menolak permintaan tambah, ubah, hapus, impor,
  ekspor, atau lampiran file.
- **Chatbot admin:** memahami permintaan bahasa alami untuk mencari pelanggan,
  Limiter, Tarif, HSSP, riwayat, dan laporan. Chatbot dapat menyiapkan tambah,
  ubah, atau hapus pelanggan, tetapi API baru dijalankan setelah Admin
  mengonfirmasi tindakan di chat. Pengaturan aplikasi, kredensial, dan perubahan
  tabel Limiter/Tarif tidak tersedia sebagai tool. Chatbot juga dapat menjelaskan
  fitur aplikasi dan arti data Limiter, serta menangani beberapa pencarian
  baca-saja dalam satu pesan.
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

Chatbot admin dashboard memakai Gemini function calling dengan allowlist tool.
API memvalidasi sesi admin, mengeksekusi pembacaan data secara lokal, dan tidak
mengirim hasil database kembali ke Gemini. Operasi tambah, ubah, dan hapus
pelanggan selalu menampilkan ringkasan serta tombol konfirmasi sebelum memakai
API CRUD tervalidasi.

Chatbot admin dapat menjawab pertanyaan tentang penggunaan dashboard. Data
Limiter bersifat read-only, ditautkan ke pelanggan melalui NCLI, dan memuat
kelompok pemakaian, koneksi perangkat, jumlah perangkat, penggunaan RADIUS
dalam TB, serta kelompok ekosistem. Saat mencari data, chatbot memprioritaskan
kata kunci pada pesan terbaru dan tidak memakai nama/ID dari pencarian lama,
kecuali Admin secara jelas merujuk ke percakapan sebelumnya.

Contoh permintaan bahasa alami:

```text
Tolong cari pelanggan bernama Budi
Bandingkan HSSP untuk nomor 295470000
Tampilkan pemakaian limiter pelanggan dengan NCLI 12345
Cari paket tarif 2P
Tampilkan riwayat aktivitas terbaru
Unduh laporan tunggakan
Ubah status layanan pelanggan Budi menjadi Suspended
```

Chatbot Telegram tetap dibatasi terpisah pada CARI dan HSSP; perubahan database
melalui chatbot admin dashboard tidak mengubah kemampuan bot Telegram.

## Pengembangan lokal

Jalankan layanan dari root repository:

```bash
docker compose up -d --build
```

Frontend dapat dibuka di `http://127.0.0.1:3000`. Konfigurasi kredensial,
database, Telegram, dan Gemini disimpan dalam `.env`; jangan commit nilai
rahasia. Panduan instalasi lengkap tersedia di [INSTALIZATION.md](./INSTALIZATION.md).

## Dashboard Vercel dengan backend Docker melalui ngrok

Untuk memakai dashboard yang sudah dideploy di Vercel dengan database Docker
lokal, aktifkan profile tunnel:

```bash
docker compose --profile tunnel up -d --build admin telegram ngrok
docker compose logs -f ngrok
```

Log ngrok diarahkan ke stdout agar URL HTTPS dan status koneksi tunnel
ditampilkan oleh Docker Compose.

Sebelum mengaktifkan tunnel, buat akun ngrok dan salin **authtoken** dari
[dashboard ngrok](https://dashboard.ngrok.com/get-started/your-authtoken) ke
`NGROK_AUTHTOKEN` di `.env` lokal. Authtoken wajib untuk membuka sesi ngrok;
Basic Auth bukan penggantinya. Isi juga `NGROK_BASIC_AUTH` dengan kredensial
acak berformat `username:password` (password 8–128 karakter, gunakan karakter
alfanumerik). Tunnel menerapkan Basic Auth melalui Traffic Policy, bukan flag
CLI yang sudah deprecated. Salin nilai `NGROK_BASIC_AUTH` ke Environment
Variables Vercel; proxy menerima nama `NGROK_BASIC_AUTH` maupun
`BACKEND_API_BASIC_AUTH`. Salin alamat HTTPS yang
ditampilkan ngrok, lalu atur `BACKEND_API_URL` di **Vercel Project Settings →
Environment Variables** ke alamat tersebut
(contoh: `https://nama-domain.ngrok-free.app`, tanpa path). Simpan dan redeploy.
API data Vercel akan meneruskan permintaan ke Docker; login tetap ditangani
Vercel dan cookie sesi divalidasi ulang oleh backend Docker.

Atur `ADMIN_SESSION_SECRET` yang sama di `.env` Docker dan Environment Variables
Vercel. Kredensial `ADMIN_USERNAME`/`ADMIN_PASSWORD` untuk login serta kunci
Gemini chatbot admin perlu dikonfigurasi di Vercel. Tunnel meneruskan ke service
admin Next.js; MySQL tetap hanya berada di jaringan internal Compose dan tidak
membuka port publik. Konfigurasi `configs.content` memerlukan Docker Compose
v2.23.1 atau lebih baru. Jika authtoken tidak valid, ngrok berhenti tanpa restart
loop. URL ngrok gratis dapat berubah saat tunnel dibuat ulang, sehingga
`BACKEND_API_URL` perlu diperbarui dan project dideploy ulang. Hentikan tunnel
bila tidak digunakan:

```bash
docker compose --profile tunnel stop ngrok
```

Unggahan workbook besar sebaiknya dilakukan dari dashboard lokal karena batas
ukuran request deployment Vercel lebih kecil daripada batas impor aplikasi.

## Catatan privasi dan jaringan

MySQL tidak memublikasikan port ke host dan dashboard Docker hanya terikat ke
`127.0.0.1`. Pesan yang dikirim ke chatbot admin diproses Google Gemini dan
dapat berisi nama atau identifier yang diketik Admin. Hasil database dibaca
melalui API lokal yang memvalidasi sesi admin dan tidak diteruskan kembali ke
Gemini. Jangan masukkan kredensial atau data yang tidak boleh diproses oleh
layanan eksternal. Folder proyek pada jalur OneDrive juga dapat tersinkron jika
fitur sinkronisasi aktif. Untuk data riil, gunakan folder lokal yang tidak
disinkronkan dan jangan membagikan file `.env` atau kredensial.

## Struktur

- `backend/`: bot Telegram, modul MySQL, workbook, dan tes migrasi.
- `frontend/`: dashboard Next.js dan API TypeScript.
- `docker-compose.yml`: layanan bot, frontend, dan MySQL.
