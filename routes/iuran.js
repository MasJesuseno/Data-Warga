const router = require('express').Router();
const db = require('../config/db');
const { wrap } = require('../middleware/auth');
const { today, BULAN, rupiah } = require('../config/helpers');
const { catat } = require('../config/log');
const { daftarKK, kkAktif, kkUntukIuran } = require('../config/kk');

// Rekap iuran per tahun: baris = KK, kolom = bulan
router.get('/', wrap(async (req, res) => {
  const tahun = Number(req.query.tahun) || new Date().getFullYear();
  const kkList = await kkUntukIuran(tahun);
  const [bayar] = await db.query('SELECT id, kk_id, bulan, jumlah, tanggal_bayar FROM iuran WHERE tahun = ?', [tahun]);
  const map = {};
  for (const b of bayar) (map[b.kk_id] ||= {})[b.bulan] = b;
  const total = bayar.reduce((s, b) => s + Number(b.jumlah), 0);
  res.render('iuran/index', { title: 'Iuran Warga', tahun, kkList, map, total });
}));

router.get('/bayar', wrap(async (req, res) => {
  const tahun = Number(req.query.tahun) || new Date().getFullYear();
  const kkList = await daftarKK();
  let sudah = [];
  if (req.query.kk_id) {
    [sudah] = await db.query('SELECT bulan FROM iuran WHERE kk_id = ? AND tahun = ?', [req.query.kk_id, tahun]);
    sudah = sudah.map((r) => r.bulan);
  }
  res.render('iuran/bayar', {
    title: 'Catat Pembayaran Iuran', kkList, sudah,
    f: { kk_id: req.query.kk_id || '', tahun, bulan: req.query.bulan ? [Number(req.query.bulan)] : [], jumlah: require('../config/pengaturan').semua().iuran_bulanan || 20000, tanggal_bayar: today() },
  });
}));

// Bisa membayar beberapa bulan sekaligus; tiap bulan otomatis masuk buku kas
router.post('/bayar', wrap(async (req, res) => {
  const { kk_id, tahun, jumlah, tanggal_bayar, keterangan } = req.body;
  const bulan = [].concat(req.body.bulan || []).map(Number).filter((b) => b >= 1 && b <= 12);
  if (!kk_id || !tahun || !(Number(jumlah) > 0) || !tanggal_bayar || bulan.length === 0) {
    req.flash('danger', 'Lengkapi KK, bulan, jumlah (lebih dari 0), dan tanggal bayar.');
    return res.redirect(`/iuran/bayar?kk_id=${kk_id || ''}&tahun=${tahun || ''}`);
  }
  const kk = await kkAktif(kk_id);
  if (!kk) { req.flash('danger', 'Kartu Keluarga tidak ditemukan atau sudah diarsipkan.'); return res.redirect(`/iuran?tahun=${Number(tahun) || ''}`); }
  const conn = await db.getConnection();
  let dicatat = 0;
  const bulanBaru = [];
  try {
    await conn.beginTransaction();
    for (const b of bulan) {
      const [r] = await conn.query(
        'INSERT IGNORE INTO iuran (kk_id, bulan, tahun, jumlah, tanggal_bayar, keterangan, dicatat_oleh) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [kk_id, b, tahun, jumlah, tanggal_bayar, keterangan || null, req.session.user.id]);
      if (!r.affectedRows) continue; // sudah dibayar sebelumnya
      dicatat++;
      bulanBaru.push(b);
      await conn.query(
        "INSERT INTO kas (tanggal, jenis, kategori, keterangan, jumlah, iuran_id, dicatat_oleh) VALUES (?, 'Masuk', 'Iuran Warga', ?, ?, ?, ?)",
        [tanggal_bayar, `Iuran ${BULAN[b]} ${tahun} - ${kk.kepala_keluarga}`, jumlah, r.insertId, req.session.user.id]);
    }
    if (dicatat) await catat(req, { aksi: 'Tambah', objek: 'Iuran', id: kk.id, ringkasan: `Iuran ${kk.kepala_keluarga} ${tahun}: ${bulanBaru.map((b) => BULAN[b]).join(', ')} @ ${rupiah(jumlah)}` }, conn);
    await conn.commit();
  } catch (e) { await conn.rollback(); throw e; } finally { conn.release(); }

  req.flash('success', `${dicatat} bulan iuran ${kk.kepala_keluarga} tercatat${dicatat < bulan.length ? ' (bulan yang sudah lunas dilewati)' : ''}.`);
  res.redirect(`/iuran?tahun=${tahun}`);
}));

router.post('/:id/hapus', wrap(async (req, res) => {
  const [[i]] = await db.query('SELECT i.*, k.kepala_keluarga FROM iuran i JOIN kartu_keluarga k ON k.id = i.kk_id WHERE i.id = ?', [req.params.id]);
  await db.query('DELETE FROM iuran WHERE id = ?', [req.params.id]); // baris kas terkait ikut terhapus (cascade)
  if (i) await catat(req, { aksi: 'Hapus', objek: 'Iuran', id: i.id, ringkasan: `Pembayaran ${i.kepala_keluarga} ${BULAN[i.bulan]} ${i.tahun} (${rupiah(i.jumlah)}) dibatalkan`, lama: i });
  req.flash('success', 'Pembayaran iuran dibatalkan.');
  res.redirect(`/iuran?tahun=${i ? i.tahun : ''}`);
}));

module.exports = router;
