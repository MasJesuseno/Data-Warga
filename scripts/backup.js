// Backup database + folder uploads ke folder backups/. Jalankan: npm run backup
// Opsi .env: BACKUP_DIR (mis. drive lain), BACKUP_SIMPAN (jumlah backup yang disimpan, bawaan 30), MYSQLDUMP_PATH
const path = require('path');
const fs = require('fs');
const { spawnSync } = require('child_process');
const AKAR = path.join(__dirname, '..');
require('dotenv').config({ path: path.join(AKAR, '.env'), quiet: true });

const TUJUAN = path.resolve(AKAR, process.env.BACKUP_DIR || 'backups');
const SIMPAN = Math.max(1, Number(process.env.BACKUP_SIMPAN) || 30);
const UPLOADS = path.resolve(AKAR, process.env.UPLOAD_DIR || 'uploads');
const POLA = /^harian-\d{8}-\d{6}$/; // hanya folder berpola ini yang dirotasi

function cariMysqldump() {
  if (process.env.MYSQLDUMP_PATH) return process.env.MYSQLDUMP_PATH;
  const calon = ['C:/xampp/mysql/bin/mysqldump.exe'];
  const induk = 'C:/Program Files/MySQL';
  if (fs.existsSync(induk)) for (const d of fs.readdirSync(induk).sort().reverse()) calon.push(`${induk}/${d}/bin/mysqldump.exe`);
  return calon.find((c) => fs.existsSync(c)) || 'mysqldump';
}

function jalankan() {
  const t = new Date();
  const p = (n) => String(n).padStart(2, '0');
  const nama = `harian-${t.getFullYear()}${p(t.getMonth() + 1)}${p(t.getDate())}-${p(t.getHours())}${p(t.getMinutes())}${p(t.getSeconds())}`;
  const sementara = path.join(TUJUAN, `${nama}.belum-selesai`);
  fs.mkdirSync(sementara, { recursive: true });

  const sql = path.join(sementara, 'database.sql');
  const r = spawnSync(cariMysqldump(), [
    '-h', process.env.DB_HOST || 'localhost', '-P', process.env.DB_PORT || '3306', '-u', process.env.DB_USER || 'root',
    '--single-transaction', '--routines', '--triggers', '--no-tablespaces', '--default-character-set=utf8mb4',
    `--result-file=${sql}`, process.env.DB_NAME || 'pendataan_warga_rt',
  ], { env: { ...process.env, MYSQL_PWD: process.env.DB_PASSWORD || '' }, encoding: 'utf8', windowsHide: true }); // password tidak tampil di daftar proses
  if (r.error) throw new Error(`mysqldump tidak bisa dijalankan (${r.error.code}). Isi MYSQLDUMP_PATH di .env.`);
  if (r.status !== 0) throw new Error(`mysqldump gagal: ${r.stderr}`);
  if (!fs.readFileSync(sql, 'utf8').slice(-300).includes('Dump completed')) throw new Error('Hasil mysqldump tidak lengkap.');

  if (fs.existsSync(UPLOADS)) fs.cpSync(UPLOADS, path.join(sementara, 'uploads'), { recursive: true });
  const jadi = path.join(TUJUAN, nama);
  fs.renameSync(sementara, jadi);

  // Rotasi hanya setelah backup baru berhasil
  for (const d of fs.readdirSync(TUJUAN).filter((x) => POLA.test(x)).sort().reverse().slice(SIMPAN)) {
    fs.rmSync(path.join(TUJUAN, d), { recursive: true, force: true });
  }
  return jadi;
}

try {
  console.log(`✔ Backup selesai: ${jalankan()}`);
} catch (e) {
  console.error(`✘ Backup gagal: ${e.message}`);
  process.exit(1);
}
