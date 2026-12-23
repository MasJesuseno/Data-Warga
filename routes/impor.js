// Impor data warga dari Excel: unggah → pratinjau → simpan
const router = require('express').Router();
const crypto = require('crypto');
const multer = require('multer');
const db = require('../config/db');
const { wrap } = require('../middleware/auth');
const { catat } = require('../config/log');
const impor = require('../config/imporWarga');

const MAX_MB = 3;
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_MB * 1024 * 1024, files: 1 } }).single('berkas');

// Hasil pratinjau menunggu persetujuan, satu per pengguna, berlaku 30 menit
const UMUR = 30 * 60 * 1000;
const tunggu = new Map();
setInterval(() => { for (const [k, t] of tunggu) if (t.sampai < Date.now()) tunggu.delete(k); }, 60 * 1000).unref();

const halaman = (res, isi = {}) => res.render('impor/index', { title: 'Impor Warga dari Excel', MAX_MB, MAKS_BARIS: impor.MAKS_BARIS, p: null, ...isi });

router.get('/', (req, res) => halaman(res));

router.get('/template.xlsx', wrap(async (req, res) => {
  res.set({ 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': 'attachment; filename="template-warga.xlsx"' });
  await impor.template().xlsx.write(res);
  res.end();
}));

router.post('/', (req, res, next) => upload(req, res, (err) => {
  if (err) return halaman(res, { error: err.code === 'LIMIT_FILE_SIZE' ? `Ukuran file maksimal ${MAX_MB} MB.` : 'Gagal mengunggah file. Coba lagi.' });
  next();
}), wrap(async (req, res) => {
  if (!req.file) return halaman(res, { error: 'Pilih file Excel terlebih dahulu.' });
  const { error, baris } = await impor.baca(req.file.buffer);
  if (error) return halaman(res, { error });
  const p = await impor.periksa(baris);
  let kode = null;
  if (!p.jumlah.salah && p.jumlah.baru) {
    kode = crypto.randomBytes(16).toString('hex');
    tunggu.set(req.session.user.id, { kode, baris, sampai: Date.now() + UMUR });
  } else tunggu.delete(req.session.user.id);
  halaman(res, { p, kode });
}));

router.post('/simpan', wrap(async (req, res) => {
  const t = tunggu.get(req.session.user.id);
  tunggu.delete(req.session.user.id); // sekali pakai: klik ganda tidak menyimpan dua kali
  const ulang = (pesan) => { req.flash('danger', pesan); res.redirect('/impor'); };
  if (!t || t.kode !== req.body.kode || t.sampai < Date.now()) return ulang('Pratinjau sudah tidak berlaku. Unggah ulang filenya.');

  // Data bisa berubah sejak pratinjau, jadi diperiksa sekali lagi
  const { hasil, kkBaru, idKK, jumlah } = await impor.periksa(t.baris);
  if (jumlah.salah || !jumlah.baru) return ulang('Data di aplikasi berubah sejak pratinjau. Unggah ulang filenya.');

  const P = res.locals.P;
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    for (const kk of kkBaru) {
      const [r] = await conn.query('INSERT INTO kartu_keluarga SET ?', [{ ...kk, rt: P.rt, rw: P.rw, kelurahan: P.desa || null, kecamatan: P.kecamatan || null, kota: P.kabupaten_kota || null, kode_pos: P.kode_pos || null }]);
      idKK.set(kk.no_kk, r.insertId);
    }
    for (const b of hasil) if (b.status === 'baru') await conn.query('INSERT INTO warga SET ?', [{ ...impor.dataWarga(b.data), kk_id: idKK.get(b.data.no_kk) }]);
    await catat(req, { aksi: 'Tambah', objek: 'Warga', ringkasan: `Impor Excel: ${jumlah.kk} KK baru, ${jumlah.baru} warga baru, ${jumlah.lewati} dilewati` }, conn);
    await conn.commit();
  } catch (e) {
    await conn.rollback();
    if (e.code === 'ER_DUP_ENTRY') return ulang('Sebagian NIK / No. KK baru saja didaftarkan orang lain. Tidak ada yang disimpan; unggah ulang filenya.');
    throw e;
  } finally { conn.release(); }
  req.flash('success', `Impor selesai: ${jumlah.kk} KK dan ${jumlah.baru} warga ditambahkan${jumlah.lewati ? `, ${jumlah.lewati} dilewati karena sudah ada` : ''}.`);
  res.redirect('/kk');
}));

module.exports = router;
