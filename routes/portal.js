// Portal untuk warga: melihat & memperbarui data keluarganya sendiri
const router = require('express').Router();
const db = require('../config/db');
const { wrap } = require('../middleware/auth');
const { catat } = require('../config/log');
const { boleh } = require('../config/peran');
const { daftarKK } = require('../config/kk');

// Kolom yang boleh diubah sendiri oleh warga. Data kependudukan inti (NIK, nama, tgl lahir) hanya diubah pengurus.
const BOLEH_UBAH = ['no_hp', 'email', 'pekerjaan', 'pendidikan', 'status_perkawinan'];

// Isi halaman utama portal satu keluarga
async function dataKeluarga(kkId, tahunDiminta) {
  const tahun = Number(tahunDiminta) || new Date().getFullYear();
  const [[kk]] = await db.query('SELECT * FROM kartu_keluarga WHERE id = ?', [kkId]);
  const [anggota] = await db.query(`SELECT * FROM warga WHERE kk_id = ? AND status = 'Aktif'
    ORDER BY FIELD(hubungan_keluarga,'Kepala Keluarga','Suami','Istri','Anak','Menantu','Cucu','Orang Tua','Mertua','Famili Lain','Lainnya'), tanggal_lahir`, [kkId]);
  const [iuran] = await db.query('SELECT bulan, jumlah, tanggal_bayar FROM iuran WHERE kk_id = ? AND tahun = ?', [kkId, tahun]);
  const [[kas]] = await db.query("SELECT COALESCE(SUM(CASE WHEN jenis='Masuk' THEN jumlah ELSE -jumlah END),0) AS saldo FROM kas");
  return { kk, anggota, lunas: Object.fromEntries(iuran.map((i) => [i.bulan, i])), tahun, saldo: kas.saldo };
}

// Pengurus kependudukan: pratinjau portal sebuah keluarga (hanya lihat). Halaman portal lainnya khusus warga.
router.get('/', wrap(async (req, res, next) => {
  if (!boleh(req.session.user, 'kependudukan')) return next();
  const kkList = await daftarKK();
  const dipilih = kkList.find((k) => String(k.id) === String(req.query.kk_id));
  res.render('portal/pratinjau', { title: 'Portal Warga', kkList, pratinjau: true, ...(dipilih ? await dataKeluarga(dipilih.id, req.query.tahun) : { kk: null }) });
}));

router.use((req, res, next) => {
  if (req.session.user.role !== 'warga') return res.redirect('/dashboard');
  if (!req.session.user.kk_id) return res.render('error', { title: 'Belum terhubung', message: 'Akun Anda belum terhubung ke Kartu Keluarga. Hubungi pengurus RT.' });
  next();
});

router.get('/', wrap(async (req, res) => {
  res.render('portal/index', { title: 'Data Keluarga Saya', ...(await dataKeluarga(req.session.user.kk_id, req.query.tahun)) });
}));

router.get('/anggota/:id/edit', wrap(async (req, res) => {
  const [[w]] = await db.query('SELECT * FROM warga WHERE id = ? AND kk_id = ?', [req.params.id, req.session.user.kk_id]);
  if (!w) return res.redirect('/portal');
  res.render('portal/edit', { title: 'Perbarui Data', w });
}));

router.post('/anggota/:id/edit', wrap(async (req, res) => {
  const data = Object.fromEntries(BOLEH_UBAH.map((f) => [f, (req.body[f] || '').trim() || null]));
  if (data.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email)) { req.flash('danger', 'Alamat email tidak valid.'); return res.redirect(`/portal/anggota/${req.params.id}/edit`); }
  const [[lama]] = await db.query('SELECT * FROM warga WHERE id = ? AND kk_id = ?', [req.params.id, req.session.user.kk_id]);
  const [r] = await db.query('UPDATE warga SET ? WHERE id = ? AND kk_id = ?', [data, req.params.id, req.session.user.kk_id]);
  if (lama) await catat(req, { aksi: 'Ubah', objek: 'Warga', id: lama.id, ringkasan: `Data ${lama.nama} diperbarui oleh warga`, lama, baru: data });
  req.flash(r.affectedRows ? 'success' : 'danger', r.affectedRows ? 'Data berhasil diperbarui.' : 'Data tidak ditemukan.');
  res.redirect('/portal');
}));

// Foto KK milik keluarga sendiri (hanya lihat)
router.get('/foto-kk', wrap(async (req, res) => {
  const [[kk]] = await db.query('SELECT foto_kk FROM kartu_keluarga WHERE id = ?', [req.session.user.kk_id]);
  require('../config/fotoKK').kirim(res, kk && kk.foto_kk, req.query.unduh === '1');
}));

// ---------- Surat domisili & pengantar (warga) ----------
const js = require('../config/jenisSurat');
const anggotaSurat = async (kkId) => (await db.query("SELECT id, nik, nama, email, status FROM warga WHERE kk_id = ? AND status IN ('Aktif', 'Meninggal') ORDER BY nama", [kkId]))[0];
const surat = require('../config/surat');
const notif = require('../config/notifikasi');

router.get('/surat', wrap(async (req, res) => {
  const [rows] = await db.query('SELECT * FROM surat_domisili WHERE kk_id = ? ORDER BY created_at DESC', [req.session.user.kk_id]);
  res.render('portal/surat', { title: 'Surat Saya', rows });
}));

router.get('/surat/ajukan', wrap(async (req, res) => {
  const anggota = await anggotaSurat(req.session.user.kk_id);
  const [[u]] = await db.query('SELECT email FROM users WHERE id = ?', [req.session.user.id]);
  res.render('portal/surat-ajukan', { title: 'Ajukan Surat', anggota, s: { email_notifikasi: u ? u.email : '' } });
}));

router.post('/surat/ajukan', wrap(async (req, res) => {
  // kk_id dicek agar warga hanya bisa mengajukan untuk anggota keluarganya sendiri
  const hasil = await surat.simpanPengajuan(req.body, req.session.user.id, req.session.user.kk_id);
  if (hasil.error) {
    const anggota = await anggotaSurat(req.session.user.kk_id);
    return res.render('portal/surat-ajukan', { title: 'Ajukan Surat', anggota, s: req.body, error: hasil.error });
  }
  // Simpan email ke akun warga agar terisi otomatis di pengajuan berikutnya
  if (req.body.email_notifikasi) {
    const e = req.body.email_notifikasi.trim();
    await db.query('UPDATE users SET email = ? WHERE id = ?', [e, req.session.user.id]);
    await db.query("UPDATE warga SET email = ? WHERE id = ? AND kk_id = ? AND (email IS NULL OR email = '')", [e, req.body.warga_id, req.session.user.kk_id]);
  }
  await catat(req, { aksi: 'Tambah', objek: 'Surat', id: hasil.id, ringkasan: `Mengajukan ${js.labelSurat(req.body)}` });
  notif.latar(notif.suratDiajukan, hasil.id); // email ke pengurus (di latar belakang)
  const [[sb]] = await db.query('SELECT email_notifikasi FROM surat_domisili WHERE id = ?', [hasil.id]);
  const emailKabar = sb && sb.email_notifikasi;
  req.flash('success', 'Pengajuan terkirim. Pengurus RT akan memeriksa dan Anda bisa mengunduh surat setelah disetujui'
    + (emailKabar ? ` — kabar persetujuan juga akan dikirim ke ${emailKabar}.` : '.'));
  res.redirect('/portal/surat');
}));

// Membatalkan pengajuan yang belum diproses
router.post('/surat/:id/batal', wrap(async (req, res) => {
  const [r] = await db.query("DELETE FROM surat_domisili WHERE id = ? AND kk_id = ? AND status = 'Diajukan'", [req.params.id, req.session.user.kk_id]);
  if (r.affectedRows) await catat(req, { aksi: 'Hapus', objek: 'Surat', id: req.params.id, ringkasan: 'Warga membatalkan pengajuan surat' });
  req.flash('success', 'Pengajuan dibatalkan.');
  res.redirect('/portal/surat');
}));

router.get('/surat/:id/pdf', wrap(async (req, res) => {
  const [[s]] = await db.query("SELECT * FROM surat_domisili WHERE id = ? AND kk_id = ? AND status = 'Disetujui'", [req.params.id, req.session.user.kk_id]);
  if (!s) return res.status(404).render('error', { title: 'Tidak tersedia', message: 'Surat belum disetujui atau tidak ditemukan.' });
  surat.kirimPdf(res, s);
}));

module.exports = router;
