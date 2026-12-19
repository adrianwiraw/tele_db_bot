# Panduan Instalasi dan Penggunaan

Panduan ini menjelaskan cara menyiapkan Telegram AI Database Bot menggunakan
Docker Compose atau Python langsung di Windows. Bot menggunakan Telegram,
Google Gemini, dan MySQL untuk mengelola data pada tabel `pelanggan`.

## Daftar Isi

- [Prasyarat](#prasyarat)
- [Siapkan kredensial](#siapkan-kredensial)
- [Konfigurasi `.env`](#konfigurasi-env)
- [Instalasi dengan Docker Compose](#instalasi-dengan-docker-compose)
- [Instalasi Python langsung di Windows](#instalasi-python-langsung-di-windows)
- [Cara menggunakan bot](#cara-menggunakan-bot)
- [Rotasi Gemini API key](#rotasi-gemini-api-key)
- [Menghentikan dan menjalankan kembali](#menghentikan-dan-menjalankan-kembali)
- [Pemecahan masalah](#pemecahan-masalah)
- [Keamanan dan data](#keamanan-dan-data)

## Prasyarat

Siapkan hal-hal berikut:

1. **Telegram bot** yang dibuat melalui [@BotFather](https://t.me/BotFather).
   Simpan token yang diberikan BotFather.
2. **Gemini API key** dari [Google AI Studio](https://aistudio.google.com/apikey).
   Bisa menggunakan satu key atau beberapa key, hingga lima.
3. **Telegram User ID** setiap orang yang boleh menggunakan bot. ID bisa
   diperiksa melalui bot pencari ID Telegram, misalnya `@userinfobot`.
4. Pilih salah satu cara menjalankan:
   - **Docker:** Docker Engine/CLI dan plugin Docker Compose tersedia. Di
     Windows, Docker Engine native di WSL dapat digunakan; Docker Desktop
     tidak diperlukan.
   - **Python langsung:** Python 3.12 dan server MySQL 8.0 yang dapat
     diakses dari komputer ini.

## Siapkan kredensial

### Buat bot Telegram

1. Buka `@BotFather` di Telegram.
2. Kirim `/newbot`, lalu ikuti instruksi untuk mengatur nama dan username bot.
3. Salin token bot dan simpan sebagai `TELEGRAM_BOT_TOKEN` pada `.env`.
4. Cari bot yang baru dibuat dan kirim `/start` setelah aplikasi dijalankan.

Jangan membagikan token bot. Siapa pun yang memilikinya dapat mengendalikan bot.

### Dapatkan Gemini API key

1. Buka Google AI Studio dan buat API key.
2. Simpan key sebagai `GEMINI_API_KEY_1` pada `.env`.
3. Jika memiliki key tambahan, masukkan ke `GEMINI_API_KEY_2` hingga
   `GEMINI_API_KEY_5`.

Jangan menuliskan key dalam percakapan Telegram, dokumentasi publik, atau
repository Git.

## Konfigurasi `.env`

Di PowerShell, dari direktori utama proyek, salin template:

```powershell
Copy-Item .env_example .env
```

Edit `.env` dan ganti semua placeholder dengan kredensial/konfigurasi milik
sendiri. `.env_example` hanyalah template; Docker Compose dan aplikasi membaca
file `.env`, bukan `.env_example`.

Model Gemini default yang direkomendasikan adalah `gemini-3-flash-preview`.
Frontend admin dan bot Telegram dapat menggunakan model yang sama melalui
`GEMINI_MODEL`. Jika model mengalami limit kuota atau tidak tersedia, keduanya
akan mencoba `gemini-3.8-flash`, `gemini-3.5-flash-lite`,
`gemini-3.1-flash-lite`, dan `gemma-4-31b-it`, lalu model fallback lama.

`ALLOWED_USER_IDS` dapat memuat ID Telegram yang akan dimasukkan ke daftar
akses MySQL saat aplikasi pertama kali dijalankan. Untuk beberapa ID, pisahkan
dengan koma:

```env
ALLOWED_USER_IDS=123456789,987654321
```

Setelah itu, daftar akses MySQL menjadi sumber izin aktif. Admin dapat melihat,
mengizinkan, memblokir, atau mencabut akses ID lewat Asisten Admin. Setiap
perubahan memerlukan konfirmasi dan berlaku pada pesan bot berikutnya tanpa
restart. Status blokir/pencabutan disimpan di database sehingga ID yang
dikelola Admin tidak otomatis diizinkan kembali oleh nilai environment saat
bot dimulai ulang. Jika daftar environment kosong, bot menolak semua ID sampai
Admin mengizinkan setidaknya satu ID melalui dashboard.

Untuk pemakaian **Docker Compose**, biarkan `DB_HOST=localhost` di `.env`.
Compose akan mengubah host tersebut menjadi `mysql` hanya di dalam container
bot. Untuk Python langsung, `DB_HOST` harus menunjuk ke host MySQL lokal,
umumnya `localhost`.

> **Penting:** Jangan memakai placeholder contoh sebagai kredensial sungguhan.
> Jangan commit file `.env` ke Git atau menyalin nilainya ke log dan tangkapan
> layar.

## Instalasi dengan Docker Compose

Jalankan perintah berikut dari direktori proyek pada terminal Linux WSL yang
memiliki Docker Engine dan plugin Compose:

```bash
docker compose up -d --build mysql
```

Perintah ini mengunduh/menjalankan MySQL 8.0 dan membuat database dari
`DB_NAME`. Saat bot dijalankan, tabel `pelanggan` diperluas mengikuti seluruh
kolom sheet `database` pada workbook. Sheet `limiter` dan `tarif` diimpor
sebagai tabel referensi; sheet `user biasa` dan `user admin` dipakai sebagai
sumber panduan fitur. Pada startup berikutnya, tabel
MySQL `user_biasa` dan `user_admin` yang lama akan dihapus.

### Skema dan migrasi tabel

Tabel `pelanggan` mempertahankan kolom lama dan menambahkan kolom baru dari
sheet `database`; fungsi CRUD bot/web tetap mengenali field pelanggan yang
didukung oleh dashboard web. Data workbook digabung berdasarkan `NCLI`: nilai yang terisi
memperbarui baris dengan `NCLI` yang sama, baris baru ditambahkan, dan baris
lama yang tidak ada di workbook tidak dihapus.

Sheet data dan referensi dimigrasikan sebagai berikut:

| Sheet Excel | Tabel MySQL |
| --- | --- |
| `limiter` | `limiter` |
| `tarif` | `tarif` |

Sheet `user biasa` dan `user admin` berisi panduan fitur, bukan data pelanggan
atau daftar akun. Panduan `user biasa` diterapkan pada pencarian Telegram;
`user admin` diterapkan pada fitur dashboard admin. Penghapusan tabel
`user_biasa` dan `user_admin` tidak mengubah daftar akses Telegram yang dikelola
di tabel `telegram_user_access`.

Dashboard admin menampilkan data `pelanggan` dengan pencarian seluruh kolom
workbook dan detail per baris, sementara formulir tambah/ubah tetap terbatas
pada field yang divalidasi. Tabel referensi `limiter` dan `tarif` hanya tersedia
untuk dibaca. Halaman Fitur Admin mendukung pencarian CARI/HSSP, perbandingan
tarif dan unduhan laporan tunggakan serta selisih HSSP dalam format `.xlsx`.

### Memperbarui data dengan workbook

Admin dapat memilih **Unggah workbook** pada halaman Pelanggan. Unggahan hanya
tersedia saat dashboard dan bot berjalan dalam Docker Compose lokal. Gunakan
file `.xlsx` berisi sheet `database`, `limiter`, dan `tarif`; ukuran maksimal
50 MB dan maksimal 50.000 baris per sheet. Format selain `.xlsx`, termasuk
CSV, tidak diterima. Pastikan workbook memiliki header yang sesuai dengan
workbook sumber.

Pelanggan digabungkan berdasarkan `NCLI`. Baris baru ditambahkan dan nilai
terisi pada baris yang cocok diperbarui; sel kosong tidak mengosongkan nilai
lama, dan baris lama yang tidak terdapat pada workbook tidak dihapus. Data
limiter dan tarif juga diperbarui. Proses ini bukan penggantian penuh database;
buat cadangan sebelum impor dan gunakan CRUD dashboard untuk koreksi satuan.

Data sumber ditandai dengan checksum workbook sehingga restart tidak
menggandakan impor. Pada revisi workbook berikutnya, data referensi di-insert/
update dan baris yang tidak lagi ada di file tidak dihapus.

Fungsi CRUD pelanggan mengenali kolom berikut:
`KW_IH`, `ASSET_STATUS`, `PERIODE_PS`, `STO`, `TELDA`, `CITEM`,
`IS_INDIHOME`, `NOTEL`, `ARPU`, `ADDON`, `ADDON_PRICE`, `ALAMAT`,
`BLN_TGK`, `CEK_BAYAR`, `CEK_HSSP (copy)`, `LOY_PROGRAM`, `NAMA`,
`NAMA_AM`, `ND_REFERENCE`, `TOT_TGK`, `TREMS_REV`, `TREMS_REV_REF`,
dan `UNIT (copy)`, ditambah kolom `id` otomatis.

Jika ada tabel `data_excel` dengan kolom `id` dan belum ada `pelanggan`, bot
memindahkannya menjadi `pelanggan` tanpa mengubah baris, lalu menambahkan
kolom workbook yang belum tersedia. Tabel lama tidak diganti atau dihapus.

Build dan jalankan layanan:

```bash
docker compose up -d --build
```

Frontend Next.js beserta API TypeScript juga dijalankan oleh perintah tersebut. Buka
`http://127.0.0.1:3000` pada browser untuk melihat data pelanggan dan melakukan
pencarian atau CRUD. API Next.js tersedia di `/api/data` dan `/api/admin`;
perintah `health`, `logs`, dan `data` dapat dipanggil melalui parameter
`action` pada `/api/[...path]`.

MySQL tidak memublikasikan port ke host, dashboard lokal hanya terikat ke
`127.0.0.1`, dan endpoint impor workbook hanya dapat dijangkau di jaringan
internal Docker serta memerlukan sesi admin. Ini tidak membuat alur Telegram
menjadi lokal: pesan pencarian dan data hasil tool yang digunakan untuk
menjawab diproses oleh Telegram dan Google Gemini. Folder proyek di OneDrive
juga dapat tersinkron jika sinkronisasi aktif; untuk data riil, pindahkan proyek
dan file `.env` ke folder lokal yang tidak disinkronkan.

Frontend merupakan dashboard khusus admin. Seluruh halaman dan API data dilindungi
login; atur `ADMIN_USERNAME`, `ADMIN_PASSWORD`, dan `ADMIN_SESSION_SECRET` pada
`.env`. Proxy request Next.js memeriksa sesi admin tanpa pengecekan status login
otomatis saat dashboard dimuat. Setelah login, sesi HTTP-only disimpan selama
tujuh hari sebelum kedaluwarsa. Chatbot admin dibatasi pada pencarian CARI/HSSP,
unduhan laporan, serta pengelolaan izin ID Telegram dengan konfirmasi. Perubahan
izin Telegram berlaku tanpa restart. Perubahan environment lain dilakukan
langsung melalui `.env` untuk Docker lokal atau Project Settings untuk Vercel.
Restart container yang terkait agar konfigurasi lokal baru diterapkan:

```bash
docker compose restart admin telegram
```

Untuk deployment Vercel dengan API dan database Docker lokal:

1. Gunakan preset **Next.js**, root directory `frontend`, dan output directory
   default Next.js (jangan set ke `dist`).
2. Buat akun ngrok dan salin **authtoken** dari
   [dashboard ngrok](https://dashboard.ngrok.com/get-started/your-authtoken)
   ke `NGROK_AUTHTOKEN` pada `.env` lokal. Ngrok mensyaratkan akun dan token
   valid; token ini berbeda dari Basic Auth. Isi `NGROK_BASIC_AUTH` dengan
   kredensial acak berformat `username:password` (password 8–128 karakter,
   gunakan karakter alfanumerik). Tunnel menerapkan Basic Auth melalui Traffic
   Policy, bukan flag CLI yang deprecated. Fitur `configs.content` memerlukan
   Docker Compose v2.23.1 atau lebih baru. Jalankan tunnel ke service admin:

   ```bash
   docker compose --profile tunnel up -d --build admin telegram ngrok
   docker compose logs -f ngrok
   ```

   Log ngrok dikirim ke stdout agar URL HTTPS tunnel terlihat di Docker Compose.

3. Jika authtoken valid, salin alamat HTTPS ngrok dari log. Jika autentikasi
   gagal, periksa kembali nilai token di `.env`; container berhenti tanpa
   restart loop. Di Vercel **Project Settings →
   Environment Variables**, atur `BACKEND_API_URL` ke alamat tersebut tanpa
   path, misalnya `https://nama-domain.ngrok-free.app`. Proxy menerima
   `NGROK_BASIC_AUTH` yang sudah ada atau `BACKEND_API_BASIC_AUTH` dengan nilai
   yang sama.
4. Atur `ADMIN_SESSION_SECRET` yang sama di Vercel dan `.env` lokal. Atur
   `ADMIN_USERNAME`, `ADMIN_PASSWORD`, dan kunci Gemini chatbot admin di
   Vercel; login dilakukan oleh dashboard Vercel, sedangkan backend Docker
   memvalidasi cookie sesi yang diteruskan.
5. Redeploy project Vercel setelah menyimpan environment variable.

Vercel hanya meneruskan API data melalui tunnel; login dan chatbot admin tetap
dijalankan oleh Vercel. MySQL tidak diekspos ke internet dan tetap berada pada
jaringan internal Compose. Alamat ngrok gratis dapat berubah setelah tunnel
dibuat ulang; perbarui `BACKEND_API_URL` di Vercel dan redeploy jika alamatnya
berubah. Matikan tunnel ketika tidak dipakai dengan
`docker compose --profile tunnel stop ngrok`.
Unggahan workbook besar tetap sebaiknya dilakukan dari dashboard lokal karena
batas ukuran request Vercel lebih kecil daripada batas impor aplikasi.

Untuk deployment Vercel tanpa tunnel, atur `DB_HOST`, `DB_PORT`, `DB_USER`,
`DB_PASSWORD`, dan `DB_NAME` di Vercel ke database terkelola/remote yang dapat
dijangkau dengan aman. Host `localhost` dan hostname Compose `mysql` tidak
dapat dijangkau dari Vercel.

Periksa status container dan log:

```bash
docker compose ps
docker compose logs -f --tail=5 bot
```

Tekan `Ctrl+C` untuk berhenti mengikuti log; ini tidak menghentikan container.
Opsi `--tail=5` menampilkan lima baris terakhir sebelum mengikuti log baru.

## Instalasi Python langsung di Windows

Cara ini membutuhkan server MySQL terpasang dan berjalan di komputer atau
server yang dapat dijangkau. Buat database dan pastikan akun yang digunakan
memiliki izin membuat serta mengganti tabel. Saat bot mulai, skema
`pelanggan` akan dibuat atau dimigrasikan seperti dijelaskan pada
[Skema dan migrasi tabel](#skema-dan-migrasi-tabel).

Dari direktori proyek di PowerShell:

```powershell
py -3.12 -m venv .venv
```

Aktifkan virtual environment:

```powershell
.\.venv\Scripts\Activate.ps1
```

Jika PowerShell menolak aktivasi karena kebijakan skrip, izinkan hanya untuk
jendela PowerShell saat ini, lalu aktifkan ulang:

```powershell
Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass
.\.venv\Scripts\Activate.ps1
```

Pasang dependensi dan jalankan bot:

```powershell
cd backend
python -m pip install --upgrade pip
pip install -r requirements.txt
python main.py
```

Pastikan `.env` berisi konfigurasi MySQL yang benar untuk koneksi langsung.
Biarkan proses berjalan agar bot dapat menerima pesan. Untuk menghentikannya,
tekan `Ctrl+C`.

## Cara menggunakan bot

1. Buka bot di Telegram berdasarkan username yang dibuat melalui BotFather.
2. Kirim `/start`. Bot akan membuat sesi Gemini baru jika Telegram User ID
   Anda berstatus **Diizinkan** pada daftar akses.
3. Kirim permintaan dalam bahasa sehari-hari. Contoh:

   ```text
   Bisa bantu cek data pelanggan Rina?
   Tolong cari pelanggan dengan nomor 08123456789
   Saya ingin lihat data untuk ND 295470000
   Bisa bandingkan HSSP untuk nomor itu?
   Kalau untuk pelanggan yang tadi, status pembayarannya bagaimana?
   ```

### Perintah bot

- `/start` — memulai atau mengganti sesi percakapan AI dan menampilkan contoh.
- `/reset` — membuat sesi percakapan AI baru.

### Operasi data

- **CARI:** cari nama, nomor telepon, atau ND; hasil menampilkan informasi
  pelanggan sesuai sheet `user biasa`, termasuk paket, status layanan/bayar,
  tarif dan tunggakan.
- **HSSP:** kirim nomor ND atau telepon untuk melihat perbandingan tarif
  sebelum dan sesudah PPN.
  Untuk kondisi 2P/3P, hasil memberi catatan bahwa selisih diasumsikan tanpa
  penggunaan TV.
- **Batas akses:** chatbot Telegram hanya membaca data melalui CARI/HSSP.
  Permintaan tambah, ubah, hapus, impor, ekspor, dan lampiran dokumen tidak
  dijalankan.
- **Percakapan alami:** pengguna tidak perlu menulis format perintah khusus.
  Bot memahami pertanyaan sehari-hari dan tindak lanjut tentang hasil pencarian,
  dapat menjelaskan field yang tersedia, serta meminta klarifikasi jika nama,
  nomor, atau maksud pencarian belum cukup jelas. Aksesnya tetap hanya-baca:
  bot tidak dapat mengubah data atau mengirim file.

Chatbot admin pada panel web menggunakan panduan `user admin`: CARI dengan
informasi pelanggan dan limiter, HSSP berdasarkan ND atau telepon dengan
perbandingan dan rekomendasi tarif, serta unduhan laporan tunggakan dan selisih
HSSP (diurutkan dari selisih absolut terbesar), serta pengelolaan daftar akses
bot Telegram. Tambah, blokir, atau cabut akses Telegram memerlukan konfirmasi
eksplisit dan berlaku tanpa restart.
CRUD pelanggan tersedia di dashboard terpisah dari percakapan chatbot.
Chatbot admin juga dapat merangkum aktivitas yang tercatat untuk ID Telegram
tertentu, termasuk waktu, aksi, hasil, dan pratinjau yang disamarkan. Data ini
adalah riwayat audit, bukan status online atau aktivitas langsung.
Riwayat aktivitas dapat dihapus per tanggal atau rentang tanggal WIB melalui
chatbot admin. Sebelum penghapusan, Admin harus mengunduh backup Excel lalu
mengonfirmasi jumlah dan rentang yang ditampilkan. Satu backup dibatasi 10.000
baris; rentang yang lebih besar harus dipersempit. Catatan aksi penghapusan
tetap masuk ke riwayat untuk audit. Fitur ini tidak menghapus data pelanggan,
Limiter, atau Tarif.

### Riwayat aktivitas Telegram

Bot menyimpan aktivitas pada tabel MySQL `activity_log`: ID dan nama pengguna
Telegram, username (jika ada), jenis aksi, ID baris terkait, hasil (`success`,
`failed`, atau `denied`), serta waktu. Aksi yang sedang diproses dapat berstatus
`started`. Riwayat mencakup operasi data, perintah `/start` dan `/reset`, serta
pesan biasa dengan aksi `message` dan akses yang ditolak. Isi pesan Telegram
tidak disimpan utuh. Pratinjau pesan/perintah disimpan maksimal 500 karakter
setelah penyamaran nomor telepon, email, dan token. Nilai field pelanggan tidak
disertakan dalam pratinjau. Halaman admin **Riwayat Pelanggan** menampilkan 100
aktivitas terbaru dalam waktu WIB. Riwayat disimpan tanpa batas waktu di MySQL;
`docker compose logs` tetap terpisah untuk log runtime.

## Rotasi Gemini API key

Aplikasi membaca hingga lima variabel `GEMINI_API_KEY_1` sampai
`GEMINI_API_KEY_5`. Key kosong diabaikan. Untuk beberapa key, isi satu key per
variabel—jangan gabungkan key dengan koma.

Key dipilih bergiliran saat sesi Telegram baru dibuat, termasuk saat `/start`
atau `/reset`. Sesi yang sedang berjalan tetap menggunakan client/key yang
dipilih ketika sesi tersebut dibuat. Rotasi ini **bukan** mekanisme failover:
apabila request gagal atau kuota sebuah key habis, aplikasi tidak otomatis
mencoba ulang request menggunakan key berikutnya.

Konfigurasi lama dengan satu variabel `GEMINI_API_KEY` masih didukung sebagai
fallback apabila tidak ada key bernomor yang terisi.

## Menghentikan dan menjalankan kembali

Untuk menghentikan layanan Docker:

```bash
docker compose down
```

Database disimpan dalam volume Docker `mysql_data`, sehingga tetap ada setelah
container dihentikan dengan `docker compose down`. Untuk menjalankan lagi:

```bash
docker compose up -d
```

Jangan menambahkan `-v` pada `docker compose down` jika ingin mempertahankan
database. Opsi tersebut dapat menghapus volume data.

## Pemecahan masalah

- **Bot membalas akses ditolak:** minta Admin memeriksa status ID Telegram pada
  daftar akses Asisten Admin. Jika baru mengubah izin, pastikan Admin sudah
  menekan **Konfirmasi**. Jika database tidak tersedia, akses ditolak sementara
  sampai koneksi kembali.
- **Token atau API key belum diatur:** periksa nama variabel dan lokasi `.env`.
  Pastikan file berada di direktori utama proyek.
- **Gagal konek MySQL:**
  - Docker: gunakan `docker compose ps` dan `docker compose logs mysql`; bot
    harus memakai host `mysql` di dalam Compose.
  - Python langsung: pastikan MySQL aktif, `DB_HOST` benar, dan user/password
    memiliki akses ke `DB_NAME`.
- **Tabel atau kolom tidak ditemukan:** periksa log startup bot. Bot perlu akses
  tulis ke database untuk membuat/memigrasikan tabel `pelanggan` dengan skema
  workbook Excel.
- **Gemini menolak request:** periksa validitas key, akses model, kuota, serta
  nama model pada `GEMINI_MODEL` bila variabel itu diatur.
- **Lihat log Docker:** jalankan `docker compose logs -f telegram` dan
  `docker compose logs -f mysql`.

## Keamanan dan data

- Batasi daftar akses Telegram hanya untuk pengguna yang dipercaya dan gunakan
  **Konfirmasi** dengan teliti sebelum mengubah izin.
- Jangan membagikan atau mengunggah `.env`. Bila token atau API key pernah
  terpublikasi, cabut/revoke kredensial tersebut dan buat yang baru.
- Buat backup database secara berkala. Volume Docker menjaga data dari
  penghentian container biasa, tetapi bukan pengganti backup.
- Konfirmasi hapus pada alur bot adalah perlindungan percakapan; tetap periksa
  detail dan ID sebelum menyetujui penghapusan.
