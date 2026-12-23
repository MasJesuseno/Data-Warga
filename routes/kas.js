const router = require('express').Router();
const db = require('../config/db');
const { wrap } = require('../middleware/auth');
const { today, rupiah } = require('../config/helpers');
const { catat } = require('../config/log');

const ringkas = (k) => `${k.jenis} ${rupiah(k.jumlah)} - ${k.kategori}${k.keterangan ? `: ${k.keterangan}` : ''}`;

async function getKas(tahun, bulan) {
  const awal = bulan ? `${tahun}-${String(bulan).padStart(2, '0')}-01` : `${tahun}-01-01`;
  const [[{ saldo_awal }]] = await db.query(
    "SELECT COALESCE(SUM(CASE WHEN jenis='Masuk' THEN jumlah ELSE -jumlah END),0) AS saldo_awal FROM kas WHERE tanggal < ?", [awal]);
  const [rows] = await db.query(`
    SELECT k.*, u.nama AS petugas FROM kas k LEFT JOIN users u ON u.id = k.dicatat_oleh
    WHERE YEAR(k.tanggal) = ? AND (? = 0 OR MONTH(k.tanggal) = ?) ORDER BY k.tanggal, k.id`, [tahun, bulan, bulan]);
  let saldo = Number(saldo_awal);
  let masuk = 0, keluar = 0;
  for (const r of rows) {
    if (r.jenis === 'Masuk') { saldo += Number(r.jumlah); masuk += Number(r.jumlah); } else { saldo -= Number(r.jumlah); keluar += Number(r.jumlah); }
    r.saldo = saldo;
  }
  return { rows, saldo_awal: Number(saldo_awal), masuk, keluar, saldo_akhir: saldo };
}

router.get('/', wrap(async (req, res) => {
  const tahun = Number(req.query.tahun) || new Date().getFullYear();
  const bulan = Number(req.query.bulan) || 0;
  res.render('kas/index', { title: 'Buku Kas RT', tahun, bulan, ...(await getKas(tahun, bulan)) });
}));

router.get('/tambah', (req, res) => {
  res.render('kas/form', { title: 'Tambah Transaksi Kas', k: { tanggal: today(), jenis: req.query.jenis || 'Keluar' }, action: '/kas/tambah' });
});

const pick = (b) => ({ tanggal: b.tanggal, jenis: b.jenis, kategori: b.kategori, keterangan: b.keterangan || null, jumlah: b.jumlah });
const invalid = (k) => !k.tanggal || !['Masuk', 'Keluar'].includes(k.jenis) || !k.kategori || !(Number(k.jumlah) > 0);

router.post('/tambah', wrap(async (req, res) => {
  const k = pick(req.body);
  if (invalid(k)) return res.render('kas/form', { title: 'Tambah Transaksi Kas', k, action: '/kas/tambah', error: 'Lengkapi semua isian; jumlah harus lebih dari 0.' });
  const [r] = await db.query('INSERT INTO kas SET ?', [{ ...k, dicatat_oleh: req.session.user.id }]);
  await catat(req, { aksi: 'Tambah', objek: 'Kas', id: r.insertId, ringkasan: ringkas(k), baru: k });
  req.flash('success', 'Transaksi kas dicatat.');
  res.redirect('/kas?tahun=' + k.tanggal.slice(0, 4));
}));

router.get('/:id/edit', wrap(async (req, res) => {
  const [[k]] = await db.query('SELECT * FROM kas WHERE id = ?', [req.params.id]);
  if (!k || k.iuran_id) { req.flash('warning', 'Transaksi iuran diubah lewat menu Iuran.'); return res.redirect('/kas'); }
  res.render('kas/form', { title: 'Edit Transaksi Kas', k, action: `/kas/${k.id}/edit` });
}));

router.post('/:id/edit', wrap(async (req, res) => {
  const k = pick(req.body);
  if (invalid(k)) return res.render('kas/form', { title: 'Edit Transaksi Kas', k: { ...k, id: req.params.id }, action: `/kas/${req.params.id}/edit`, error: 'Lengkapi semua isian.' });
  const [[lama]] = await db.query('SELECT * FROM kas WHERE id = ? AND iuran_id IS NULL', [req.params.id]);
  if (!lama) { req.flash('warning', 'Transaksi tidak ditemukan atau dikelola lewat menu Iuran.'); return res.redirect('/kas'); }
  await db.query('UPDATE kas SET ? WHERE id = ? AND iuran_id IS NULL', [k, req.params.id]);
  await catat(req, { aksi: 'Ubah', objek: 'Kas', id: lama.id, ringkasan: ringkas(lama), lama, baru: k });
  req.flash('success', 'Transaksi kas diperbarui.');
  res.redirect('/kas?tahun=' + k.tanggal.slice(0, 4));
}));

router.post('/:id/hapus', wrap(async (req, res) => {
  const [[lama]] = await db.query('SELECT * FROM kas WHERE id = ?', [req.params.id]);
  const [r] = await db.query('DELETE FROM kas WHERE id = ? AND iuran_id IS NULL', [req.params.id]);
  if (r.affectedRows) await catat(req, { aksi: 'Hapus', objek: 'Kas', id: lama.id, ringkasan: ringkas(lama), lama });
  req.flash(r.affectedRows ? 'success' : 'warning', r.affectedRows ? 'Transaksi kas dihapus.' : 'Transaksi iuran dibatalkan lewat menu Iuran.');
  res.redirect('/kas');
}));

module.exports = router;
module.exports.getKas = getKas;
