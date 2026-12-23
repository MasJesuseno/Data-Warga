-- =============================================
-- Skema Database Sistem Pendataan Warga RT
-- =============================================

CREATE TABLE IF NOT EXISTS kartu_keluarga (
  id INT AUTO_INCREMENT PRIMARY KEY,
  no_kk VARCHAR(16) NOT NULL UNIQUE,
  kepala_keluarga VARCHAR(100) NOT NULL,
  alamat VARCHAR(255) NOT NULL,
  no_rumah VARCHAR(10),
  rt VARCHAR(3) NOT NULL,
  rw VARCHAR(3) NOT NULL,
  kelurahan VARCHAR(100),
  kecamatan VARCHAR(100),
  kota VARCHAR(100),
  kode_pos VARCHAR(5),
  status_rumah ENUM('Milik Sendiri','Kontrak/Sewa','Menumpang','Lainnya') DEFAULT 'Milik Sendiri',
  foto_kk VARCHAR(100) NULL,           -- nama file foto/scan KK di folder uploads/kk
  foto_kk_diunggah TIMESTAMP NULL,
  status ENUM('Aktif','Arsip') NOT NULL DEFAULT 'Aktif', -- Arsip = tidak ditagih & tidak tampil di pilihan, riwayat tetap ada
  diarsipkan_pada TIMESTAMP NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS warga (
  id INT AUTO_INCREMENT PRIMARY KEY,
  kk_id INT NOT NULL,
  nik VARCHAR(16) NOT NULL UNIQUE,
  nama VARCHAR(100) NOT NULL,
  jenis_kelamin ENUM('L','P') NOT NULL,
  tempat_lahir VARCHAR(100),
  tanggal_lahir DATE,
  agama ENUM('Islam','Kristen','Katolik','Hindu','Buddha','Konghucu','Lainnya') DEFAULT 'Islam',
  pendidikan VARCHAR(50),
  pekerjaan VARCHAR(100),
  status_perkawinan ENUM('Belum Kawin','Kawin','Cerai Hidup','Cerai Mati') DEFAULT 'Belum Kawin',
  hubungan_keluarga ENUM('Kepala Keluarga','Istri','Suami','Anak','Menantu','Cucu','Orang Tua','Mertua','Famili Lain','Lainnya') DEFAULT 'Anak',
  kewarganegaraan ENUM('WNI','WNA') DEFAULT 'WNI',
  no_hp VARCHAR(20),
  email VARCHAR(150) NULL,             -- untuk notifikasi email (mis. surat disetujui)
  status ENUM('Aktif','Pindah','Meninggal') DEFAULT 'Aktif',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_warga_kk FOREIGN KEY (kk_id) REFERENCES kartu_keluarga(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS users (
  id INT AUTO_INCREMENT PRIMARY KEY,
  username VARCHAR(50) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  nama VARCHAR(100) NOT NULL,
  role ENUM('admin','sekretaris','bendahara','warga') NOT NULL DEFAULT 'warga', -- admin = Ketua RT
  email VARCHAR(150) NULL,             -- untuk notifikasi email
  kk_id INT NULL,
  wajib_ganti_password TINYINT(1) NOT NULL DEFAULT 0,
  versi_sesi INT NOT NULL DEFAULT 0,   -- dinaikkan saat password berubah agar sesi lama berakhir
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_user_kk FOREIGN KEY (kk_id) REFERENCES kartu_keluarga(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS mutasi (
  id INT AUTO_INCREMENT PRIMARY KEY,
  warga_id INT NULL,
  nik VARCHAR(16) NOT NULL,
  nama VARCHAR(100) NOT NULL,
  jenis ENUM('Lahir','Meninggal','Pindah Masuk','Pindah Keluar') NOT NULL,
  tanggal DATE NOT NULL,
  asal_tujuan VARCHAR(255),
  keterangan TEXT,
  kepala_baru_id INT NULL,             -- pengganti kepala keluarga pada mutasi ini (untuk pemulihan bila catatan dihapus)
  hubungan_lama VARCHAR(30) NULL,      -- hubungan pengganti sebelum menjadi kepala
  dicatat_oleh INT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_mutasi_warga FOREIGN KEY (warga_id) REFERENCES warga(id) ON DELETE SET NULL,
  CONSTRAINT fk_mutasi_user FOREIGN KEY (dicatat_oleh) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS iuran (
  id INT AUTO_INCREMENT PRIMARY KEY,
  kk_id INT NOT NULL,
  bulan TINYINT NOT NULL,
  tahun SMALLINT NOT NULL,
  jumlah DECIMAL(12,2) NOT NULL,
  tanggal_bayar DATE NOT NULL,
  keterangan VARCHAR(255),
  dicatat_oleh INT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uk_iuran (kk_id, bulan, tahun),
  CONSTRAINT fk_iuran_kk FOREIGN KEY (kk_id) REFERENCES kartu_keluarga(id) ON DELETE RESTRICT,
  CONSTRAINT fk_iuran_user FOREIGN KEY (dicatat_oleh) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Buku kas RT. Pembayaran iuran otomatis tercatat sebagai kas masuk (iuran_id terisi).
CREATE TABLE IF NOT EXISTS kas (
  id INT AUTO_INCREMENT PRIMARY KEY,
  tanggal DATE NOT NULL,
  jenis ENUM('Masuk','Keluar') NOT NULL,
  kategori VARCHAR(50) NOT NULL,
  keterangan VARCHAR(255),
  jumlah DECIMAL(12,2) NOT NULL,
  iuran_id INT NULL,
  dicatat_oleh INT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_kas_iuran FOREIGN KEY (iuran_id) REFERENCES iuran(id) ON DELETE CASCADE,
  CONSTRAINT fk_kas_user FOREIGN KEY (dicatat_oleh) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Semua surat (domisili & pengantar): diajukan warga atau dibuat pengurus, lalu disetujui/ditolak.
-- Nama tabel tetap surat_domisili agar data lama tidak perlu dipindah. Jenis surat: lihat config/jenisSurat.js.
-- Data diri disalin saat pengajuan agar isi surat tidak berubah bila data warga diedit kemudian.
CREATE TABLE IF NOT EXISTS surat_domisili (
  id INT AUTO_INCREMENT PRIMARY KEY,
  jenis VARCHAR(20) NOT NULL DEFAULT 'domisili',
  warga_id INT NULL,
  kk_id INT NULL,
  nik VARCHAR(16) NOT NULL,
  nama VARCHAR(100) NOT NULL,
  jenis_kelamin ENUM('L','P'),
  tempat_lahir VARCHAR(100),
  tanggal_lahir DATE,
  agama VARCHAR(20),
  pekerjaan VARCHAR(100),
  status_perkawinan VARCHAR(20),
  kewarganegaraan VARCHAR(5),
  alamat_ktp VARCHAR(255) NOT NULL,
  alamat_domisili VARCHAR(255) NOT NULL,
  tinggal_sejak DATE,
  keperluan VARCHAR(255) NOT NULL,
  data_tambahan TEXT NULL,             -- JSON: isian khusus tiap jenis surat
  email_notifikasi VARCHAR(150) NULL,  -- email warga untuk kabar persetujuan
  status ENUM('Diajukan','Disetujui','Ditolak','Dibatalkan') NOT NULL DEFAULT 'Diajukan',
  catatan VARCHAR(255),
  nomor_urut INT NULL,
  tahun SMALLINT NULL,
  nomor_surat VARCHAR(60) NULL,
  tanggal_surat DATE NULL,
  berlaku_sampai DATE NULL,
  diajukan_oleh INT NULL,
  diproses_oleh INT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uk_nomor (tahun, nomor_urut),
  CONSTRAINT fk_skd_warga FOREIGN KEY (warga_id) REFERENCES warga(id) ON DELETE SET NULL,
  CONSTRAINT fk_skd_kk FOREIGN KEY (kk_id) REFERENCES kartu_keluarga(id) ON DELETE SET NULL,
  CONSTRAINT fk_skd_pengaju FOREIGN KEY (diajukan_oleh) REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT fk_skd_proses FOREIGN KEY (diproses_oleh) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Pengaturan aplikasi (identitas wilayah, pengurus, surat, iuran, logo, tanda tangan) dalam bentuk kunci-nilai
CREATE TABLE IF NOT EXISTS pengaturan (
  kunci VARCHAR(50) PRIMARY KEY,
  nilai TEXT,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Log aktivitas pengguna. Nama & peran disalin agar tetap terbaca walau akunnya dihapus.
CREATE TABLE IF NOT EXISTS log_aktivitas (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  waktu TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  user_id INT NULL,
  pelaku VARCHAR(100) NOT NULL,
  peran VARCHAR(20) NULL,
  aksi VARCHAR(30) NOT NULL,
  objek VARCHAR(30) NOT NULL,
  objek_id INT NULL,
  ringkasan VARCHAR(255) NOT NULL,
  rincian TEXT NULL,                   -- JSON: kolom, nilai lama, nilai baru
  KEY idx_waktu (waktu),
  KEY idx_objek (objek, objek_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Riwayat pengiriman email (untuk memeriksa notifikasi yang terkirim / gagal)
CREATE TABLE IF NOT EXISTS email_log (
  id INT AUTO_INCREMENT PRIMARY KEY,
  waktu TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  jenis VARCHAR(50),
  tujuan VARCHAR(500),
  subjek VARCHAR(255),
  status ENUM('Terkirim','Gagal') NOT NULL,
  keterangan VARCHAR(500)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
