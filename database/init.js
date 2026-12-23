// Membuat database, tabel, dan akun admin awal.
// Jalankan: npm run db:init
require('dotenv').config({ quiet: true });
const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');
const bcrypt = require('bcryptjs');

(async () => {
  const dbName = process.env.DB_NAME || 'pendataan_warga_rt';
  const conn = await mysql.createConnection({
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    multipleStatements: true,
  });

  await conn.query(`CREATE DATABASE IF NOT EXISTS \`${dbName}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
  await conn.query(`USE \`${dbName}\``);
  await conn.query(fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8'));
  console.log(`✔ Database "${dbName}" dan tabel siap.`);

  // Migrasi untuk database versi lama: tambahkan kolom yang belum ada
  const kolomBaru = [
    ['kartu_keluarga', 'foto_kk', "VARCHAR(100) NULL AFTER status_rumah"],
    ['kartu_keluarga', 'foto_kk_diunggah', "TIMESTAMP NULL AFTER foto_kk"],
    ['users', 'email', "VARCHAR(150) NULL AFTER role"],
    ['warga', 'email', "VARCHAR(150) NULL AFTER no_hp"],
    ['surat_domisili', 'email_notifikasi', "VARCHAR(150) NULL AFTER keperluan"],
    ['kartu_keluarga', 'status', "ENUM('Aktif','Arsip') NOT NULL DEFAULT 'Aktif' AFTER foto_kk_diunggah"],
    ['kartu_keluarga', 'diarsipkan_pada', 'TIMESTAMP NULL AFTER status'],
    ['users', 'wajib_ganti_password', 'TINYINT(1) NOT NULL DEFAULT 0 AFTER kk_id'],
    ['users', 'versi_sesi', 'INT NOT NULL DEFAULT 0 AFTER wajib_ganti_password'],
    ['surat_domisili', 'jenis', "VARCHAR(20) NOT NULL DEFAULT 'domisili' AFTER id"],
    ['surat_domisili', 'data_tambahan', 'TEXT NULL AFTER keperluan'],
    ['mutasi', 'kepala_baru_id', 'INT NULL AFTER keterangan'],
    ['mutasi', 'hubungan_lama', 'VARCHAR(30) NULL AFTER kepala_baru_id'],
  ];
  for (const [tabel, kolom, def] of kolomBaru) {
    const [[ada]] = await conn.query(
      'SELECT COUNT(*) n FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND COLUMN_NAME = ?', [dbName, tabel, kolom]);
    if (!ada.n) {
      await conn.query(`ALTER TABLE \`${tabel}\` ADD COLUMN \`${kolom}\` ${def}`);
      console.log(`✔ Kolom ${tabel}.${kolom} ditambahkan.`);
    }
  }

  // Status surat 'Dibatalkan'
  const [[st]] = await conn.query("SELECT COLUMN_TYPE t FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'surat_domisili' AND COLUMN_NAME = 'status'", [dbName]);
  if (!st.t.includes('Dibatalkan')) {
    await conn.query("ALTER TABLE surat_domisili MODIFY status ENUM('Diajukan','Disetujui','Ditolak','Dibatalkan') NOT NULL DEFAULT 'Diajukan'");
    console.log('✔ Status surat "Dibatalkan" ditambahkan.');
  }

  // Peran Sekretaris & Bendahara
  const [[pr]] = await conn.query("SELECT COLUMN_TYPE t FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'users' AND COLUMN_NAME = 'role'", [dbName]);
  if (!pr.t.includes('sekretaris')) {
    await conn.query("ALTER TABLE users MODIFY role ENUM('admin','sekretaris','bendahara','warga') NOT NULL DEFAULT 'warga'");
    console.log('✔ Peran Sekretaris & Bendahara ditambahkan.');
  }

  // KK yang punya iuran tidak boleh terhapus (dulu: iuran & catatan kasnya ikut hilang)
  const [[fk]] = await conn.query("SELECT DELETE_RULE r FROM information_schema.REFERENTIAL_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = ? AND CONSTRAINT_NAME = 'fk_iuran_kk'", [dbName]);
  if (fk && fk.r === 'CASCADE') {
    await conn.query('ALTER TABLE iuran DROP FOREIGN KEY fk_iuran_kk');
    await conn.query('ALTER TABLE iuran ADD CONSTRAINT fk_iuran_kk FOREIGN KEY (kk_id) REFERENCES kartu_keluarga(id) ON DELETE RESTRICT');
    console.log('✔ Riwayat iuran & kas dilindungi dari penghapusan KK.');
  }

  // Isi pengaturan awal (nilai lama di .env ikut dipindahkan). Yang sudah ada tidak ditimpa.
  const { DAFTAR } = require('../config/pengaturan');
  const [r] = await conn.query('INSERT IGNORE INTO pengaturan (kunci, nilai) VALUES ?', [Object.entries(DAFTAR)]);
  if (r.affectedRows) console.log(`✔ ${r.affectedRows} pengaturan awal dibuat (bisa diubah di menu Pengaturan).`);

  const username = process.env.ADMIN_USERNAME || 'admin';
  const password = process.env.ADMIN_PASSWORD || 'admin123';
  const [rows] = await conn.query('SELECT id FROM users WHERE username = ?', [username]);
  if (rows.length === 0) {
    const hash = await bcrypt.hash(password, 10);
    await conn.query("INSERT INTO users (username, password_hash, nama, role, wajib_ganti_password) VALUES (?, ?, 'Ketua RT', 'admin', 1)", [username, hash]);
    console.log(`✔ Akun admin dibuat → username: ${username} | password: ${password}`);
  } else {
    console.log(`• Akun admin "${username}" sudah ada.`);
  }

  // Akun lama yang masih memakai password bawaan wajib menggantinya saat masuk
  const [akun] = await conn.query('SELECT id, username, password_hash FROM users WHERE wajib_ganti_password = 0');
  for (const a of akun) {
    for (const p of ['admin123', 'warga123']) {
      if (await bcrypt.compare(p, a.password_hash)) {
        await conn.query('UPDATE users SET wajib_ganti_password = 1 WHERE id = ?', [a.id]);
        console.log(`• Akun "${a.username}" masih memakai password bawaan → wajib ganti saat masuk.`);
      }
    }
  }

  await conn.end();
})().catch((err) => {
  console.error('✘ Gagal inisialisasi database:', err.message);
  process.exit(1);
});
