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
  ];
  for (const [tabel, kolom, def] of kolomBaru) {
    const [[ada]] = await conn.query(
      'SELECT COUNT(*) n FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND COLUMN_NAME = ?', [dbName, tabel, kolom]);
    if (!ada.n) {
      await conn.query(`ALTER TABLE \`${tabel}\` ADD COLUMN \`${kolom}\` ${def}`);
      console.log(`✔ Kolom ${tabel}.${kolom} ditambahkan.`);
    }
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
    await conn.query("INSERT INTO users (username, password_hash, nama, role) VALUES (?, ?, 'Ketua RT', 'admin')", [username, hash]);
    console.log(`✔ Akun admin dibuat → username: ${username} | password: ${password}`);
  } else {
    console.log(`• Akun admin "${username}" sudah ada.`);
  }

  await conn.end();
})().catch((err) => {
  console.error('✘ Gagal inisialisasi database:', err.message);
  process.exit(1);
});
