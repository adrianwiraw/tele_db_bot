# AGENTS.md

Panduan kerja bagi AI agent dan asisten kode saat memelihara serta
mengembangkan repository **Telegram AI Database Bot**:
Python, Google Gemini, MySQL, dan Docker.

## Versi Saat Ini

- **Versi aktif:** `v2.8.0`
- **Status:** Minor
- **Tanggal pembaruan:** `2026-12-19`
- **Ringkasan:** Kelola akses ID Telegram melalui AI Admin tanpa restart bot.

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

### `v2.8.0` — 2026-12-19

- `feat(telegram-access):` kelola izin ID Telegram dari Asisten Admin dengan konfirmasi; perubahan database langsung berlaku tanpa restart bot.

### `v2.7.0` — 2026-12-19

- `feat(admin-chat):` hapus riwayat aktivitas berdasarkan tanggal WIB melalui AI setelah pratinjau, unduhan backup Excel, dan konfirmasi eksplisit; pertahankan catatan audit penghapusan.

### `v2.6.2` — 2026-12-19

- `fix(navigation):` tampilkan label Riwayat Aktivitas dan ikon History di navigasi mobile.

### `v2.6.1` — 2026-12-19

- `fix(history):` tambahkan pencarian aktivitas berdasarkan ID Telegram, nama, username, jenis aksi, atau cuplikan serta beri jarak pada pesan error.

### `v2.6.0` — 2026-12-19

- `feat(admin-chat):` cari dan rangkum aktivitas Telegram yang tercatat berdasarkan ID pengguna, tanpa mengklaim status online.

### `v2.5.52` — 2026-12-19

- `fix(ui):` tengahkan ikon kirim secara horizontal dan vertikal serta tampilkan status gangguan saat pemeriksaan kesehatan atau pemuatan layanan admin gagal.

### `v2.5.51` — 2026-12-19

- `fix(telegram):` pahami bahasa alami dan tindak lanjut CARI/HSSP tanpa penolakan berbasis kata yang kaku; pertahankan akses baca-saja.

### `v2.5.50` — 2026-12-19

- `fix(admin-chat):` pahami percakapan alami dan tindak lanjut dengan klarifikasi saat maksud atau target belum jelas, tanpa mengirim hasil database ke Gemini atau melewati konfirmasi CRUD.

### `v2.5.49` — 2026-12-19

- `fix(export):` unduh laporan tunggakan dan selisih HSSP sebagai workbook `.xlsx` serta jelaskan format Excel yang diwajibkan.

### `v2.5.48` — 2026-12-19

- `fix(ui):` ganti ikon panah pada konfirmasi impor dengan ikon workbook dan gunakan ikon Lucide di samping setiap menu navigasi.

### `v2.5.47` — 2026-12-19

- `fix(ui):` gunakan pesan error yang ramah admin, cegah detail error teknis tampil, dan jelaskan kondisi tabel kosong.
- `fix(history):` terjemahkan aktivitas dan tangani waktu riwayat yang tidak valid tanpa membuat halaman gagal ditampilkan.
- `fix(ui):` ganti label status statis yang dapat memberi kesan keliru bahwa semua layanan backend selalu tersedia.

### `v2.5.46` — 2026-12-19

- `fix(chat):` kunci posisi panel Asisten Admin pada viewport desktop agar tidak tergulir keluar atau tertutup navbar.

### `v2.5.45` — 2026-12-19

- `fix(chat):` tempatkan panel Asisten Admin di kolom kanan pada desktop dan cegah backdrop mobile menggeser layout.

### `v2.5.44` — 2026-12-19

- `fix(chat):` gunakan ikon pesan putih solid pada tombol pembuka Asisten Admin.

### `v2.5.43` — 2026-12-19

- `fix(chat):` tampilkan Asisten Admin fullscreen dengan latar transparan ber-efek blur di mobile serta cegah halaman belakang ikut bergulir.

### `v2.5.42` — 2026-12-19

- `fix(chat):` jaga panel Asisten Admin tetap terlihat saat halaman bergulir dan sisakan tombol X di panel sebagai satu-satunya kontrol tutup.

### `v2.5.41` — 2026-12-19

- `fix(responsive):` sesuaikan lebar dan perataan footer dengan kontainer utama, termasuk saat panel Asisten Admin terbuka.

### `v2.5.40` — 2026-12-19

- `fix(chat):` tempatkan panel Asisten Admin di kolom kanan kontainer dashboard pada desktop dan susun responsif pada layar kecil tanpa posisi fixed.

### `v2.5.39` — 2026-12-19

- `fix(ui):` jalankan efek kilau tombol terus-menerus tanpa hover serta sejajarkan panel chatbot ke sisi kanan kontainer dashboard.

### `v2.5.38` — 2026-12-19

- `fix(ui):` tambahkan efek kilau cahaya yang menyapu dari kiri ke kanan pada seluruh tombol dan hormati preferensi reduced motion.

### `v2.5.37` — 2026-12-19

- `feat(chat):` ubah Asisten Admin menjadi panel mengambang dengan tombol lingkaran buka/tutup yang responsif.

### `v2.5.36` — 2026-12-19

- `fix(tarif):` sembunyikan kolom Kondisi pada tabel referensi Tarif tanpa mengubah data sumber.

### `v2.5.35` — 2026-12-19

- `fix(performance):` ambil dan tampilkan data pelanggan per halaman untuk mengurangi payload API dan jumlah baris yang dirender.

### `v2.5.34` — 2026-12-19

- `fix(gemini):` beralih ke model alternatif saat model aktif terkena limit kuota atau tidak tersedia pada bot Telegram dan chatbot admin.

### `v2.5.33` — 2026-12-18

- `fix(database):` arahkan path workbook sumber ke `backend/data/intruksi-dummy.xlsx` agar data pelanggan, limiter, dan tarif dapat diimpor saat startup.

### `v2.5.32` — 2026-12-18

- `fix(responsive):` perbesar area sentuh tombol ikon-only menjadi 44 px pada perangkat sentuh tanpa mengubah ukuran ikon.

### `v2.5.31` — 2026-12-18

- `fix(ui):` ganti font Nosifer pada heading dan brand Tele Bot dengan font sans Manrope.

### `v2.5.30` — 2026-12-17

- `fix(ui):` terapkan font Nosifer pada brand “Tele Bot” selain semua heading aplikasi.

### `v2.5.29` — 2026-12-17

- `fix(ui):` gunakan font Nosifer untuk heading `h1`–`h6` tanpa mengubah font teks isi.

### `v2.5.28` — 2026-12-17

- `fix(ui):` naikkan ikon Gemini mobile menjadi 2 px, ikon matahari 1 px, dan besarkan ikon kartu statistik di mobile.

### `v2.5.27` — 2026-12-17

- `fix(ui):` naikkan ikon Gemini pada header chatbot dan halaman login mobile sebesar 1,5 px.

### `v2.5.26` — 2026-12-17

- `fix(chat):` naikkan ikon Gemini pada header Asisten Admin di layar mobile agar tampak terpusat.

### `v2.5.25` — 2026-12-17

- `fix(chat):` perbesar ikon kirim di mobile dan geser satu piksel ke kanan tanpa memperbesar tombol.

### `v2.5.24` — 2026-12-17

- `fix(chat):` perbesar tombol kirim di mobile dan geser sedikit ke kanan agar posisinya lebih seimbang.

### `v2.5.23` — 2026-12-17

- `fix(ui):` redupkan tombol disabled, hilangkan bayangan timbul, dan pertahankan cursor tunggu saat pengiriman pesan.

### `v2.5.22` — 2026-12-17

- `fix(login):` tambahkan animasi melayang lembut pada ilustrasi serta kilau bertahap pada bintang.

### `v2.5.21` — 2026-12-17

- `fix(chat):` pusatkan ikon kirim putih solid di dalam tombol lingkaran pada kedua sumbu.

### `v2.5.20` — 2026-12-17

- `fix(chat):` ganti ikon kirim chatbot admin dengan siluet paper-plane putih solid.

### `v2.5.19` — 2026-12-17

- `fix(login):` hilangkan bayangan dan latar tombol tampil/sembunyikan kata sandi serta gunakan bobot teks normal.

### `v2.5.18` — 2026-12-17

- `fix(ui):` gunakan gaya tombol timbul dengan bayangan dasar dan efek tekan yang halus tanpa ripple berlebihan.

### `v2.5.17` — 2026-12-17

- `fix(login):` tampilkan form dan ilustrasi dashboard 16:9 berdampingan di desktop serta sembunyikan ilustrasi pada mobile.

### `v2.5.16` — 2026-12-17

- `fix(ui):` tambahkan stroke bercahaya saat hover dan ripple saat tombol ditekan, dengan dukungan reduced motion.

### `v2.5.15` — 2026-12-17

- `fix(ui):` tengahkan ikon kirim, tunjukkan cursor pointer pada logo sidebar, dan hilangkan pesan saat tabel kosong.

### `v2.5.14` — 2026-12-17

- `fix(ui):` muat data pelanggan hanya saat halaman Pelanggan dibuka dan tampilkan skeleton tabel saat data asinkron dimuat.

### `v2.5.13` — 2026-12-17

- `fix(ui):` samakan animasi hover, tekan, fokus, dan transisi tombol serta hormati preferensi reduced motion.

### `v2.5.12` — 2026-12-17

- `fix(ui):` gunakan gradient merah pada tombol Keluar dan sediakan tombol silang untuk menutup sidebar mobile.

### `v2.5.11` — 2026-12-17

- `fix(ui):` tambahkan ikon di sisi kiri label tombol aksi dashboard yang sebelumnya belum memilikinya.

### `v2.5.10` — 2026-12-17

- `fix(ui):` pusatkan ikon mode terang/gelap pada lingkaran tombol toggle.

### `v2.5.9` — 2026-12-17

- `fix(ui):` pusatkan ikon kirim chatbot dan ikon Gemini secara vertikal serta horizontal pada lingkaran.

### `v2.5.8` — 2026-12-17

- `fix(security):` batasi percobaan login per akun dan IP dengan counter MySQL persisten.
- `fix(security):` tambahkan CSP `frame-ancestors 'none'` dan `X-Frame-Options: DENY`.

### `v2.5.7` — 2026-12-17

- `fix(ui):` koreksi perataan optis ikon Gemini, kirim pesan, dan tombol ikon lainnya.

### `v2.5.6` — 2026-12-17

- `fix(login):` kecilkan lingkaran logo Gemini tanpa mengubah ukuran ikon mark.

### `v2.5.5` — 2026-12-17

- `fix(deployment):` terima `NGROK_BASIC_AUTH` sebagai fallback untuk autentikasi backend proxy di Vercel.

### `v2.5.4` — 2026-12-17

- `fix(deployment):` aktifkan log ngrok ke stdout agar URL tunnel dan status koneksi terlihat pada Docker Compose.

### `v2.5.3` — 2026-12-17

- `fix(deployment):` gunakan Traffic Policy untuk Basic Auth ngrok dan hentikan restart berulang saat autentikasi tunnel gagal.

### `v2.5.2` — 2026-12-17

- `feat(deployment):` teruskan API dashboard Vercel ke service Docker melalui tunnel ngrok opsional dengan autentikasi tunnel dan validasi sesi admin.

### `v2.5.1` — 2026-12-17

- `fix(admin-chat):` prioritaskan konteks pesan terbaru, jelaskan fitur aplikasi secara natural, dan dukung beberapa pencarian baca-saja dalam satu permintaan.

### `v2.5.0` — 2026-12-17

- `feat(admin-chat):` gunakan Gemini tool-calling untuk memahami permintaan bebas dan mengakses fitur admin melalui API yang tervalidasi.
- `feat(admin-chat):` dukung usulan tambah, ubah, dan hapus pelanggan dengan konfirmasi eksplisit sebelum eksekusi.
- `docs(admin-chat):` jelaskan batas tool, alur konfirmasi, dan pemrosesan prompt Gemini tanpa meneruskan hasil database.

### `v2.4.1` — 2026-12-17

- `fix(admin-chat):` cari pelanggan saat admin mengirim nama, nomor telepon, atau ND tanpa awalan perintah, serta perjelas respons saat tidak ada kecocokan.

### `v2.4.0` — 2026-12-17

- `feat(admin-chat):` sediakan pencarian data pelanggan, Limiter, Tarif, riwayat aktivitas, HSSP, dan laporan admin melalui chatbot dashboard.
- `fix(admin-chat):` jelaskan kapabilitas chatbot admin dan pertahankan operasi perubahan data pada fitur dashboard.

### `v2.3.30` — 2026-12-17

- `fix(responsive):` tengahkan pesan `Masukkan pencarian untuk melihat hasil.` pada layar mobile.

### `v2.3.29` — 2026-12-17

- `fix(responsive):` tambahkan ruang bawah pada navigasi halaman Limiter/Tarif di mobile.

### `v2.3.28` — 2026-12-17

- `fix(responsive):` tampilkan baris tabel Limiter/Tarif sebagai kartu berlabel agar terbaca tanpa gulir horizontal di mobile.

### `v2.3.27` — 2026-12-17

- `fix(responsive):` sesuaikan navigasi dan toolbar Limiter/Tarif untuk layar mobile serta besarkan ikon tombol kirim.

### `v2.3.26` — 2026-12-17

- `fix(navigation):` ubah judul hero halaman Pelanggan menjadi `Kelola Pelanggan`.

### `v2.3.25` — 2026-12-16

- `fix(chat):` besarkan tombol kirim dan tengahkan ikon pada chatbot admin.
- `fix(navigation):` gunakan judul hero yang sesuai untuk setiap navigasi admin.

### `v2.3.24` — 2026-12-16

- `fix(login):` perbesar simbol Gemini dan wadah logonya agar tampil lebih jelas.

### `v2.3.23` — 2026-12-16

- `fix(login):` perbesar simbol Gemini di halaman login agar seukuran logo chatbot.

### `v2.3.22` — 2026-12-16

- `fix(theme):` cegah ikon panah dropdown berulang pada mode gelap dengan
  mempertahankan latar ikon satu kali.

### `v2.3.21` — 2026-12-16

- `fix(responsive):` cegah judul header dan kontrol dashboard meluap pada
  layar ponsel, tampilkan hasil pencarian admin sebagai kartu, dan rapikan
  tombol aksi.

### `v2.3.20` — 2026-12-16

- `fix(responsive):` tampilkan judul Riwayat secara utuh dan pusatkan pesan
  state kosong pada layar mobile.

### `v2.3.19` — 2026-12-15

- `fix(ui):` sembunyikan logo Gemini pada navbar mobile.

### `v2.3.18` — 2026-12-15

- `fix(ui):` pindahkan tombol hamburger mobile ke sisi paling kanan header.

### `v2.3.17` — 2026-12-15

- `fix(ui):` tambahkan toggle tampil/sembunyikan kata sandi, ikon pada tombol
  unggah workbook, serta perbesar dan tengahkan ikon pencarian.

### `v2.3.16` — 2026-12-15

- `fix(ui):` pindahkan sidebar mobile ke sisi kanan dan gunakan judul konten
  yang konsisten dengan deskripsi khusus untuk setiap navigasi.

### `v2.3.15` — 2026-12-15

- `fix(branding):` ganti logo DB pada dashboard dengan simbol Gemini dan
  tambahkan favicon `.ico` yang serasi.

### `v2.3.14` — 2026-12-15

- `fix(responsive):` tampilkan navigasi dan tombol keluar dalam sidebar mobile,
  hapus avatar profil admin, serta jadikan modal detail pelanggan fullscreen
  pada ponsel.

### `v2.3.13` — 2026-12-15

- `feat(routing):` sediakan slug terpisah untuk setiap menu dashboard admin
  serta arahkan halaman utama dan login sukses ke `/dashboard`.

### `v2.3.12` — 2026-12-15

- `fix(performance):` pertahankan cache data Pelanggan tanpa filter agar reload
  tidak melakukan request lagi selama cache masih berlaku.

### `v2.3.11` — 2026-12-15

- `fix(chat):` perbesar ikon Gemini, ubah label menjadi Dashboard Admin, dan
  tampilkan saran pertanyaan saat chatbot admin belum digunakan.

### `v2.3.10` — 2026-12-15

- `fix(theme):` warnai ikon bulan pada mode terang dengan kuning dan selaraskan
  tombol utama serta glow latar dengan gradient biru, ungu, dan pink.

### `v2.3.9` — 2026-12-15

- `fix(ui):` hilangkan tombol Keluar ganda di desktop dan tampilkan ikon pada
  setiap menu navigasi, termasuk tab di layar kecil.

### `v2.3.8` — 2026-12-15

- `fix(chat):` rapikan sambutan chatbot admin dengan nomor dan butir serta
  gunakan sapaan "Admin" alih-alih "Bapak/Ibu".

### `v2.3.7` — 2026-12-15

- `fix(responsive):` sesuaikan navigasi, tabel, panel chatbot, formulir, dan
  jarak konten untuk layar mobile, tablet, laptop, serta desktop.

### `v2.3.6` — 2026-12-15

- `fix(ui):` selaraskan kontainer, header, dan jarak halaman Limiter, Tarif,
  Fitur Admin, serta Riwayat dengan halaman Pelanggan.

### `v2.3.5` — 2026-12-15

- `fix(performance):` cache data Pelanggan, Limiter, Tarif, dan Riwayat selama
  60 detik per tab browser serta hapus cache setelah perubahan data dan logout.

### `v2.3.4` — 2026-12-15

- `fix(ui):` pindahkan navigasi Pelanggan, Limiter, Tarif, Fitur Admin, dan
  Riwayat ke sidebar kiri pada desktop serta pertahankan tab navigasi responsif
  pada layar kecil.

### `v2.3.3` — 2026-12-15

- `fix(chat):` pertahankan indikator mengetik sebentar sebelum respons chatbot
  admin dan rapikan jawaban dengan sapaan sopan, nomor, serta butir.

### `v2.3.2` — 2026-12-15

- `fix(telegram):` lanjutkan pemrosesan pesan saat indikator mengetik gagal
  dikirim akibat gangguan Telegram API.
- `fix(database):` jalankan bot dengan skema database yang sudah lengkap saat
  workbook sumber tidak tersedia, tanpa mengimpor data contoh.

### `v2.3.1` — 2026-12-15

- `fix(search):` dukung pencarian HSSP menggunakan nomor telepon maupun ND.
- `fix(admin):` tampilkan seluruh field CARI dan urutkan laporan HSSP berdasarkan
  selisih absolut terbesar.
- `fix(telegram):` minta bot menampilkan field pelanggan sesuai panduan workbook.

### `v2.3.0` — 2026-12-15

- `feat(customer):` tampilkan field ADDON pada formulir tambah dan ubah pelanggan.

### `v2.2.2` — 2026-12-15

- `fix(customer):` jangan kirim ID kosong pada formulir tambah pelanggan agar
  API memproses data sebagai pelanggan baru.

### `v2.2.1` — 2026-12-15

- `fix(customer):` terima nomor telepon dengan spasi, tanda hubung, atau tanda
  kurung, lalu simpan dalam format standar tanpa pemisah.

### `v2.2.0` — 2026-12-15

- `feat(import):` sediakan unggah workbook `.xlsx` khusus admin untuk
  memperbarui database, limiter, dan tarif dengan pencocokan pelanggan berbasis
  NCLI, batas ukuran, validasi workbook, serta endpoint internal Docker.
- `docs(security):` jelaskan batas privasi Telegram/Gemini, dashboard lokal,
  dan risiko sinkronisasi folder proyek ke layanan cloud.

### `v2.1.0` — 2026-12-15

- `fix(chatbot):` batasi fungsi Telegram ke pencarian CARI/HSSP dan tolak
  operasi tulis maupun file.
- `feat(admin):` arahkan chatbot dashboard ke CARI/HSSP dan laporan admin;
  hapus akses chatbot ke pengaturan environment.

### `v2.0.0` — 2026-12-15

- `feat(admin):` terapkan panduan `user admin` pada pencarian CARI/HSSP dan
  unduhan laporan tunggakan/selisih HSSP di dashboard.
- `feat(telegram):` terapkan panduan `user biasa` untuk pencarian pelanggan
  dan pembandingan tarif HSSP di Telegram.
- `chore(database):` berhenti menyimpan sheet panduan sebagai tabel dan
  hapus tabel MySQL `user_biasa` serta `user_admin` saat startup.

### `v1.15.0` — 2026-12-15

- `feat(auth):` pindahkan pemeriksaan sesi halaman dan API ke request proxy
  Next.js, hapus pengecekan status login saat dashboard dimuat, dan tetapkan
  masa berlaku cookie sesi admin selama tujuh hari.

### `v1.14.0` — 2026-12-15

- `feat(frontend):` tampilkan tabel referensi hasil migrasi secara read-only,
  sediakan pencarian dan pagination, serta perluas pencarian/detail pelanggan
  ke seluruh kolom workbook tanpa mengubah field CRUD tervalidasi.

### `v1.13.0` — 2026-12-15

- `feat(database):` migrasikan seluruh sheet workbook ke tabel MySQL yang
  sesuai, perluas `pelanggan` tanpa kehilangan data, dan gabungkan data utama
  berdasarkan `NCLI` secara idempotent.
- `feat(import):` dukung impor workbook baru berdasarkan `NCLI` sambil
  mempertahankan perilaku workbook lama berbasis ID.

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