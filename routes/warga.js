const router = require('express').Router();
const bcrypt = require('bcryptjs');
const db = require('../config/db');
const { wrap, requireAkses } = require('../middleware/auth');
const { boleh } = require('../config/peran');
const { MIN_PASSWORD, pickWarga, validNik, validEmail } = require('../config/helpers');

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

// Halaman edit: data warga + akun login portal keluarganya (akun hanya untuk Ketua / Admin)
async function tampilEdit(req, res, { w, kkId, error, isianAkun }) {
  let akun = [];
  if (boleh(req.session.user, 'sistem')) {
    [akun] = await db.query("SELECT id, username, nama, email, wajib_ganti_password FROM users WHERE kk_id = ? AND role = 'warga' ORDER BY id", [kkId]);
    if (isianAkun) akun = akun.map((a) => (a.id === isianAkun.id ? { ...a, ...isianAkun } : a));
  }
  res.render('warga/form', { title: 'Edit Data Warga', w, akun, akunKk: kkId, kkList: await daftarKK(kkId), action: `/warga/${w.id}/edit`, error });
}

router.get('/:id/edit', wrap(async (req, res) => {
  const [[w]] = await db.query('SELECT * FROM warga WHERE id = ?', [req.params.id]);
  if (!w) return res.redirect('/warga');
  await tampilEdit(req, res, { w, kkId: w.kk_id });
}));

router.post('/:id/edit', wrap(async (req, res) => {
  const data = { ...pickWarga(req.body), kk_id: req.body.kk_id || null };
  if (['Aktif', 'Pindah', 'Meninggal'].includes(req.body.status)) data.status = req.body.status;
  // Warga aktif tidak boleh berada di KK yang diarsipkan (datanya jadi tidak terlihat)
  const [[lama]] = await db.query('SELECT * FROM warga WHERE id = ?', [req.params.id]);
  if (!lama) return res.redirect('/warga');
  const akanAktif = (data.status || lama.status) === 'Aktif' || String(data.kk_id) !== String(lama.kk_id);
  const err = validasi(data) || (akanAktif && !(await kkAktif(data.kk_id)) && 'Kartu Keluarga ini sudah diarsipkan. Aktifkan dulu KK-nya, atau pilih KK lain.');
  if (err) return tampilEdit(req, res, { w: { ...data, id: lama.id }, kkId: lama.kk_id, error: err });
  await db.query('UPDATE warga SET ? WHERE id = ?', [data, req.params.id]);
  // Nama kepala keluarga di KK ikut berubah bila namanya diperbaiki di sini
  if (data.hubungan_keluarga === 'Kepala Keluarga' && data.nama !== lama.nama) {
    await db.query('UPDATE kartu_keluarga SET kepala_keluarga = ? WHERE id = ? AND kepala_keluarga = ?', [data.nama, data.kk_id, lama.nama]);
  }
  await catat(req, { aksi: 'Ubah', objek: 'Warga', id: lama.id, ringkasan: `${lama.nama} (NIK ${lama.nik})`, lama, baru: data });
  req.flash('success', 'Data warga diperbarui.');
  res.redirect(`/kk/${data.kk_id}`);
}));

// Ubah akun login portal milik keluarga warga ini. Password kosong = tidak diubah.
router.post('/:id/akun/:akunId', requireAkses('sistem'), wrap(async (req, res) => {
  const [[w]] = await db.query('SELECT * FROM warga WHERE id = ?', [req.params.id]);
  if (!w) return res.redirect('/warga');
  const [[lama]] = await db.query("SELECT id, username, nama, email FROM users WHERE id = ? AND kk_id = ? AND role = 'warga'", [req.params.akunId, w.kk_id]);
  if (!lama) { req.flash('danger', 'Akun portal tidak ditemukan pada keluarga ini.'); return res.redirect(`/warga/${w.id}/edit`); }

  const isi = (k) => String(req.body[k] || '').trim();
  const baru = { username: isi('username'), nama: isi('nama'), email: isi('email') || null };
  const password = String(req.body.password || '');
  const gagal = (error) => tampilEdit(req, res, { w, kkId: w.kk_id, error, isianAkun: { id: lama.id, ...baru } });
  if (!/^[a-zA-Z0-9_.]{3,50}$/.test(baru.username)) return gagal('Username 3-50 karakter (huruf, angka, titik, garis bawah).');
  if (!baru.nama) return gagal('Nama akun wajib diisi.');
  if (baru.email && !validEmail(baru.email)) return gagal('Alamat email akun tidak valid.');
  if (password && password.length < MIN_PASSWORD) return gagal(`Password baru minimal ${MIN_PASSWORD} karakter.`);

  const ubah = { ...baru };
  if (password) Object.assign(ubah, { password_hash: await bcrypt.hash(password, 10), wajib_ganti_password: 1 });
  try {
    // versi_sesi naik saat password diganti, sehingga semua perangkat keluar
    await db.query('UPDATE users SET ?, versi_sesi = versi_sesi + ? WHERE id = ?', [ubah, password ? 1 : 0, lama.id]);
  } catch (e) {
    if (e.code === 'ER_DUP_ENTRY') return gagal('Username sudah dipakai akun lain.');
    throw e;
  }
  await catat(req, { aksi: 'Ubah', objek: 'Akun', id: lama.id, ringkasan: `Akun portal ${lama.username}`, lama, baru });
  if (password) await catat(req, { aksi: 'Ubah', objek: 'Akun', id: lama.id, ringkasan: `Password akun ${baru.username} direset` });
  req.flash('success', password ? 'Akun portal diperbarui. Warga akan diminta mengganti password saat masuk.' : 'Akun portal diperbarui.');
  res.redirect(`/warga/${w.id}/edit`);
}));

router.post('/:id/hapus', wrap(async (req, res) => {
  const [[w]] = await db.query('SELECT * FROM warga WHERE id = ?', [req.params.id]);
  await db.query('DELETE FROM warga WHERE id = ?', [req.params.id]);
  if (w) await catat(req, { aksi: 'Hapus', objek: 'Warga', id: w.id, ringkasan: `${w.nama} (NIK ${w.nik})`, lama: w });
  req.flash('success', 'Data warga dihapus. (Untuk warga pindah/meninggal, sebaiknya gunakan menu Mutasi.)');
  res.redirect(w ? `/kk/${w.kk_id}` : '/warga');
}));

module.exports = router;
