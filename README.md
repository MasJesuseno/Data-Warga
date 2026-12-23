# Sistem Pendataan Warga RT

Aplikasi web untuk pengurus RT: data Kartu Keluarga & anggota, mutasi warga (lahir, meninggal, pindah masuk/keluar), iuran bulanan & buku kas, laporan statistik, serta export Excel/PDF. Warga bisa login untuk melihat data keluarganya dan status iuran.

**Teknologi:** Node.js + Express, MySQL, EJS + Bootstrap 5, Chart.js, ExcelJS, PDFKit. Semua library tampilan ikut terpasang lewat `npm install`, jadi aplikasi tetap jalan tanpa internet.

---

## 1. Yang perlu disiapkan

- **Node.js** versi 18 atau lebih baru → https://nodejs.org (pilih LTS)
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
SESSION_SECRET=isi-dengan-kata-acak-panjang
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

> ⚠️ Segera ganti password admin lewat menu **Ganti password** setelah login pertama.

## 3. Fitur

### Untuk pengurus (admin)
| Menu | Isi |
|---|---|
| Dashboard | Jumlah KK & warga, L/P, saldo kas, grafik usia, progres iuran bulan ini, mutasi terbaru |
| Kartu Keluarga | Tambah/edit/hapus KK, **unggah foto/scan KK** (JPG, PNG, WEBP, PDF), lihat anggota, buat akun login warga, riwayat iuran |
| Data Warga | Cari & filter warga (nama/NIK/No. KK/email, L/P, status), edit data termasuk **email**, export Excel |
| Mutasi Warga | **Lahir / Pindah Masuk** → menambah warga baru ke KK. **Meninggal / Pindah Keluar** → mengubah status warga (data tidak dihapus, riwayat tetap ada) |
| Iuran Warga | Tabel 12 bulan per KK, catat bayar (bisa beberapa bulan sekaligus), batalkan pembayaran. Pembayaran otomatis masuk Buku Kas |
| Buku Kas | Pemasukan/pengeluaran, saldo berjalan, filter bulan/tahun, export Excel & PDF |
| Laporan & Export | Statistik usia, agama, pendidikan, pekerjaan, mutasi tahun ini; export Excel (warga, KK, iuran, kas, mutasi) & PDF (rekap warga, laporan kas) |
| Surat Domisili | Periksa pengajuan Surat Keterangan Domisili dari warga, rapikan isian, setujui (nomor surat otomatis) atau tolak dengan alasan; bisa juga membuat surat langsung. Cetak PDF berkop surat |
| Akun Pengguna | Tambah akun admin/warga, reset password, hapus akun |
| Pengaturan → Email SMTP | Server SMTP (mis. Sumopod), tes kirim email, notifikasi Surat Domisili, riwayat pengiriman |
| Pengaturan | RT, RW, Kampung, Desa/Kelurahan, Kecamatan, Kabupaten/Kota, Provinsi, Negara, Kode Pos; nama Ketua RT, alamat sekretariat, kode & masa berlaku surat, iuran bulanan; **upload logo** dan **tanda tangan Ketua RT** |

### Untuk warga
- Melihat data KK dan anggota keluarganya, termasuk melihat/mengunduh foto KK keluarganya sendiri
- Memperbarui No. HP, pekerjaan, pendidikan, status perkawinan (NIK, nama, tanggal lahir hanya bisa diubah pengurus)
- Melihat status iuran per bulan dan saldo kas RT
- Mengajukan **Surat Keterangan Domisili** untuk dirinya/anggota keluarga (bagi yang alamat KTP-nya di wilayah lain), memantau statusnya, dan mengunduh PDF setelah disetujui

## 4. Surat Keterangan Domisili

Alur: **warga mengajukan → pengurus memeriksa → disetujui / ditolak → warga mengunduh PDF**.

- Data diri (NIK, nama, TTL, pekerjaan, dll.) diambil dari data warga; alamat domisili dari Kartu Keluarga di RT. Warga hanya mengisi alamat sesuai KTP, sejak kapan tinggal, dan keperluan.
- Nomor surat dibuat otomatis saat disetujui, urut per tahun, contoh: `001/SKD/RT001/RW005/X/2026`.
- Isi surat disimpan saat pengajuan, jadi surat yang sudah terbit tidak berubah walau data warga diedit kemudian.
- Kop surat, nama Ketua RT, logo, tanda tangan, kode nomor surat, dan masa berlaku diatur di menu **Pengaturan**.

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
- **Tanda tangan Ketua RT** (sebaiknya PNG berlatar transparan) → di Surat Keterangan Domisili (bisa dimatikan) dan laporan kas PDF. Gambar tanda tangan tidak bisa dibuka warga atau orang lain lewat URL.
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

**Notifikasi Surat Domisili:**

| Kejadian | Penerima | Isi |
|---|---|---|
| Warga mengajukan surat | Pengurus — daftar email di pengaturan, atau email semua akun admin | Data pengajuan + tombol "Periksa" |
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

## 8. Struktur folder

```
app.js               ← titik masuk aplikasi
config/db.js         ← koneksi MySQL
config/helpers.js    ← format rupiah/tanggal, pilihan dropdown
middleware/auth.js   ← cek login & peran
routes/              ← logika tiap menu (kk, warga, mutasi, iuran, kas, laporan, users, surat, portal)
config/surat.js      ← penomoran & cetak PDF surat domisili
config/fotoKK.js     ← upload & penyimpanan foto KK
config/pengaturan.js ← pengaturan, logo & tanda tangan
config/kop.js        ← kop surat PDF
config/email.js      ← kirim email SMTP (nodemailer)
config/notifikasi.js ← email notifikasi surat domisili
uploads/kk/          ← file foto KK (dibuat otomatis)
uploads/pengaturan/  ← logo & tanda tangan
views/               ← tampilan EJS
database/schema.sql  ← struktur tabel
database/init.js     ← membuat database + admin
database/seed.js     ← data contoh
```

## 9. Tabel database

`kartu_keluarga`, `warga`, `users`, `mutasi`, `iuran`, `kas`, `surat_domisili`, `pengaturan`, `email_log`. Lihat `database/schema.sql` untuk detail kolom.

## 10. Backup data

Rutin backup database, misalnya:

```bash
mysqldump -u root -p pendataan_warga_rt > backup-warga.sql
```

Di XAMPP bisa juga lewat phpMyAdmin → Export.

**Jangan lupa ikut salin folder `uploads/`** — foto KK, logo, dan tanda tangan disimpan sebagai file di sana, bukan di database.

## 11. Catatan keamanan

Data NIK dan KK termasuk data pribadi. Aplikasi ini dirancang untuk dipakai di komputer/jaringan lokal. Jika ingin dibuka lewat internet, gunakan HTTPS, ganti `SESSION_SECRET`, dan pakai password yang kuat.
