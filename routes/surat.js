// Surat Keterangan Domisili — sisi pengurus RT
const router = require('express').Router();
const db = require('../config/db');
const { wrap } = require('../middleware/auth');
const surat = require('../config/surat');
const notif = require('../config/notifikasi');
const email = require('../config/email');
const { catat } = require('../config/log');

const ambil = async (id) => (await db.query('SELECT * FROM surat_domisili WHERE id = ?', [id]))[0][0];

// Tambahkan hasil kirim email ke pesan flash
function infoEmail(r) {
  if (!r) return '';
  if (r.ok) return ` ${r.pesan}`;
  if (!r.lewati) return ` (${r.pesan})`;
  if (r.pesan === 'Warga belum punya alamat email.' && email.siap()) return ' (Email tidak dikirim: warga belum punya alamat email.)';
  return '';
}

const daftarWarga = async () => (await db.query(`SELECT w.id, w.nik, w.nama, w.email, k.no_kk FROM warga w
  JOIN kartu_keluarga k ON k.id = w.kk_id WHERE w.status = 'Aktif' ORDER BY w.nama`))[0];

router.get('/', wrap(async (req, res) => {
  // Bawaan: tampilkan SEMUA surat (yang menunggu tetap di urutan teratas)
  const status = ['Diajukan', 'Disetujui', 'Ditolak', 'Dibatalkan'].includes(req.query.status) ? req.query.status : '';
  const q = (req.query.q || '').trim();
  const [jml] = await db.query('SELECT status, COUNT(*) n FROM surat_domisili GROUP BY status');
  const hitung = { '': 0 };
  for (const r of jml) { hitung[r.status] = r.n; hitung[''] += r.n; }
  const [rows] = await db.query(`
    SELECT s.*, u.nama AS pengaju, u.role AS pengaju_role FROM surat_domisili s LEFT JOIN users u ON u.id = s.diajukan_oleh
    WHERE (? = '' OR s.status = ?) AND (? = '' OR s.nama LIKE ? OR s.nik LIKE ? OR s.nomor_surat LIKE ?)
    ORDER BY s.status = 'Diajukan' DESC, s.created_at DESC`, [status, status, q, `%${q}%`, `%${q}%`, `%${q}%`]);
  res.render('surat/index', { title: 'Surat Keterangan Domisili', rows, status, q, hitung });
}));

router.get('/buat', wrap(async (req, res) => {
  res.render('surat/form', { title: 'Buat Surat Keterangan Domisili', s: { warga_id: req.query.warga_id }, wargaList: await daftarWarga(), action: '/surat/buat' });
}));

// Pengurus membuat langsung → tersimpan sebagai pengajuan lalu bisa langsung disetujui
router.post('/buat', wrap(async (req, res) => {
  const error = surat.validasiPengajuan(req.body);
  const hasil = error ? { error } : await surat.simpanPengajuan(req.body, req.session.user.id);
  if (hasil.error) return res.render('surat/form', { title: 'Buat Surat Keterangan Domisili', s: req.body, wargaList: await daftarWarga(), action: '/surat/buat', error: hasil.error });
  const dibuat = await ambil(hasil.id);
  await catat(req, { aksi: 'Tambah', objek: 'Surat', id: hasil.id, ringkasan: `Surat domisili ${dibuat.nama} (${dibuat.keperluan})` });
  if (req.body.langsung_setujui) {
    const nomor = await surat.setujui(hasil.id, req.session.user.id);
    await catat(req, { aksi: 'Setujui', objek: 'Surat', id: hasil.id, ringkasan: `Surat ${nomor} untuk ${dibuat.nama}` });
    const r = await notif.suratDisetujui(hasil.id);
    req.flash(r.ok || r.lewati ? 'success' : 'warning', `Surat dibuat dengan nomor ${nomor}.${infoEmail(r)}`);
  } else {
    req.flash('success', 'Pengajuan surat disimpan.');
  }
  res.redirect(`/surat/${hasil.id}`);
}));

router.get('/:id', wrap(async (req, res) => {
  const [[s]] = await db.query(`SELECT s.*, u.nama AS pengaju, p.nama AS pemroses FROM surat_domisili s
    LEFT JOIN users u ON u.id = s.diajukan_oleh LEFT JOIN users p ON p.id = s.diproses_oleh WHERE s.id = ?`, [req.params.id]);
  if (!s) return res.status(404).render('error', { title: 'Tidak ditemukan', message: 'Surat tidak ditemukan.' });
  res.render('surat/detail', { title: 'Detail Surat Domisili', s });
}));

// Pengurus dapat merapikan isian sebelum menyetujui
router.post('/:id/perbarui', wrap(async (req, res) => {
  const { alamat_ktp, keperluan, tinggal_sejak } = req.body;
  const emailWarga = String(req.body.email_notifikasi || '').trim();
  if (emailWarga && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailWarga)) { req.flash('danger', 'Email warga tidak valid.'); return res.redirect(`/surat/${req.params.id}`); }
  if (!alamat_ktp || !keperluan) { req.flash('danger', 'Alamat KTP dan keperluan wajib diisi.'); return res.redirect(`/surat/${req.params.id}`); }
  const lama = await ambil(req.params.id);
  const [ub] = await db.query("UPDATE surat_domisili SET alamat_ktp=?, keperluan=?, tinggal_sejak=?, email_notifikasi=? WHERE id=? AND status='Diajukan'",
    [alamat_ktp.trim(), keperluan.trim(), tinggal_sejak || null, emailWarga || null, req.params.id]);
  if (ub.affectedRows) await catat(req, { aksi: 'Ubah', objek: 'Surat', id: req.params.id, ringkasan: `Isian surat domisili ${lama.nama}`, lama, baru: { alamat_ktp: alamat_ktp.trim(), keperluan: keperluan.trim(), tinggal_sejak, email_notifikasi: emailWarga } });
  req.flash('success', 'Isian surat diperbarui.');
  res.redirect(`/surat/${req.params.id}`);
}));

router.post('/:id/setujui', wrap(async (req, res) => {
  const nomor = await surat.setujui(req.params.id, req.session.user.id);
  if (!nomor) { req.flash('warning', 'Surat sudah diproses sebelumnya.'); return res.redirect(`/surat/${req.params.id}`); }
  await catat(req, { aksi: 'Setujui', objek: 'Surat', id: req.params.id, ringkasan: `Surat ${nomor} untuk ${(await ambil(req.params.id)).nama}` });
  const r = await notif.suratDisetujui(req.params.id);
  req.flash(r.ok || r.lewati ? 'success' : 'warning', `Surat disetujui dengan nomor ${nomor}.${infoEmail(r)}`);
  res.redirect(`/surat/${req.params.id}`);
}));

router.post('/:id/tolak', wrap(async (req, res) => {
  const catatan = (req.body.catatan || '').trim();
  if (!catatan) { req.flash('danger', 'Tuliskan alasan penolakan agar warga tahu yang perlu diperbaiki.'); return res.redirect(`/surat/${req.params.id}`); }
  const [u] = await db.query("UPDATE surat_domisili SET status='Ditolak', catatan=?, diproses_oleh=? WHERE id=? AND status='Diajukan'",
    [catatan, req.session.user.id, req.params.id]);
  if (u.affectedRows) await catat(req, { aksi: 'Tolak', objek: 'Surat', id: req.params.id, ringkasan: `Pengajuan surat ${(await ambil(req.params.id)).nama} ditolak: ${catatan}` });
  const r = u.affectedRows ? await notif.suratDitolak(req.params.id) : null;
  req.flash(!r || r.ok || r.lewati ? 'success' : 'warning', `Pengajuan ditolak.${infoEmail(r)}`);
  res.redirect(`/surat/${req.params.id}`);
}));

router.post('/:id/hapus', wrap(async (req, res) => {
  // Surat yang sudah bernomor adalah arsip: hanya bisa dibatalkan, agar nomornya tidak terpakai lagi
  const lama = await ambil(req.params.id);
  const [r] = await db.query('DELETE FROM surat_domisili WHERE id = ? AND nomor_urut IS NULL', [req.params.id]);
  if (!r.affectedRows) { req.flash('danger', 'Surat yang sudah bernomor tidak bisa dihapus. Gunakan Batalkan surat.'); return res.redirect(`/surat/${req.params.id}`); }
  await catat(req, { aksi: 'Hapus', objek: 'Surat', id: req.params.id, ringkasan: `Pengajuan surat domisili ${lama.nama}`, lama });
  req.flash('success', 'Data surat dihapus.');
  res.redirect('/surat');
}));

router.post('/:id/batalkan', wrap(async (req, res) => {
  const alasan = String(req.body.catatan || '').trim().slice(0, 255);
  if (!alasan) { req.flash('danger', 'Tuliskan alasan pembatalan.'); return res.redirect(`/surat/${req.params.id}`); }
  const [r] = await db.query("UPDATE surat_domisili SET status = 'Dibatalkan', catatan = ? WHERE id = ? AND status = 'Disetujui'", [alasan, req.params.id]);
  if (r.affectedRows) await catat(req, { aksi: 'Batalkan', objek: 'Surat', id: req.params.id, ringkasan: `Surat ${(await ambil(req.params.id)).nomor_surat} dibatalkan: ${alasan}` });
  req.flash(r.affectedRows ? 'success' : 'warning', r.affectedRows ? 'Surat dibatalkan. Nomornya tetap tercatat dan tidak dipakai ulang.' : 'Hanya surat yang sudah disetujui yang bisa dibatalkan.');
  res.redirect(`/surat/${req.params.id}`);
}));

router.get('/:id/pdf', wrap(async (req, res) => {
  const [[s]] = await db.query("SELECT * FROM surat_domisili WHERE id = ? AND status = 'Disetujui'", [req.params.id]);
  if (!s) return res.status(404).render('error', { title: 'Tidak tersedia', message: 'Surat belum disetujui atau tidak ditemukan.' });
  surat.kirimPdf(res, s);
}));

module.exports = router;
