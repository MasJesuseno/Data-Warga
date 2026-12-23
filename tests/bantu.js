// Persiapan bersama untuk tes: database & server terpisah per berkas tes, dibuat dan dihapus sendiri.
const { before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn, spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
require('dotenv').config({ quiet: true });
const mysql = require('mysql2/promise');

const AKAR = path.join(__dirname, '..');
const nik = (n) => String(3201010101010000n + BigInt(n));

module.exports = function siapkan(akhiran, port, setelahSiap = async () => {}) {
  const DB = `pendataan_warga_rt_uji${akhiran}`;
  const URL_ = `http://localhost:${port}`;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'warga-uji-'));
  const env = { ...process.env, DB_NAME: DB, PORT: String(port), SESSION_SECRET: 'x'.repeat(40), UPLOAD_DIR: path.join(tmp, 'uploads'),
    BACKUP_DIR: path.join(tmp, 'backups'), ADMIN_USERNAME: 'admin', ADMIN_PASSWORD: 'admin123', TRUST_PROXY: '' };
  const koneksi = { host: env.DB_HOST || 'localhost', port: Number(env.DB_PORT || 3306), user: env.DB_USER || 'root', password: env.DB_PASSWORD || '' };
  let db, server;

  class Klien {
    constructor() { this.kuki = ''; }
    async minta(jalur, isi, header = {}) {
      const r = await fetch(URL_ + jalur, { method: isi ? 'POST' : 'GET', redirect: 'manual', headers: { cookie: this.kuki, ...header }, body: isi ? (isi instanceof FormData ? isi : new URLSearchParams(isi)) : undefined });
      const k = r.headers.get('set-cookie');
      if (k) this.kuki = k.split(';')[0];
      return { status: r.status, ke: r.headers.get('location'), teks: r.headers.get('content-type')?.includes('text') ? await r.text() : await r.arrayBuffer(), header: r.headers };
    }
    masuk(username, password) { return this.minta('/login', { username, password }); }
  }

  before(async () => {
    const c = await mysql.createConnection(koneksi);
    await c.query(`DROP DATABASE IF EXISTS ${DB}`);
    await c.end();
    const r = spawnSync(process.execPath, ['database/init.js'], { cwd: AKAR, env, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    db = mysql.createPool({ ...koneksi, database: DB, dateStrings: true });
    server = spawn(process.execPath, ['app.js'], { cwd: AKAR, env, stdio: ['ignore', 'pipe', 'inherit'] });
    await new Promise((ok, gagal) => { server.stdout.once('data', ok); server.once('exit', () => gagal(new Error('server berhenti'))); });
    await setelahSiap();
  });
  after(async () => {
    server?.kill();
    if (db) { await db.query(`DROP DATABASE IF EXISTS ${DB}`); await db.end(); }
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  const q = (sql, p) => db.query(sql, p);
  return {
    AKAR, DB, URL_, env, koneksi, Klien, nik, q,
    satu: async (sql, p) => (await q(sql, p))[0][0],
    buatKK: async (n) => (await q('INSERT INTO kartu_keluarga SET ?', [{ no_kk: nik(n), kepala_keluarga: `Kepala ${n}`, alamat: 'Jl. Uji', rt: '001', rw: '002' }]))[0].insertId,
    buatWarga: async (kk_id, n, lain = {}) => (await q('INSERT INTO warga SET ?', [{ kk_id, nik: nik(n), nama: `Warga ${n}`, jenis_kelamin: 'L', ...lain }]))[0].insertId,
  };
};
