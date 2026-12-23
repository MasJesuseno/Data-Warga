const router = require('express').Router();
const db = require('../config/db');
const { wrap } = require('../middleware/auth');
const { pickWarga, validNik, today, validEmail } = require('../config/helpers');

router.get('/', wrap(async (req, res) => {
  const jenis = req.query.jenis || '';
  const tahun = req.query.tahun || '';
  const [rows] = await db.query(`
    SELECT m.*, u.nama AS petugas FROM mutasi m LEFT JOIN users u ON u.id = m.dicatat_oleh
    WHERE (? = '' OR m.jenis = ?) AND (? = '' OR YEAR(m.tanggal) = ?)
    ORDER BY m.tanggal DESC, m.id DESC`, [jenis, jenis, tahun, tahun]);
  res.render('mutasi/index', { title: 'Mutasi Warga', rows, jenis, tahun });
}));

// ---- Warga masuk: Lahir / Pindah Masuk (menambah warga baru) ----
router.get('/masuk', wrap(async (req, res) => {
  const [kkList] = await db.query('SELECT id, no_kk, kepala_keluarga, alamat, no_rumah FROM kartu_keluarga ORDER BY kepala_keluarga');
  res.render('mutasi/masuk', { title: 'Mutasi Masuk (Lahir / Pindah Masuk)', kkList, w: { jenis: req.query.jenis || 'Lahir', tanggal: today(), agama: 'Islam', kewarganegaraan: 'WNI' } });
}));

router.post('/masuk', wrap(async (req, res) => {
  const { jenis, tanggal, asal_tujuan, keterangan, kk_id } = req.body;
  const data = { ...pickWarga(req.body), kk_id };
  if (jenis === 'Lahir') { data.tanggal_lahir = data.tanggal_lahir || tanggal; data.hubungan_keluarga = data.hubungan_keluarga || 'Anak'; }

  let error = null;
  if (!['Lahir', 'Pindah Masuk'].includes(jenis)) error = 'Jenis mutasi tidak valid.';
  else if (!kk_id) error = 'Pilih Kartu Keluarga tujuan.';
  else if (!validNik(data.nik)) error = 'NIK harus 16 digit angka.';
  else if (!data.nama || !data.jenis_kelamin || !tanggal) error = 'Nama, jenis kelamin, dan tanggal wajib diisi.';
  else if (data.email && !validEmail(data.email)) error = 'Alamat email tidak valid.';
  if (error) {
    const [kkList] = await db.query('SELECT id, no_kk, kepala_keluarga, alamat, no_rumah FROM kartu_keluarga ORDER BY kepala_keluarga');
    return res.render('mutasi/masuk', { title: 'Mutasi Masuk (Lahir / Pindah Masuk)', kkList, w: { ...req.body, ...data }, error });
  }

  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const [r] = await conn.query('INSERT INTO warga SET ?', [data]);
    await conn.query('INSERT INTO mutasi SET ?', [{
      warga_id: r.insertId, nik: data.nik, nama: data.nama, jenis, tanggal,
      asal_tujuan: asal_tujuan || null, keterangan: keterangan || null, dicatat_oleh: req.session.user.id,
    }]);
    await conn.commit();
  } catch (e) { await conn.rollback(); throw e; } finally { conn.release(); }

  req.flash('success', `Mutasi ${jenis}: ${data.nama} berhasil dicatat.`);
  res.redirect('/mutasi');
}));

// ---- Warga keluar: Meninggal / Pindah Keluar (mengubah status warga) ----
router.get('/keluar', wrap(async (req, res) => {
  const [wargaList] = await db.query(`SELECT w.id, w.nik, w.nama, k.no_kk FROM warga w JOIN kartu_keluarga k ON k.id = w.kk_id
    WHERE w.status = 'Aktif' ORDER BY w.nama`);
  res.render('mutasi/keluar', { title: 'Mutasi Keluar (Meninggal / Pindah Keluar)', wargaList, m: { jenis: req.query.jenis || 'Pindah Keluar', tanggal: today(), warga_id: req.query.warga_id } });
}));

router.post('/keluar', wrap(async (req, res) => {
  const { jenis, tanggal, asal_tujuan, keterangan, warga_id } = req.body;
  const [[w]] = await db.query("SELECT * FROM warga WHERE id = ? AND status = 'Aktif'", [warga_id]);
  if (!w || !['Meninggal', 'Pindah Keluar'].includes(jenis) || !tanggal) {
    req.flash('danger', 'Data tidak lengkap atau warga tidak ditemukan.');
    return res.redirect('/mutasi/keluar');
  }
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    await conn.query('UPDATE warga SET status = ? WHERE id = ?', [jenis === 'Meninggal' ? 'Meninggal' : 'Pindah', w.id]);
    await conn.query('INSERT INTO mutasi SET ?', [{
      warga_id: w.id, nik: w.nik, nama: w.nama, jenis, tanggal,
      asal_tujuan: asal_tujuan || null, keterangan: keterangan || null, dicatat_oleh: req.session.user.id,
    }]);
    await conn.commit();
  } catch (e) { await conn.rollback(); throw e; } finally { conn.release(); }

  req.flash('success', `Mutasi ${jenis}: ${w.nama} berhasil dicatat.`);
  res.redirect('/mutasi');
}));

// Hapus catatan mutasi (status warga tidak dikembalikan otomatis)
router.post('/:id/hapus', wrap(async (req, res) => {
  await db.query('DELETE FROM mutasi WHERE id = ?', [req.params.id]);
  req.flash('success', 'Catatan mutasi dihapus. Status warga tidak berubah — ubah manual di data warga bila perlu.');
  res.redirect('/mutasi');
}));

module.exports = router;
