const router = require('express').Router();
const db = require('../config/db');
const { wrap } = require('../middleware/auth');
const { pickWarga, validNik, validEmail } = require('../config/helpers');

const { catat } = require('../config/log');
const { daftarKK, kkAktif } = require('../config/kk');

function validasi(d) {
  if (!validNik(d.nik)) return 'NIK harus 16 digit angka.';
  if (!d.nama || !d.jenis_kelamin) return 'Nama dan jenis kelamin wajib diisi.';
  if (!d.kk_id) return 'Pilih Kartu Keluarga.';
  if (d.email && !validEmail(d.email)) return 'Alamat email tidak valid.';
  return null;
}

// Daftar warga dengan filter
router.get('/', wrap(async (req, res) => {
  const f = { q: (req.query.q || '').trim(), jk: req.query.jk || '', status: req.query.status ?? 'Aktif' };
  const where = ['1=1'];
  const params = [];
  if (f.q) { where.push('(w.nama LIKE ? OR w.nik LIKE ? OR k.no_kk LIKE ? OR w.email LIKE ?)'); params.push(`%${f.q}%`, `%${f.q}%`, `%${f.q}%`, `%${f.q}%`); }
  if (f.jk) { where.push('w.jenis_kelamin = ?'); params.push(f.jk); }
  if (f.status) { where.push('w.status = ?'); params.push(f.status); }
  const [rows] = await db.query(`
    SELECT w.*, k.no_kk, k.alamat, k.no_rumah FROM warga w JOIN kartu_keluarga k ON k.id = w.kk_id
    WHERE ${where.join(' AND ')} ORDER BY w.nama`, params);
  res.render('warga/index', { title: 'Data Warga', rows, f });
}));

router.get('/tambah', wrap(async (req, res) => {
  res.render('warga/form', {
    title: 'Tambah Anggota Keluarga', w: { kk_id: req.query.kk_id, agama: 'Islam', kewarganegaraan: 'WNI' },
    kkList: await daftarKK(), action: '/warga/tambah',
  });
}));

router.post('/tambah', wrap(async (req, res) => {
  const data = { ...pickWarga(req.body), kk_id: req.body.kk_id || null };
  const err = validasi(data) || (!(await kkAktif(data.kk_id)) && 'Kartu Keluarga tidak ditemukan atau sudah diarsipkan.');
  if (err) return res.render('warga/form', { title: 'Tambah Anggota Keluarga', w: data, kkList: await daftarKK(), action: '/warga/tambah', error: err });
  const [r] = await db.query('INSERT INTO warga SET ?', [data]);
  await catat(req, { aksi: 'Tambah', objek: 'Warga', id: r.insertId, ringkasan: `${data.nama} (NIK ${data.nik})`, baru: data });
  req.flash('success', `${data.nama} ditambahkan.`);
  res.redirect(`/kk/${data.kk_id}`);
}));

router.get('/:id/edit', wrap(async (req, res) => {
  const [[w]] = await db.query('SELECT * FROM warga WHERE id = ?', [req.params.id]);
  if (!w) return res.redirect('/warga');
  res.render('warga/form', { title: 'Edit Data Warga', w, kkList: await daftarKK(w.kk_id), action: `/warga/${w.id}/edit` });
}));

router.post('/:id/edit', wrap(async (req, res) => {
  const data = { ...pickWarga(req.body), kk_id: req.body.kk_id || null };
  if (['Aktif', 'Pindah', 'Meninggal'].includes(req.body.status)) data.status = req.body.status;
  // Warga aktif tidak boleh berada di KK yang diarsipkan (datanya jadi tidak terlihat)
  const [[lama]] = await db.query('SELECT * FROM warga WHERE id = ?', [req.params.id]);
  if (!lama) return res.redirect('/warga');
  const akanAktif = (data.status || lama.status) === 'Aktif' || String(data.kk_id) !== String(lama.kk_id);
  const err = validasi(data) || (akanAktif && !(await kkAktif(data.kk_id)) && 'Kartu Keluarga ini sudah diarsipkan. Aktifkan dulu KK-nya, atau pilih KK lain.');
  if (err) return res.render('warga/form', { title: 'Edit Data Warga', w: { ...data, id: req.params.id }, kkList: await daftarKK(lama.kk_id), action: `/warga/${req.params.id}/edit`, error: err });
  await db.query('UPDATE warga SET ? WHERE id = ?', [data, req.params.id]);
  // Nama kepala keluarga di KK ikut berubah bila namanya diperbaiki di sini
  if (data.hubungan_keluarga === 'Kepala Keluarga' && data.nama !== lama.nama) {
    await db.query('UPDATE kartu_keluarga SET kepala_keluarga = ? WHERE id = ? AND kepala_keluarga = ?', [data.nama, data.kk_id, lama.nama]);
  }
  await catat(req, { aksi: 'Ubah', objek: 'Warga', id: lama.id, ringkasan: `${lama.nama} (NIK ${lama.nik})`, lama, baru: data });
  req.flash('success', 'Data warga diperbarui.');
  res.redirect(`/kk/${data.kk_id}`);
}));

router.post('/:id/hapus', wrap(async (req, res) => {
  const [[w]] = await db.query('SELECT * FROM warga WHERE id = ?', [req.params.id]);
  await db.query('DELETE FROM warga WHERE id = ?', [req.params.id]);
  if (w) await catat(req, { aksi: 'Hapus', objek: 'Warga', id: w.id, ringkasan: `${w.nama} (NIK ${w.nik})`, lama: w });
  req.flash('success', 'Data warga dihapus. (Untuk warga pindah/meninggal, sebaiknya gunakan menu Mutasi.)');
  res.redirect(w ? `/kk/${w.kk_id}` : '/warga');
}));

module.exports = router;
