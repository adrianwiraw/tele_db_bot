# AGENTS.md

Panduan kerja bagi AI agent dan asisten kode saat memelihara serta
mengembangkan repository **Telegram AI Database Bot**:
Python, Google Gemini, MySQL, dan Docker.

## Versi Saat Ini

- **Versi aktif:** `v1.12.6`
- **Status:** Patch
- **Tanggal pembaruan:** `2026-12-14`
- **Ringkasan:** Tampilkan error login lewat toast dan beri placeholder pada form;
  sesuaikan pengelolaan environment untuk Vercel dan Docker lokal;
  hilangkan label akun berulang dan beri tombol keluar gradient
  merah; sesuaikan lebar footer dengan kolom utama agar tidak tertutup chatbot;
  pertahankan chatbot admin fixed di kanan pada semua halaman dashboard;
  halaman frontend untuk 100 riwayat aktivitas Telegram terbaru
  dengan pratinjau perintah yang disamarkan; integrasi frontend Next.js/MySQL
  melalui Docker Compose dan pemisahan kode backend Telegram/database di
  folder `backend/`; tampilan
  data pelanggan, CRUD web, simulator pencarian, dan riwayat aktivitas;
  desain dashboard bergaya Google Gemini dengan gradient biru responsif;
  login admin dan chatbot Gemini untuk pengelolaan environment;
  percakapan umum yang ramah dan tugas database melalui Gemini/Excel,
  CRUD dan pembaruan batch MySQL, whitelist
  Telegram User ID, audit aktivitas MySQL terpisah dari Docker logs,
  shortcut riwayat terbaru/terlama, konfirmasi hapus per ID, CRUD 23 kolom
  Excel, impor dan ekspor `.xlsx`, dan Docker Compose di WSL.

## Aturan Pembaruan Versi

Setiap perubahan kode, konfigurasi, atau skema yang mengubah perilaku atau
struktur aplikasi wajib memperbarui bagian **Versi Saat Ini** dan menambahkan
entri baru pada **Riwayat Pembaruan** di bawah versi sebelumnya.

Gunakan Semantic Versioning:

- **MAJOR (`vX.0.0`)** — Perubahan yang memecah kompatibilitas, misalnya
  perubahan struktur `.env`, skema database tanpa migrasi otomatis, atau
  rombakan arsitektur/alur perintah.
- **MINOR (`v0.X.0`)** — Penambahan fitur yang tetap kompatibel ke belakang,
  misalnya impor Excel, filter pencarian, notifikasi, atau dukungan multi-tabel.
- **PATCH (`v0.0.X`)** — Perbaikan bug, penyesuaian prompt, peningkatan logging
  atau error handling, pembaruan dokumentasi, serta optimasi kecil tanpa
  mengubah fitur utama.

## Format Catatan Pembaruan

Gunakan **Conventional Commits** dengan format ringkas berikut:

- `feat:` — penambahan fitur baru
- `fix:` — perbaikan bug
- `refactor:` — perubahan struktur kode tanpa mengubah perilaku eksternal
- `docs:` — pembaruan dokumentasi
- `chore:` — perubahan dependensi, Docker, konfigurasi, atau skrip utilitas

### Template Entri Versi

```markdown
### `vX.Y.Z` — YYYY-MM-DD

- `feat|fix|refactor|docs|chore(<scope>):` ringkasan perubahan dalam kalimat aktif.
- Jelaskan dampak atau file utama yang diubah jika diperlukan.
```

## Riwayat Pembaruan (Changelog)

### `v1.12.6` — 2026-12-14

- `fix(auth):` tampilkan error login admin melalui toast dan tambahkan placeholder
  pada kolom nama pengguna serta kata sandi.

### `v1.12.5` — 2026-12-14

- `fix(vercel):` arahkan perubahan environment Vercel ke project settings dan
  dokumentasikan pemisahan konfigurasi database Vercel dengan Docker lokal.

### `v1.12.4` — 2026-12-14

- `fix(profile):` hapus label akun yang sedang masuk dan gunakan gradient merah
  pada tombol keluar dari profil admin.

### `v1.12.3` — 2026-12-14

- `fix(layout):` selaraskan lebar footer dengan kolom konten utama pada desktop,
  laptop, dan tablet agar tidak tertutup panel chatbot.

### `v1.12.2` — 2026-12-14

- `fix(layout):` pertahankan chatbot admin di sisi kanan saat konten halaman
  berganti dan discroll; batasi footer ke kolom konten utama.

### `v1.12.1` — 2026-12-14

- `fix(layout):` batasi panel chatbot pada area data agar berhenti sebelum footer
  saat halaman discroll.

### `v1.12.0` — 2026-12-14

- `feat(history):` pindahkan riwayat aktivitas ke halaman admin dan tampilkan
  100 perintah/pesan Telegram terbaru dengan pratinjau yang menyamarkan data
  sensitif.

### `v1.11.8` — 2026-12-14

- `feat(profile):` tampilkan popover profil admin ringkas dari avatar sidebar
  dengan username, role Admin, dan aksi keluar.

### `v1.11.7` — 2026-12-14

- `fix(admin):` rotasikan hingga lima Gemini API key untuk chatbot admin,
  coba key cadangan saat kuota/kredensial bermasalah, dan tampilkan error
  yang ramah tanpa membocorkan detail provider.

### `v1.11.6` — 2026-12-14

- `fix(form):` validasi format dan batas input data pelanggan pada form serta
  API, termasuk nomor telepon, nama, status, kode, dan nilai numerik.

### `v1.11.5` — 2026-12-14

- `fix(ui):` beri jarak yang cukup pada panah dropdown status layanan
  pada formulir pelanggan.

### `v1.11.4` — 2026-12-14

- `fix(ui):` gunakan sapaan chatbot yang ditujukan kepada Admin individual
  dan besarkan teks footer agar lebih mudah dibaca.

### `v1.11.3` — 2026-12-14

- `fix(layout):` buat panel chatbot tetap benar-benar fixed pada viewport
  desktop tanpa menutupi tabel pelanggan, dengan fallback responsif di mobile.

### `v1.11.2` — 2026-12-14

- `fix(layout):` pertahankan navbar di atas saat halaman discroll, tambahkan
  garis pemisah footer, dan sesuaikan latar status layanan pada mode gelap.

### `v1.11.1` — 2026-12-14

- `docs(ui):` tampilkan kredit Ajidev dan Yandev, copyright 2026, serta status
  Prototype pada footer responsif dashboard.

### `v1.11.0` — 2026-12-14

- `feat(theme):` tambahkan mode gelap/terang yang dapat dipilih pengguna,
  disimpan pada browser, dan bertransisi dengan halus.

### `v1.10.27` — 2026-12-14

- `fix(responsive):` tempatkan tombol Ubah dan Hapus pada baris bawah kartu
  data pelanggan khusus layar mobile dengan lebar aksi yang lebih jelas.

### `v1.10.26` — 2026-12-14

- `fix(ui):` hilangkan label berulang "Data pelanggan" pada bagian hero
  karena judul halaman sudah tersedia pada navbar.

### `v1.10.25` — 2026-12-14

- `fix(layout):` kembalikan chatbot ke kolom grid sticky agar tetap di tempat
  saat halaman discroll tanpa menutupi atau membelakangi data pelanggan.

### `v1.10.24` — 2026-12-14

- `fix(ui):` hapus tombol pencarian dan asisten pada sidebar serta tombol
  pengaturan pada navbar agar navigasi panel admin tetap sederhana.

### `v1.10.23` — 2026-12-14

- `fix(layout):` jadikan panel chatbot admin benar-benar fixed pada viewport
  desktop agar tidak berpindah atau bisa discroll bersama halaman.

### `v1.10.22` — 2026-12-14

- `feat(ui):` gunakan library toast Sonner untuk pemberitahuan sistem
  bergaya Gemini yang muncul di kiri bawah pada desktop dan mobile.

### `v1.10.21` — 2026-12-14

- `fix(layout):` buat panel chatbot tetap melekat saat data pelanggan discroll,
  dan tampilkan chatbot paling atas dengan tabel pelanggan di bawah pada tablet/mobile.

### `v1.10.20` — 2026-12-14

- `feat(ui):` tambahkan pemberitahuan pop-up bergaya Gemini untuk aksi
  pengguna, status sukses/error/informasi, serta dialog konfirmasi hapus
  pelanggan tanpa popup browser bawaan.

### `v1.10.19` — 2026-12-14

- `fix(ui):` hilangkan logo Gemini pada isi pesan agar ruang percakapan lebih lebar,
  gunakan warna teks abu-abu lembut, dan buat modal tambah/ubah layar penuh
  dengan teks serta field lebih besar pada perangkat mobile.

### `v1.10.18` — 2026-12-14

- `fix(ui):` gunakan placeholder bergaya standar industri pada chatbot dan modal
  tambah/ubah pelanggan, serta samakan warna tombol Batal dengan gaya netral.

### `v1.10.17` — 2026-12-14

- `fix(ui):` buat tombol pengaturan, pencarian, dan asisten pada panel admin
  memiliki fungsi navigasi yang jelas serta responsifkan modal tambah/ubah
  pelanggan untuk layar tablet dan mobile.

### `v1.10.16` — 2026-12-14

- `fix(chat):` tampilkan riwayat chatbot seperti percakapan standar dengan
  jawaban Gemini di kiri dan pesan pengguna di kanan.

### `v1.10.15` — 2026-12-14

- `fix(chat):` tampilkan pesan pengguna segera, indikator pemuatan pada tombol kirim,
  dan animasi tiga titik saat chatbot admin sedang menjawab.

### `v1.10.14` — 2026-12-14

- `fix(responsive):` perbaiki tata letak tablet/mobile pada header, statistik,
  tabel, panel chatbot, tombol aksi, dan dialog pelanggan.

### `v1.10.13` — 2026-12-14

- `fix(ui):` sederhanakan sambutan awal chatbot Telegram menjadi lima tugas
  pengelolaan data tanpa percakapan umum atau contoh perintah.

### `v1.10.12` — 2026-12-14

- `fix(ui):` ubah sambutan awal chatbot Telegram menjadi daftar bernomor agar
  kemampuan pencarian, penambahan, perubahan, penghapusan, dan Excel mudah dibaca.

### `v1.10.11` — 2026-12-14

- `fix(gemini):` perkuat deteksi model tidak tersedia pada SDK Telegram
  agar fallback dapat dijalankan meskipun bentuk status error berbeda.

### `v1.10.10` — 2026-12-14

- `fix(gemini):` paksa client Telegram memakai API `v1beta` dan tambahkan
  fallback model apabila model pilihan tidak tersedia untuk key tertentu.

### `v1.10.9` — 2026-12-14

- `fix(ui):` ubah sambutan awal chatbot admin menjadi daftar bernomor agar
  kemampuan pengelolaan pelanggan dan pengaturan lebih mudah dibaca.

### `v1.10.8` — 2026-12-14

- `fix(theme):` samakan desain tombol Ubah dengan Tambah dan tombol Keluar
  dengan tombol Hapus menggunakan gradient vertikal.

### `v1.10.7` — 2026-12-14

- `fix(ui):` tambahkan penjelasan kemampuan admin pada sambutan awal chatbot,
  mencakup pengelolaan pelanggan dan pengaturan aplikasi yang diizinkan.

### `v1.10.6` — 2026-12-14

- `fix(ui):` ganti istilah teknis pada frontend admin dengan bahasa yang ramah
  bagi pengguna, tanpa mengubah nama kunci pengaturan internal.

### `v1.10.5` — 2026-12-14

- `fix(ui):` besarkan font dan perbaiki responsivitas tabel pada laptop/mobile.
- `fix(theme):` gunakan gradient vertikal pada seluruh tombol utama dan aksi.

### `v1.10.4` — 2026-12-14

- `fix(admin):` perjelas placeholder dan panel chatbot admin agar daftar tugas
  pengelolaan environment dapat dipahami langsung pengguna.

### `v1.10.3` — 2026-12-14

- `fix(prompt):` samakan gaya percakapan chatbot frontend dengan chatbot backend,
  tetapi batasi tujuannya pada pengelolaan environment khusus admin.

### `v1.10.2` — 2026-12-14

- `chore(git):` sesuaikan `.gitignore` dengan tata letak backend/frontend,
  mengabaikan build Next.js, dependency Node.js, cache npm, hasil workbook,
  dan varian file environment rahasia.

### `v1.10.1` — 2026-12-14

- `fix(gemini):` samakan fallback model bot dan frontend ke
  `gemini-3-flash-preview` serta perbarui contoh pada template `.env`.
- `fix(docker):` gunakan base Node.js Debian dan build Webpack untuk
  binding Next.js/SWC yang kompatibel pada Docker Linux `x86_64`.
- `docs(admin):` dokumentasikan login admin, chatbot Gemini environment,
  layanan Compose `client`, dan perintah restart terkait.

### `v1.10.0` — 2026-12-14

- `feat(auth):` batasi seluruh dashboard dan API data frontend dengan login admin
  berbasis sesi HTTP-only serta kredensial `ADMIN_USERNAME` dan `ADMIN_PASSWORD`.
- `feat(admin):` tambahkan pengelolaan environment melalui chatbot admin dengan
  daftar variabel yang disamarkan dan pembaruan kunci yang diizinkan.

### `v1.9.0` — 2026-12-14

- `feat(frontend):` hadirkan tampilan dashboard bergaya Google Gemini dengan
  font Google Sans, gradient biru 500–400, sidebar responsif, kartu ringkasan,
  panel chatbot, tabel pelanggan, dan dialog CRUD yang adaptif di semua perangkat.

### `v1.8.2` — 2026-12-14

- `refactor(structure):` pindahkan bot Telegram, modul database Python,
  requirement, workbook data, dan Dockerfile bot ke folder `backend/`.
- `chore(docker):` jadikan folder root sebagai root Docker Compose dan
  frontend Next.js serta layanan MySQL sebagai layanan Compose terpisah.

### `v1.8.1` — 2026-12-14

- `feat(frontend):` ganti tampilan PHP lama dengan Next.js/React full TypeScript.
- `feat(frontend):` pindahkan API PHP ke Next.js API route TypeScript yang
  terkoneksi langsung ke MySQL, sehingga frontend dan API sepenuhnya Next.js.

### `v1.8.0` — 2026-12-14

- `feat(frontend):` integrasikan folder frontend PHP ke Docker Compose pada
  `http://127.0.0.1:8080` dengan API CRUD MySQL yang memakai skema `pelanggan`
  yang sama dengan bot Telegram.
- `feat(frontend):` tambahkan tampilan data, pencarian, tambah, ubah, hapus,
  simulator chatbot berbasis data lokal, dan riwayat aktivitas MySQL.

### `v1.7.0` — 2026-12-14

- `feat(prompt):` layani sapaan, percakapan biasa, pertanyaan umum, dan permintaan
  yang masih bingung dengan respons ramah serta mengajukan klarifikasi singkat.
- `feat(chat):` naikkan variasi respons percakapan agar bot tetap alami sekaligus
  memakai function calling untuk tugas data yang benar-benar diperlukan.

### `v1.6.6` — 2026-12-11

- `fix(prompt):` gunakan bahasa pelanggan yang hangat dan profesional untuk
  instruksi ekspor, impor, hasil operasi, serta pesan lampiran Excel.

### `v1.6.5` — 2026-12-11

- `fix(import):` tambahkan baris baru jika kolom `id` pada workbook belum
  ditemukan di database, bukan membatalkan seluruh impor.

### `v1.6.4` — 2026-12-11

- `fix(prompt):` tampilkan instruksi impor Excel yang ramah saat pengguna
  belum melampirkan workbook, tanpa balasan teknis atau pesan sistem.
- `fix(import):` gunakan pesan pengguna yang jelas untuk format dan ukuran
  lampiran `.xlsx` yang tidak sesuai.

### `v1.6.3` — 2026-12-11

- `fix(prompt):` bedakan instruksi ekspor dan impor agar mudah dipahami:
  ekspor memerintahkan bot membuat serta mengirim file Excel, sedangkan impor
  memerintahkan pengguna mengirim workbook `.xlsx` sebagai lampiran.

### `v1.6.2` — 2026-12-11

- `fix(docker):` hilangkan pemetaan host port MySQL `3306` agar tidak
  berbenturan dengan container MySQL lain, karena bot mengakses MySQL
  melalui jaringan internal Compose.

### `v1.6.1` — 2026-12-11

- `feat(import):` dukung pembaruan baris Excel berbasis kolom `id` tanpa
  menimpa field kosong, dengan penambahan baris tanpa `id` dalam satu transaksi atomik.

### `v1.6.0` — 2026-12-10

- `feat(import):` tambahkan impor workbook `.xlsx` melalui Telegram sebagai
  baris baru tanpa menimpa atau memeriksa duplikat.

### `v1.5.1` — 2026-12-10

- `feat(audit):` catat metadata pesan biasa sebagai aktivitas `message` tanpa
  menyimpan isi percakapan.

### `v1.5.0` — 2026-12-10

- `feat(cli):` ikuti aktivitas audit baru secara langsung melalui opsi
  `riwayat.py --follow`.

### `docker compose up -d --build bot` — 2026-12-10

- `fix(export):` kirim lampiran Excel berdasarkan keberhasilan tool aktual,
  bukan deteksi function call pada respons Gemini.

### `v1.4.2` — 2026-12-10

- `fix(bot):` format Markdown Gemini ke HTML Telegram agar teks tebal tidak
  menampilkan tanda bintang mentah.

### `v1.4.1` — 2026-12-10

- `fix(audit):` pisahkan riwayat aktivitas permanen di MySQL dari log runtime
  aplikasi di Docker Compose.

### `v1.4.0` — 2026-12-10

- `feat(audit):` tampilkan metadata aktivitas baru di `docker compose logs`
  dan tetap simpan riwayat permanen di MySQL.

### `v1.3.1` — 2026-12-10

- `fix(cli):` tampilkan waktu audit dalam WIB dan bedakan label Telegram ID
  dari ID baris pelanggan.

### `v1.3.0` — 2026-12-10

- `feat(cli):` pilih urutan riwayat audit terbaru atau terlama dari MySQL.

### `v1.2.0` — 2026-12-10

- `feat(cli):` tampilkan riwayat audit terbaru melalui `riwayat.py` dengan
  opsi batas jumlah baris.

### `v1.1.0` — 2026-12-10

- `feat(audit):` simpan ID/nama Telegram, aksi, ID baris, hasil, dan waktu ke
  tabel `activity_log`, termasuk aktivitas gagal dan akses yang ditolak.
- `fix(privacy):` batasi audit ke metadata; isi pesan dan nilai field pelanggan
  tidak disimpan.

### `v1.0.1` — 2026-12-10

- `docs(crud):` jelaskan tambah dan ubah sebagian/seluruh field, pembacaan
  semua data tanpa filter, serta penghapusan satu baris berdasarkan ID.
- `docs(docker):` dokumentasikan Docker Engine dan Compose native di WSL tanpa
  mewajibkan Docker Desktop, termasuk opsi `--tail` untuk log.

### `v1.0.0` — 2026-12-10

- `feat(db):` gunakan 23 kolom workbook Excel pada tabel `pelanggan` dan
  migrasikan tabel `data_excel` saat startup tanpa menghilangkan baris.
- `feat(bot):` sesuaikan pencarian, tambah, ubah, hapus, dan instruksi Gemini
  dengan kolom Excel; tabel lama yang tidak kompatibel disimpan sebagai backup.
- `fix(logging):` sembunyikan URL request Telegram dari log rutin agar token bot
  tidak ikut tercatat.

### `v0.1.4` — 2026-12-09

- `chore(config):` tambahkan template `.env_example` dengan placeholder
  konfigurasi bot, Gemini, whitelist, dan MySQL.
- `docs(project):` perbarui `instalization.md` untuk menyalin template menjadi
  `.env` sebelum menjalankan aplikasi.

### `v0.1.3` — 2026-12-09

- `chore(security):` abaikan file environment, cache Python, hasil ekspor, dan
  file lokal melalui `.gitignore`.

### `v0.1.2` — 2026-12-09

- `fix(bot):` samakan nama file ekspor yang dikirim bot dengan file yang dibuat
  modul database.
- `docs(project):` tambahkan panduan instalasi dan penggunaan pada
  `instalization.md`.

### `v0.1.1` — 2026-12-09

- `feat(bot):` dukung rotasi hingga lima Gemini API key melalui variabel
  `GEMINI_API_KEY_1` sampai `GEMINI_API_KEY_5` per sesi Telegram.
- `feat(bot):` pertahankan fallback ke `GEMINI_API_KEY` agar konfigurasi lama
  tetap kompatibel.

### `v0.1.0` — 2026-12-09

- `feat(bot):` bangun bot Telegram menggunakan `python-telegram-bot` dan
  `google-genai` (`gemini-2.5-flash`) dengan Function Calling untuk
  `cari_data`, `tambah_data`, `update_data`, `hapus_data`, dan
  `export_ke_excel`.
- `feat(db):` tambahkan modul `database.py` untuk koneksi MySQL menggunakan
  query berparameter serta operasi CRUD dan ekspor tabel pelanggan ke file
  `.xlsx` melalui pandas dan openpyxl.
- `feat(security):` batasi akses berdasarkan `ALLOWED_USER_IDS` dan tambahkan
  aturan konfirmasi sebelum mengeksekusi penghapusan data.
- `chore(docker):` tambahkan Dockerfile, `.dockerignore`, dan `docker-compose.yml`
  untuk menjalankan bot dan MySQL 8.0 dengan volume persisten `mysql_data`.
- `docs(project):` dokumentasikan alur kerja pada `README.md` dan aturan
  versioning pada `AGENTS.md`.