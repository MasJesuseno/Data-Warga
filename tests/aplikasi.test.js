// Tes otomatis: npm test. Memakai database terpisah berakhiran _uji yang dibuat & dihapus sendiri.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn, spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
require('dotenv').config({ quiet: true });
const mysql = require('mysql2/promise');

const AKAR = path.join(__dirname, '..');
const DB = 'pendataan_warga_rt_uji';
const PORT = 3987;
const URL_ = `http://localhost:${PORT}`;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'warga-uji-'));
const env = { ...process.env, DB_NAME: DB, PORT: String(PORT), SESSION_SECRET: 'x'.repeat(40), UPLOAD_DIR: path.join(tmp, 'uploads'),
  BACKUP_DIR: path.join(tmp, 'backups'), ADMIN_USERNAME: 'admin', ADMIN_PASSWORD: 'admin123', TRUST_PROXY: '' };
let db, server;

class Klien {
  constructor() { this.kuki = ''; }
  async minta(jalur, isi, header = {}) {
    const r = await fetch(URL_ + jalur, { method: isi ? 'POST' : 'GET', redirect: 'manual', headers: { cookie: this.kuki, ...header }, body: isi ? new URLSearchParams(isi) : undefined });
    const k = r.headers.get('set-cookie');
    if (k) this.kuki = k.split(';')[0];
    return { status: r.status, ke: r.headers.get('location'), teks: r.headers.get('content-type')?.includes('text') ? await r.text() : await r.arrayBuffer(), header: r.headers };
  }
  masuk(username, password) { return this.minta('/login', { username, password }); }
}
const satu = async (sql, p) => (await db.query(sql, p))[0][0];
const admin = new Klien();
const nik = (n) => String(3201010101010000n + BigInt(n));
const buatKK = async (n) => (await db.query('INSERT INTO kartu_keluarga SET ?', [{ no_kk: nik(n), kepala_keluarga: `Kepala ${n}`, alamat: 'Jl. Uji', rt: '001', rw: '002' }]))[0].insertId;
const buatWarga = async (kk_id, n) => (await db.query('INSERT INTO warga SET ?', [{ kk_id, nik: nik(n), nama: `Warga ${n}`, jenis_kelamin: 'L' }]))[0].insertId;

before(async () => {
  const c = await mysql.createConnection({ host: env.DB_HOST || 'localhost', port: Number(env.DB_PORT || 3306), user: env.DB_USER || 'root', password: env.DB_PASSWORD || '' });
  await c.query(`DROP DATABASE IF EXISTS ${DB}`);
  await c.end();
  const r = spawnSync(process.execPath, ['database/init.js'], { cwd: AKAR, env, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  db = mysql.createPool({ host: env.DB_HOST || 'localhost', port: Number(env.DB_PORT || 3306), user: env.DB_USER || 'root', password: env.DB_PASSWORD || '', database: DB, dateStrings: true });
  server = spawn(process.execPath, ['app.js'], { cwd: AKAR, env, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((ok, gagal) => { server.stdout.once('data', ok); server.once('exit', () => gagal(new Error('server berhenti'))); });
});
after(async () => {
  server?.kill();
  if (db) { await db.query(`DROP DATABASE IF EXISTS ${DB}`); await db.end(); }
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('password awal wajib diganti sebelum memakai menu lain', async () => {
  assert.equal((await admin.masuk('admin', 'admin123')).ke, '/');
  assert.equal((await admin.minta('/dashboard')).ke, '/ganti-password');
  assert.equal((await admin.minta('/kk/tambah', { no_kk: nik(1) })).ke, '/ganti-password');
  assert.match((await admin.minta('/ganti-password')).teks, /password awal/);
  await admin.minta('/ganti-password', { lama: 'admin123', baru: 'admin123', konfirmasi: 'admin123' });
  assert.equal((await admin.minta('/dashboard')).ke, '/ganti-password');
  await admin.minta('/ganti-password', { lama: 'admin123', baru: 'rahasia-baru', konfirmasi: 'rahasia-baru' });
  assert.equal((await admin.minta('/dashboard')).status, 200);
});

test('semua halaman pengurus & export terbuka', async () => {
  const kk = await buatKK(100); const w = await buatWarga(kk, 101);
  for (const j of ['/dashboard', '/kk', '/kk?status=arsip', '/kk/tambah', `/kk/${kk}`, `/kk/${kk}/edit`, '/warga', '/warga/tambah', `/warga/${w}/edit`, '/mutasi', '/mutasi/masuk', '/mutasi/keluar',
    '/iuran', `/iuran/bayar?kk_id=${kk}`, '/kas', '/kas/tambah', '/laporan', '/surat', '/surat?status=Dibatalkan', '/surat/buat', '/users', '/users/tambah', '/pengaturan', '/pengaturan/email', '/ganti-password',
    '/laporan/export/warga.xlsx', '/laporan/export/iuran.xlsx', '/laporan/export/kas.xlsx', '/laporan/export/mutasi.xlsx', '/laporan/export/rekap.pdf', '/laporan/export/kas.pdf']) {
    assert.equal((await admin.minta(j)).status, 200, j);
  }
  const wb = new (require('exceljs').Workbook)();
  await wb.xlsx.load((await admin.minta('/laporan/export/warga.xlsx')).teks);
  assert.equal(wb.getWorksheet('Data Warga').getCell('B5').value, nik(101));
});

test('form dari situs lain ditolak, dari aplikasi sendiri diterima', async () => {
  const kk = await buatKK(150);
  const jahat = [{ origin: 'https://jahat.example' }, { origin: 'null' }, { 'sec-fetch-site': 'cross-site' }, { referer: 'https://jahat.example/x' }];
  for (const h of jahat) assert.equal((await admin.minta(`/kk/${kk}/hapus`, { a: 1 }, h)).status, 403);
  assert.ok(await satu('SELECT id FROM kartu_keluarga WHERE id = ?', [kk]));
  assert.equal((await admin.minta(`/kk/${kk}/hapus`, { a: 1 }, { origin: URL_ })).ke, '/kk');
  assert.equal(await satu('SELECT id FROM kartu_keluarga WHERE id = ?', [kk]), undefined);
});

test('KK beriuran tidak bisa dihapus; arsip menjaga saldo kas', async () => {
  const kk = await buatKK(200); const w = await buatWarga(kk, 201);
  const saldo = async () => Number((await satu("SELECT COALESCE(SUM(IF(jenis='Masuk',jumlah,-jumlah)),0) s FROM kas")).s);
  const awal = await saldo();
  await admin.minta('/iuran/bayar', { kk_id: kk, tahun: 2026, bulan: 1, jumlah: '-5000', tanggal_bayar: '2026-01-05' });
  assert.equal(await saldo(), awal);
  await admin.minta('/iuran/bayar', { kk_id: kk, tahun: 2026, bulan: 1, jumlah: 20000, tanggal_bayar: '2026-01-05' });
  assert.equal(await saldo(), awal + 20000);
  await admin.minta(`/kk/${kk}/hapus`, { a: 1 });
  await assert.rejects(db.query('DELETE FROM kartu_keluarga WHERE id = ?', [kk]), { code: 'ER_ROW_IS_REFERENCED_2' });
  await admin.minta(`/kk/${kk}/arsip`, { a: 1 });
  assert.equal((await satu('SELECT status FROM kartu_keluarga WHERE id = ?', [kk])).status, 'Aktif', 'masih ada anggota aktif');
  await admin.minta('/mutasi/keluar', { warga_id: w, jenis: 'Pindah Keluar', tanggal: '2026-02-01' });
  await admin.minta(`/kk/${kk}/arsip`, { a: 1 });
  assert.equal((await satu('SELECT status FROM kartu_keluarga WHERE id = ?', [kk])).status, 'Arsip');
  assert.equal(await saldo(), awal + 20000);
  await admin.minta('/iuran/bayar', { kk_id: kk, tahun: 2026, bulan: 2, jumlah: 20000, tanggal_bayar: '2026-02-05' });
  assert.equal(await saldo(), awal + 20000, 'KK arsip tidak bisa ditagih');
  assert.match((await admin.minta('/iuran?tahun=2026')).teks, /Kepala 200/);
  assert.doesNotMatch((await admin.minta('/iuran?tahun=2027')).teks, /Kepala 200/);
  await admin.minta(`/warga/${w}/edit`, { nik: nik(201), nama: 'Warga 201', jenis_kelamin: 'L', kk_id: kk, status: 'Aktif' });
  assert.equal((await satu('SELECT status FROM warga WHERE id = ?', [w])).status, 'Pindah');
  await admin.minta(`/kk/${kk}/pulihkan`, { a: 1 });
  assert.equal((await satu('SELECT status FROM kartu_keluarga WHERE id = ?', [kk])).status, 'Aktif');
});

test('surat bernomor hanya bisa dibatalkan dan nomornya tidak dipakai ulang', async () => {
  const w = await buatWarga(await buatKK(300), 301);
  const buat = async () => (await admin.minta('/surat/buat', { warga_id: w, alamat_ktp: 'Jl. Merdeka No. 5 Bogor', keperluan: 'Uji', langsung_setujui: 1 })).ke;
  const s1 = await buat(); const id = s1.split('/').pop();
  assert.equal((await admin.minta(`${s1}/pdf`)).status, 200);
  await admin.minta(`${s1}/hapus`, { a: 1 });
  assert.ok(await satu('SELECT id FROM surat_domisili WHERE id = ?', [id]));
  await admin.minta(`${s1}/batalkan`, { catatan: 'Salah data' });
  assert.equal((await satu('SELECT status FROM surat_domisili WHERE id = ?', [id])).status, 'Dibatalkan');
  assert.match((await admin.minta(s1)).teks, /Alasan dibatalkan/);
  assert.equal((await admin.minta(`${s1}/pdf`)).status, 404);
  const s2 = await buat();
  const [a, b] = [await satu('SELECT nomor_urut n FROM surat_domisili WHERE id=?', [id]), await satu('SELECT nomor_urut n FROM surat_domisili WHERE id=?', [s2.split('/').pop()])];
  assert.equal(b.n, a.n + 1);
});

test('akses warga: hanya KK sendiri, dan langsung tercabut saat reset/hapus/arsip', async () => {
  const kk = await buatKK(400); await buatWarga(kk, 401); const lain = await buatWarga(await buatKK(410), 411);
  await admin.minta('/users/tambah', { username: 'warga1', nama: 'W', role: 'warga', kk_id: kk, password: 'awal-12345' });
  const id = (await satu("SELECT id FROM users WHERE username='warga1'")).id;
  const a = new Klien(), b = new Klien();
  await a.masuk('warga1', 'awal-12345');
  assert.equal((await a.minta('/portal')).ke, '/ganti-password');
  await b.masuk('warga1', 'awal-12345');
  await a.minta('/ganti-password', { lama: 'awal-12345', baru: 'baru-12345', konfirmasi: 'baru-12345' });
  assert.equal((await a.minta('/portal')).status, 200);
  assert.equal((await a.minta('/portal/surat')).status, 200);
  assert.equal((await b.minta('/portal')).ke, '/login', 'perangkat lain keluar saat password diganti');
  assert.equal((await a.minta('/kk')).status, 403);
  assert.equal((await a.minta(`/portal/anggota/${lain}/edit`)).ke, '/portal');
  await admin.minta(`/users/${id}/reset`, { password: 'reset-12345' });
  assert.equal((await a.minta('/portal')).ke, '/login');
  await a.masuk('warga1', 'reset-12345');
  assert.equal((await a.minta('/portal')).ke, '/ganti-password');
  await db.query("UPDATE kartu_keluarga SET status='Arsip' WHERE id=?", [kk]);
  assert.equal((await a.minta('/portal')).ke, '/login');
  assert.equal((await a.masuk('warga1', 'reset-12345')).ke, '/login');
  await db.query("UPDATE kartu_keluarga SET status='Aktif' WHERE id=?", [kk]);
  assert.equal((await a.masuk('warga1', 'reset-12345')).ke, '/');
  await admin.minta(`/users/${id}/hapus`, { a: 1 });
  assert.equal((await a.minta('/portal')).ke, '/login');
});

test('login dibatasi setelah 5 kali gagal, akun lain tidak ikut terkunci', async () => {
  await admin.minta('/users/tambah', { username: 'admin2', nama: 'A2', role: 'admin', password: 'benar-12345' });
  const k = new Klien();
  await Promise.all(Array.from({ length: 5 }, () => new Klien().masuk('admin2', 'salah')));
  assert.equal((await k.masuk('admin2', 'benar-12345')).ke, '/login');
  assert.match((await k.minta('/login')).teks, /Terlalu banyak percobaan/);
  assert.equal((await new Klien().masuk('admin', 'rahasia-baru')).ke, '/');
});

test('SESSION_SECRET contoh ditolak saat start', () => {
  const r = spawnSync(process.execPath, ['app.js'], { cwd: AKAR, env: { ...env, PORT: '3988', SESSION_SECRET: 'ganti-dengan-kata-acak-yang-panjang' }, encoding: 'utf8', timeout: 15000 });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /SESSION_SECRET/);
});

test('backup lengkap, bisa dipulihkan, dan hanya merotasi folder harian', async () => {
  const B = env.BACKUP_DIR;
  for (const d of ['harian-20200101-000000', 'harian-20200102-000000', 'awal-jangan-dihapus']) fs.mkdirSync(path.join(B, d), { recursive: true });
  const r = spawnSync(process.execPath, ['scripts/backup.js'], { cwd: AKAR, env: { ...env, BACKUP_SIMPAN: '2' }, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const isi = fs.readdirSync(B).sort();
  assert.equal(isi.length, 3); assert.ok(isi.includes('awal-jangan-dihapus')); assert.ok(!isi.includes('harian-20200101-000000'));
  const sql = fs.readFileSync(path.join(B, isi.filter((x) => x.startsWith('harian-')).pop(), 'database.sql'), 'utf8');
  const c = await mysql.createConnection({ host: env.DB_HOST || 'localhost', port: Number(env.DB_PORT || 3306), user: env.DB_USER || 'root', password: env.DB_PASSWORD || '', multipleStatements: true });
  try {
    await c.query(`DROP DATABASE IF EXISTS ${DB}_pulih; CREATE DATABASE ${DB}_pulih; USE ${DB}_pulih`);
    await c.query(sql);
    const [[p]] = await c.query('SELECT COUNT(*) n FROM warga');
    assert.equal(p.n, (await satu('SELECT COUNT(*) n FROM warga')).n);
  } finally { await c.query(`DROP DATABASE IF EXISTS ${DB}_pulih`); await c.end(); }
});
