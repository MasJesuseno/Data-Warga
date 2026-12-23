const router = require('express').Router();
const db = require('../config/db');
const { wrap } = require('../middleware/auth');
const foto = require('../config/fotoKK');

const KK_FIELDS = ['no_kk', 'kepala_keluarga', 'alamat', 'no_rumah', 'rt', 'rw', 'kelurahan', 'kecamatan', 'kota', 'kode_pos', 'status_rumah'];
const pickKK = (b) => Object.fromEntries(KK_FIELDS.map((f) => [f, b[f] === '' || b[f] === undefined ? null : String(b[f]).trim()]));

function validasi(data) {
  if (!/^\d{16}$/.test(data.no_kk || '')) return 'No. KK harus 16 digit angka.';
  if (!data.kepala_keluarga || !data.alamat || !data.rt || !data.rw) return 'Kepala keluarga, alamat, RT, dan RW wajib diisi.';
  return null;
}

// Daftar KK + pencarian
router.get('/', wrap(async (req, res) => {
  const q = (req.query.q || '').trim();
  const arsip = req.query.status === 'arsip';
  const like = `%${q}%`;
  const [rows] = await db.query(`
    SELECT k.*, (SELECT COUNT(*) FROM warga w WHERE w.kk_id = k.id AND w.status = 'Aktif') AS jumlah_anggota
    FROM kartu_keluarga k
    WHERE k.status = ? AND (? = '' OR k.no_kk LIKE ? OR k.kepala_keluarga LIKE ? OR k.alamat LIKE ?)
    ORDER BY k.alamat, k.no_rumah + 0, k.no_rumah`, [arsip ? 'Arsip' : 'Aktif', q, like, like, like]);
  res.render('kk/index', { title: arsip ? 'Arsip Kartu Keluarga' : 'Kartu Keluarga', rows, q, arsip });
}));

router.get('/tambah', (req, res) => {
  // Isian awal wilayah diambil dari menu Pengaturan
  const P = res.locals.P;
  res.render('kk/form', {
    title: 'Tambah Kartu Keluarga', action: '/kk/tambah',
    kk: { rt: P.rt, rw: P.rw, kelurahan: P.desa, kecamatan: P.kecamatan, kota: P.kabupaten_kota, kode_pos: P.kode_pos, status_rumah: 'Milik Sendiri' },
  });
});

router.post('/tambah', foto.terimaFoto, wrap(async (req, res) => {
  const data = pickKK(req.body);
  const err = validasi(data) || req.uploadError;
  if (err) return res.render('kk/form', { title: 'Tambah Kartu Keluarga', kk: data, action: '/kk/tambah', error: err + (req.uploadError ? '' : (req.file ? ' (Pilih ulang file foto KK.)' : '')) });
  const [r] = await db.query('INSERT INTO kartu_keluarga SET ?', [data]);
  if (req.file) await gantiFoto(r.insertId, req.file);
  req.flash('success', 'Kartu Keluarga ditambahkan. Silakan tambahkan anggota keluarga.');
  res.redirect(`/kk/${r.insertId}`);
}));

// Simpan file baru, catat di DB, lalu hapus file lama (jika ada)
async function gantiFoto(kkId, file) {
  const [[lama]] = await db.query('SELECT foto_kk FROM kartu_keluarga WHERE id = ?', [kkId]);
  const nama = foto.simpan(file);
  try {
    await db.query('UPDATE kartu_keluarga SET foto_kk = ?, foto_kk_diunggah = NOW() WHERE id = ?', [nama, kkId]);
  } catch (e) { foto.hapus(nama); throw e; }
  if (lama && lama.foto_kk) foto.hapus(lama.foto_kk);
}

// Detail KK: anggota, akun warga, riwayat iuran
router.get('/:id', wrap(async (req, res) => {
  const [[kk]] = await db.query('SELECT * FROM kartu_keluarga WHERE id = ?', [req.params.id]);
  if (!kk) return res.status(404).render('error', { title: 'Tidak ditemukan', message: 'KK tidak ditemukan.' });
  const [anggota] = await db.query(`SELECT * FROM warga WHERE kk_id = ?
    ORDER BY status = 'Aktif' DESC,
      FIELD(hubungan_keluarga,'Kepala Keluarga','Suami','Istri','Anak','Menantu','Cucu','Orang Tua','Mertua','Famili Lain','Lainnya'),
      tanggal_lahir`, [kk.id]);
  const [akun] = await db.query("SELECT id, username, nama FROM users WHERE kk_id = ? AND role = 'warga'", [kk.id]);
  const [iuran] = await db.query('SELECT * FROM iuran WHERE kk_id = ? ORDER BY tahun DESC, bulan DESC LIMIT 12', [kk.id]);
  res.render('kk/detail', { title: `KK ${kk.no_kk}`, kk, anggota, akun, iuran, bolehHapus: !(await adaRiwayat(kk.id)) });
}));

router.get('/:id/edit', wrap(async (req, res) => {
  const [[kk]] = await db.query('SELECT * FROM kartu_keluarga WHERE id = ?', [req.params.id]);
  if (!kk) return res.redirect('/kk');
  res.render('kk/form', { title: 'Edit Kartu Keluarga', kk, action: `/kk/${kk.id}/edit` });
}));

router.post('/:id/edit', foto.terimaFoto, wrap(async (req, res) => {
  const data = pickKK(req.body);
  const err = validasi(data) || req.uploadError;
  if (err) {
    const [[lama]] = await db.query('SELECT foto_kk, foto_kk_diunggah FROM kartu_keluarga WHERE id = ?', [req.params.id]);
    return res.render('kk/form', { title: 'Edit Kartu Keluarga', kk: { ...lama, ...data, id: req.params.id }, action: `/kk/${req.params.id}/edit`, error: err });
  }
  await db.query('UPDATE kartu_keluarga SET ? WHERE id = ?', [data, req.params.id]);
  if (req.file) await gantiFoto(req.params.id, req.file);
  req.flash('success', 'Data KK diperbarui.');
  res.redirect(`/kk/${req.params.id}`);
}));

// ---------- Foto / scan Kartu Keluarga ----------
router.get('/:id/foto', wrap(async (req, res) => {
  const [[kk]] = await db.query('SELECT foto_kk FROM kartu_keluarga WHERE id = ?', [req.params.id]);
  foto.kirim(res, kk && kk.foto_kk, req.query.unduh === '1');
}));

router.post('/:id/foto', foto.terimaFoto, wrap(async (req, res) => {
  if (req.uploadError || !req.file) {
    req.flash('danger', req.uploadError || 'Pilih file foto KK terlebih dahulu.');
  } else {
    await gantiFoto(req.params.id, req.file);
    req.flash('success', 'Foto Kartu Keluarga berhasil diunggah.');
  }
  res.redirect(`/kk/${req.params.id}`);
}));

router.post('/:id/foto/hapus', wrap(async (req, res) => {
  const [[kk]] = await db.query('SELECT foto_kk FROM kartu_keluarga WHERE id = ?', [req.params.id]);
  await db.query('UPDATE kartu_keluarga SET foto_kk = NULL, foto_kk_diunggah = NULL WHERE id = ?', [req.params.id]);
  if (kk) foto.hapus(kk.foto_kk);
  req.flash('success', 'Foto Kartu Keluarga dihapus.');
  res.redirect(`/kk/${req.params.id}`);
}));

// KK yang sudah punya anggota, iuran, atau surat tidak boleh dihapus karena riwayat & saldo kas ikut hilang
async function adaRiwayat(id) {
  const [[r]] = await db.query(`SELECT EXISTS(SELECT 1 FROM warga WHERE kk_id = ?) OR EXISTS(SELECT 1 FROM iuran WHERE kk_id = ?)
    OR EXISTS(SELECT 1 FROM surat_domisili WHERE kk_id = ?) AS ada`, [id, id, id]);
  return !!r.ada;
}

router.post('/:id/arsip', wrap(async (req, res) => {
  const [[{ n }]] = await db.query("SELECT COUNT(*) n FROM warga WHERE kk_id = ? AND status = 'Aktif'", [req.params.id]);
  if (n) {
    req.flash('danger', `Masih ada ${n} anggota aktif. Catat dulu kepindahannya lewat Mutasi (atau pindahkan ke KK lain), baru KK bisa diarsipkan.`);
    return res.redirect(`/kk/${req.params.id}`);
  }
  await db.query("UPDATE kartu_keluarga SET status = 'Arsip', diarsipkan_pada = NOW() WHERE id = ?", [req.params.id]);
  req.flash('success', 'Kartu Keluarga diarsipkan. Riwayat iuran dan kas tetap tersimpan.');
  res.redirect(`/kk/${req.params.id}`);
}));

router.post('/:id/pulihkan', wrap(async (req, res) => {
  await db.query("UPDATE kartu_keluarga SET status = 'Aktif', diarsipkan_pada = NULL WHERE id = ?", [req.params.id]);
  req.flash('success', 'Kartu Keluarga diaktifkan kembali.');
  res.redirect(`/kk/${req.params.id}`);
}));

// Hapus permanen hanya untuk KK kosong (mis. salah input)
router.post('/:id/hapus', wrap(async (req, res) => {
  if (await adaRiwayat(req.params.id)) {
    req.flash('danger', 'KK ini sudah punya anggota, iuran, atau surat sehingga tidak bisa dihapus. Gunakan Arsipkan.');
    return res.redirect(`/kk/${req.params.id}`);
  }
  const [[kk]] = await db.query('SELECT foto_kk FROM kartu_keluarga WHERE id = ?', [req.params.id]);
  await db.query('DELETE FROM kartu_keluarga WHERE id = ?', [req.params.id]);
  if (kk) foto.hapus(kk.foto_kk);
  req.flash('success', 'Kartu Keluarga dihapus.');
  res.redirect('/kk');
}));

module.exports = router;
