# Sistem Pendataan Warga RT

Aplikasi web untuk pengurus RT: data Kartu Keluarga & anggota, mutasi warga (lahir, meninggal, pindah masuk/keluar), iuran bulanan & buku kas, laporan statistik, serta export Excel/PDF. Warga bisa login untuk melihat data keluarganya dan status iuran.

**Teknologi:** Node.js + Express, MySQL, EJS + Bootstrap 5, Chart.js, ExcelJS, PDFKit. Semua library tampilan ikut terpasang lewat `npm install`, jadi aplikasi tetap jalan tanpa internet.

---

## 1. Yang perlu disiapkan

- **Node.js** versi 20 atau lebih baru → https://nodejs.org (pilih LTS)
- **MySQL** atau **MariaDB** yang berjalan di komputer. Cara paling mudah di Windows: install **XAMPP** lalu klik *Start* pada MySQL.

## 2. Instalasi

Buka Command Prompt / Terminal di folder proyek ini, lalu:

```bash
npm install
```

Salin file `.env.example` menjadi `.env`, lalu sesuaikan isinya:

```env
DB_USER=root
DB_PASSWORD=          # kosongkan jika memakai XAMPP bawaan
DB_NAME=pendataan_warga_rt
NAMA_RT=RT 001 / RW 005
KELURAHAN=Kelurahan Contoh
IURAN_BULANAN=20000
SESSION_SECRET=       # wajib teks acak, lihat di bawah
```

Buat `SESSION_SECRET` dengan perintah ini, lalu tempel hasilnya (aplikasi menolak berjalan bila masih kosong atau contoh):

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Buat database, tabel, dan akun admin:

```bash
npm run db:init
```

(Opsional) isi data contoh untuk mencoba:

```bash
npm run db:seed
```

Jalankan aplikasi:

```bash
npm start
```

Buka **http://localhost:3000** di browser.

| Akun | Username | Password |
|---|---|---|
| Admin (pengurus) | `admin` | `admin123` |
| Warga contoh (jika menjalankan seed) | `budi` | `warga123` |

> Password awal wajib diganti (min. 8 karakter) saat pertama masuk. Hal yang sama berlaku untuk akun baru dan akun yang password-nya di-reset pengurus.

## 3. Fitur

### Untuk pengurus

| Peran | Akses |
|---|---|
| Ketua / Admin | Semua menu, termasuk Akun Pengguna, Log Aktivitas, dan Pengaturan |
| Sekretaris | KK, warga, mutasi, surat, serta export-nya |
| Bendahara | Iuran, buku kas, serta export-nya |

Dashboard dan laporan ringkas bisa dibuka semua pengurus. Peran diatur Ketua di menu Akun Pengguna dan langsung berlaku.

| Menu | Isi |
|---|---|
| Dashboard | Jumlah KK & warga, L/P, saldo kas, grafik usia, progres iuran bulan ini, mutasi terbaru |
| Kartu Keluarga | Tambah/edit KK, **arsipkan** KK yang sudah pindah (riwayat iuran & kas tetap ada; hapus permanen hanya untuk KK kosong), **unggah foto/scan KK** (JPG, PNG, WEBP, PDF), lihat anggota, buat akun login warga, riwayat iuran |
| Data Warga | Cari & filter warga (nama/NIK/No. KK/email, L/P, status), edit data termasuk **email**, export Excel |
| Mutasi Warga | **Lahir / Pindah Masuk** → menambah warga baru ke KK. **Meninggal / Pindah Keluar** → mengubah status warga (data tidak dihapus, riwayat tetap ada). Bila kepala keluarga yang pergi, penggantinya wajib dipilih. Menghapus catatan terakhir mengembalikan status warga dan kepala keluarganya |
| Iuran Warga | Tabel 12 bulan per KK, catat bayar (bisa beberapa bulan sekaligus), batalkan pembayaran. Pembayaran otomatis masuk Buku Kas |
| Buku Kas | Pemasukan/pengeluaran, saldo berjalan, filter bulan/tahun, export Excel & PDF |
| Laporan & Export | Statistik usia, agama, pendidikan, pekerjaan, mutasi tahun ini; export Excel (warga, KK, iuran, kas, mutasi) & PDF (rekap warga, laporan kas) |
| Impor Excel | Menambah banyak KK & warga sekaligus dari file Excel, dengan pratinjau dan pengecekan sebelum disimpan (tombol di menu Kartu Keluarga) |
| Surat Warga | Surat domisili dan surat pengantar (KTP, KK, SKCK, nikah, kematian, usaha, lainnya). Periksa pengajuan warga, rapikan isian, setujui (nomor otomatis) atau tolak dengan alasan; bisa juga dibuat langsung. Surat bernomor hanya bisa **dibatalkan**, tidak dihapus. Cetak PDF berkop surat |
| Portal Warga | Pintasan Ketua & Sekretaris untuk melihat halaman utama portal sebuah keluarga (hanya lihat) |
| Akun Pengguna | Tambah akun pengurus/warga, ubah peran, reset password, hapus akun. Username, nama, email, dan password akun portal warga juga bisa diubah Ketua dari halaman **Edit Data Warga** |
| Log Aktivitas | Siapa menambah, mengubah, menghapus, atau mengunduh apa dan kapan, dengan nilai sebelum & sesudah. Hanya bisa dibaca |
| Pengaturan → Email SMTP | Server SMTP (mis. Sumopod), tes kirim email, notifikasi surat, riwayat pengiriman |
| Pengaturan | RT, RW, Kampung, Desa/Kelurahan, Kecamatan, Kabupaten/Kota, Provinsi, Negara, Kode Pos; nama Ketua RT, alamat sekretariat, kode & masa berlaku surat, iuran bulanan; **upload logo** dan **tanda tangan Ketua RT** |

### Untuk warga
- Melihat data KK dan anggota keluarganya, termasuk melihat/mengunduh foto KK keluarganya sendiri
- Memperbarui No. HP, pekerjaan, pendidikan, status perkawinan (NIK, nama, tanggal lahir hanya bisa diubah pengurus)
- Melihat status iuran per bulan dan saldo kas RT
- Mengajukan **surat domisili atau surat pengantar** untuk dirinya/anggota keluarga, memantau statusnya, dan mengunduh PDF setelah disetujui

## 4. Surat Warga

Alur: **warga mengajukan → pengurus memeriksa → disetujui / ditolak → warga mengunduh PDF**.

- Data diri (NIK, nama, TTL, pekerjaan, dll.) diambil dari data warga; alamat domisili dari Kartu Keluarga di RT. Warga hanya mengisi alamat sesuai KTP, sejak kapan tinggal, dan keperluan.
- Nomor surat dibuat otomatis saat disetujui, urut per tahun, contoh: `001/SKD/RT001/RW005/X/2026` (domisili) dan `002/SP/RT001/RW005/X/2026` (pengantar). Satu nomor urut dipakai bersama semua jenis surat.
- Surat pengantar punya kolom "Mengetahui Ketua RW"; namanya diisi di Pengaturan.
- Warga berstatus Meninggal hanya bisa dibuatkan Pengantar Kematian.
- Jenis surat baru cukup ditambahkan di `config/jenisSurat.js`.
- Isi surat disimpan saat pengajuan, jadi surat yang sudah terbit tidak berubah walau data warga diedit kemudian.
- Kop surat, nama Ketua RT, logo, tanda tangan, kode nomor surat, dan masa berlaku diatur di menu **Pengaturan**.

### Impor warga dari Excel

1. Menu **Kartu Keluarga → Impor Excel**, unduh template, isi satu baris per orang.
2. Unggah untuk melihat pratinjau. Bila ada kesalahan, tidak ada yang disimpan sampai semuanya diperbaiki.
3. Klik **Simpan**. NIK yang sudah terdaftar di KK yang sama dilewati, tidak ditimpa.

NIK dan No. KK harus berformat Teks, karena Excel membulatkan angka lebih dari 15 digit. File hasil export Data Warga juga bisa diimpor.

## 5. Foto Kartu Keluarga

- Unggah di halaman **detail KK** (kartu "Foto / Scan Kartu Keluarga") atau saat tambah/edit KK. Format JPG, PNG, WEBP, atau PDF, maksimal 5 MB (ubah lewat `FOTO_KK_MAX_MB` di `.env`).
- File disimpan di folder `uploads/kk/` dengan nama acak, **tidak** bisa dibuka langsung lewat URL — hanya pengurus dan warga pemilik KK yang sudah login.
- Mengganti foto otomatis menghapus file lama; menghapus KK juga menghapus fotonya.
- Jenis file dicek dari isinya, jadi file lain yang sekadar diganti namanya menjadi `.jpg` akan ditolak.

### Update dari versi sebelumnya (v3 → v4)

1. Salin file-file baru menimpa folder aplikasi lama.
2. Jalankan `npm install` (ada library baru: `multer` untuk upload).
3. Jalankan `npm run db:init` — menambah kolom foto pada tabel `kartu_keluarga` secara otomatis; data lama tidak berubah.
4. Jalankan ulang aplikasi (`npm start`).

## 6. Pengaturan

Menu **Pengaturan** (khusus pengurus) menggantikan pengaturan identitas RT yang dulu ada di `.env`.

- **Wilayah:** RT, RW, Kampung/Dusun, Desa/Kelurahan, Kecamatan, Kabupaten/Kota, Provinsi, Negara, Kode Pos → tampil di kop surat, laporan, judul aplikasi, dan jadi isian awal saat menambah KK baru.
- **Logo** (PNG/JPG, maks. 2 MB) → kop surat & laporan PDF, halaman masuk, menu samping.
- **Tanda tangan Ketua RT** (sebaiknya PNG berlatar transparan) → di semua surat (bisa dimatikan) dan laporan kas PDF. Gambar tanda tangan tidak bisa dibuka warga atau orang lain lewat URL.
- Mengubah RT/RW di Pengaturan **tidak** mengubah alamat KK yang sudah tersimpan; edit KK-nya bila perlu.

### Update dari versi sebelumnya (v4 → v5)

> Setiap kali update versi, selalu jalankan **`npm install`** dulu, lalu `npm run db:init`.

1. Salin file-file baru menimpa folder aplikasi lama, lalu jalankan `npm install`.
2. Jalankan `npm run db:init` — membuat tabel `pengaturan` dan **otomatis memindahkan** isian lama dari `.env` (NAMA_RT, KELURAHAN, KECAMATAN, KOTA, KETUA_RT, dll.).
3. Jalankan ulang aplikasi (`npm start`), buka menu **Pengaturan**, lengkapi Kampung/Provinsi/Kode Pos, lalu unggah logo & tanda tangan.
4. Baris identitas RT di `.env` boleh dihapus setelah itu.

## 7. Email SMTP & Notifikasi

Menu **Pengaturan → tab Email SMTP**.

1. Isi **host, port, keamanan (STARTTLS/SSL), username, password** SMTP dari dashboard penyedia (mis. Sumopod), serta **email pengirim** yang sudah diverifikasi di penyedia tersebut.
2. Isi email Anda di **Kirim email uji ke**, klik **Tes** — tes memakai isian form tanpa menyimpan. Jika berhasil, klik **Simpan**.
3. Nyalakan **Aktifkan pengiriman email**.

Password SMTP disimpan **terenkripsi** (kuncinya dari `SESSION_SECRET` di `.env` — jika `SESSION_SECRET` diganti, isi ulang password SMTP).

**Notifikasi surat:**

| Kejadian | Penerima | Isi |
|---|---|---|
| Warga mengajukan surat | Pengurus — daftar email di pengaturan, atau email akun Ketua & Sekretaris | Data pengajuan + tombol "Periksa" |
| Surat disetujui | Warga | Nomor surat, masa berlaku, **lampiran PDF surat** |
| Surat ditolak | Warga | Alasan penolakan + tombol "Ajukan Ulang" |

- **Email warga** disimpan di data setiap warga (kolom *Email* di form Tambah/Edit Warga dan Mutasi Masuk). Warga juga bisa mengisi email anggota keluarganya sendiri lewat **Keluarga Saya → Perbarui**.
- Urutan penerima notifikasi untuk warga: email yang diisi saat pengajuan → email di data warga yang dibuatkan surat → email akun warga di KK tersebut. Kolom email di form pengajuan terisi otomatis dari data warga.
- Email akun bisa diisi di **Akun saya** (menu bawah) atau di **Akun Pengguna**.
- Isi **Alamat aplikasi** (mis. `http://192.168.1.10:3000`) agar email berisi tombol tautan.
- Bila email gagal (SMTP mati, password salah), surat **tetap** tersimpan/disetujui; kegagalan tampil di pesan dan di **Riwayat Pengiriman**.

### Update dari versi sebelumnya (v5 → v6)

1. Salin file-file baru menimpa folder aplikasi lama.
2. Jalankan **`npm install`** (library baru: `nodemailer`).
3. Jalankan `npm run db:init` (menambah kolom email di data warga & akun, serta tabel riwayat email).
4. `npm start`, lalu buka **Pengaturan → Email SMTP**.

### Update dari versi sebelumnya (v6.1 → v6.2)

1. Hentikan aplikasi, lalu backup database dan folder `uploads/`.
2. Salin file baru, jalankan `npm install`, lalu `npm run db:init`.
3. Isi `SESSION_SECRET` di `.env` dengan teks acak (lihat bagian Instalasi). Bila password SMTP pernah disimpan, isi ulang.
4. `npm start`. Semua pengguna perlu masuk ulang.

### Update dari versi sebelumnya (v6.2 → v6.3)

1. Hentikan aplikasi, lalu `npm run backup`.
2. Salin file baru, jalankan `npm install`, `npm run db:init`, lalu `npm start`.
3. Akun admin lama menjadi Ketua / Admin. Buat akun Sekretaris dan Bendahara di menu Akun Pengguna.

### Update dari versi sebelumnya (v6.3 → v6.4)

Salin file baru, `npm install`, `npm run db:init`, lalu `npm start`. Isi nama Ketua RW di menu Pengaturan.

## 8. Struktur folder

```
app.js               ← titik masuk aplikasi
config/db.js         ← koneksi MySQL
config/helpers.js    ← format rupiah/tanggal, pilihan dropdown
middleware/auth.js   ← cek login & peran
middleware/keamanan.js ← anti-CSRF, pembatas login, pengecekan sesi
config/kk.js         ← daftar KK aktif/arsip, ganti kepala keluarga
config/peran.js      ← peran & bidang aksesnya
config/log.js        ← pencatat log aktivitas
scripts/             ← backup & jadwal backup
tests/               ← tes otomatis (npm test)
routes/              ← logika tiap menu (kk, warga, mutasi, iuran, kas, laporan, users, surat, portal)
config/surat.js      ← penomoran & cetak PDF surat
config/jenisSurat.js ← jenis surat & isian khususnya
config/imporWarga.js ← baca & periksa Excel
config/fotoKK.js     ← upload & penyimpanan foto KK
config/pengaturan.js ← pengaturan, logo & tanda tangan
config/kop.js        ← kop surat PDF
config/email.js      ← kirim email SMTP (nodemailer)
config/notifikasi.js ← email notifikasi surat
uploads/kk/          ← file foto KK (dibuat otomatis)
uploads/pengaturan/  ← logo & tanda tangan
views/               ← tampilan EJS
database/schema.sql  ← struktur tabel
database/init.js     ← membuat database + admin
database/seed.js     ← data contoh
```

## 9. Tabel database

`kartu_keluarga`, `warga`, `users`, `mutasi`, `iuran`, `kas`, `surat_domisili`, `pengaturan`, `email_log`, `log_aktivitas`. Lihat `database/schema.sql` untuk detail kolom.

## 10. Backup data

```bash
npm run backup
```

Hasilnya di `backups/harian-TANGGAL-JAM/`: `database.sql` dan salinan folder `uploads/`. 30 backup terakhir disimpan. Opsi di `.env`: `BACKUP_DIR` (sebaiknya drive lain), `BACKUP_SIMPAN`, `MYSQLDUMP_PATH`.

Jadwal otomatis tiap hari jam 20.00 di Windows (sekali saja):

```bash
powershell -ExecutionPolicy Bypass -File scripts\jadwal-backup.ps1
```

Memulihkan (menimpa data sekarang): impor `database.sql` ke database `pendataan_warga_rt` lewat phpMyAdmin atau `mysql -u root -p pendataan_warga_rt < database.sql`, lalu salin kembali folder `uploads/`.

Backup berisi NIK dan foto KK. Jangan unggah ke GitHub atau tempat umum.

## 11. Catatan keamanan

Data NIK dan KK termasuk data pribadi. Aplikasi ini dirancang untuk dipakai di komputer/jaringan lokal. Jika ingin dibuka lewat internet, gunakan HTTPS dan password yang kuat, serta isi `TRUST_PROXY=1` di `.env` bila memakai proxy/tunnel.

- Login dikunci 15 menit setelah 5 kali gagal.
- Akun yang dihapus atau di-reset langsung keluar dari semua perangkat.

## 12. Tes otomatis

`npm test` memakai database terpisah berawalan `pendataan_warga_rt_uji` yang dibuat dan dihapus sendiri; data asli tidak disentuh.
