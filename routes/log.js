// Log aktivitas (khusus Ketua / Admin, hanya baca)
const router = require('express').Router();
const db = require('../config/db');
const { wrap } = require('../middleware/auth');

const PER_HALAMAN = 50;
const OBJEK = ['KK', 'Warga', 'Mutasi', 'Iuran', 'Kas', 'Surat', 'Akun', 'Pengaturan', 'Laporan'];
const tgl = (s) => (/^\d{4}-\d{2}-\d{2}$/.test(s || '') ? s : '');

router.get('/', wrap(async (req, res) => {
  const f = { q: String(req.query.q || '').trim(), objek: OBJEK.includes(req.query.objek) ? req.query.objek : '', dari: tgl(req.query.dari), sampai: tgl(req.query.sampai) };
  const where = ['1=1'];
  const p = [];
  if (f.q) { where.push('(pelaku LIKE ? OR ringkasan LIKE ?)'); p.push(`%${f.q}%`, `%${f.q}%`); }
  if (f.objek) { where.push('objek = ?'); p.push(f.objek); }
  if (f.dari) { where.push('waktu >= ?'); p.push(f.dari); }
  if (f.sampai) { where.push('waktu < DATE_ADD(?, INTERVAL 1 DAY)'); p.push(f.sampai); }
  const [[{ n }]] = await db.query(`SELECT COUNT(*) n FROM log_aktivitas WHERE ${where.join(' AND ')}`, p);
  const jmlHalaman = Math.max(1, Math.ceil(n / PER_HALAMAN));
  const halaman = Math.min(jmlHalaman, Math.max(1, Math.trunc(Number(req.query.halaman)) || 1));
  const [rows] = await db.query(`SELECT * FROM log_aktivitas WHERE ${where.join(' AND ')} ORDER BY id DESC LIMIT ? OFFSET ?`,
    [...p, PER_HALAMAN, (halaman - 1) * PER_HALAMAN]);
  for (const r of rows) r.rincian = r.rincian ? JSON.parse(r.rincian) : [];
  res.render('log/index', { title: 'Log Aktivitas', rows, f, OBJEK, halaman, jmlHalaman, n });
}));

module.exports = router;
