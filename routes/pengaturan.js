// Menu Pengaturan (khusus pengurus/admin)
const router = require('express').Router();
const { wrap } = require('../middleware/auth');
const peng = require('../config/pengaturan');
const { catat } = require('../config/log');

router.get('/', (req, res) => {
  res.render('pengaturan/index', { title: 'Pengaturan', v: peng.semua(), MAX_MB: peng.MAX_MB });
});

function validasi(d) {
  if (!/^\d{1,3}$/.test(d.rt) || !/^\d{1,3}$/.test(d.rw)) return 'RT dan RW wajib diisi dengan angka (maks. 3 digit).';
  if (d.kode_pos && !/^\d{5}$/.test(d.kode_pos)) return 'Kode pos harus 5 digit angka.';
  if (!(Number(d.iuran_bulanan) >= 0)) return 'Iuran bulanan harus berupa angka.';
  const mb = Number(d.skd_masa_berlaku_bulan);
  if (!Number.isInteger(mb) || mb < 1 || mb > 24) return 'Masa berlaku surat antara 1–24 bulan.';
  return null;
}

router.post('/', peng.terimaGambar, wrap(async (req, res) => {
  const d = {};
  for (const k of peng.KUNCI_FORM) d[k] = String(req.body[k] ?? '').trim();
  d.ttd_di_surat = req.body.ttd_di_surat ? '1' : '0';
  const error = validasi(d) || req.uploadErrors.join(' ');
  if (error) {
    return res.render('pengaturan/index', { title: 'Pengaturan', v: { ...peng.semua(), ...d }, MAX_MB: peng.MAX_MB, error });
  }
  d.rt = d.rt.padStart(3, '0');
  d.rw = d.rw.padStart(3, '0');

  const lama = peng.semua();
  const dihapusNanti = [];
  for (const jenis of ['logo', 'ttd']) {
    const file = req.files?.[jenis]?.[0];
    if (file) { d[jenis] = peng.simpanGambar(jenis, file); dihapusNanti.push(lama[jenis]); }
  }
  await peng.simpan(d);
  await catat(req, { aksi: 'Ubah', objek: 'Pengaturan', ringkasan: 'Pengaturan umum diubah', lama, baru: d });
  dihapusNanti.forEach(peng.hapusGambar);
  req.flash('success', 'Pengaturan disimpan.');
  res.redirect('/pengaturan');
}));

router.post('/hapus/:jenis', wrap(async (req, res) => {
  if (!['logo', 'ttd'].includes(req.params.jenis)) return res.redirect('/pengaturan');
  const lama = peng.semua()[req.params.jenis];
  await peng.simpan({ [req.params.jenis]: '' });
  peng.hapusGambar(lama);
  if (lama) await catat(req, { aksi: 'Hapus', objek: 'Pengaturan', ringkasan: req.params.jenis === 'logo' ? 'Logo dihapus' : 'Tanda tangan Ketua RT dihapus' });
  req.flash('success', `${req.params.jenis === 'logo' ? 'Logo' : 'Tanda tangan'} dihapus.`);
  res.redirect('/pengaturan');
}));

// ---------- Email SMTP ----------
const email = require('../config/email');
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function ambilFormSmtp(b) {
  const d = {
    smtp_aktif: b.smtp_aktif ? '1' : '0',
    smtp_host: String(b.smtp_host || '').trim().replace(/^smtps?:\/\//i, ''),
    smtp_port: String(b.smtp_port || '').trim(),
    smtp_keamanan: ['ssl', 'starttls', 'none'].includes(b.smtp_keamanan) ? b.smtp_keamanan : 'starttls',
    smtp_user: String(b.smtp_user || '').trim(),
    smtp_from_nama: String(b.smtp_from_nama || '').trim(),
    smtp_from_email: String(b.smtp_from_email || '').trim(),
    smtp_reply_to: String(b.smtp_reply_to || '').trim(),
    notif_surat_admin: b.notif_surat_admin ? '1' : '0',
    notif_surat_warga: b.notif_surat_warga ? '1' : '0',
    notif_admin_email: String(b.notif_admin_email || '').split(/[,;\s]+/).map((e) => e.trim()).filter(Boolean).join(', '),
    url_aplikasi: String(b.url_aplikasi || '').trim().replace(/\/+$/, ''),
  };
  // Password: kosong = pakai yang tersimpan; centang "hapus" = kosongkan
  const passBaru = String(b.smtp_pass || '');
  return { d, passBaru, hapusPass: !!b.smtp_pass_hapus };
}

function validasiSmtp(d) {
  if (d.smtp_aktif === '1' || d.smtp_host) {
    if (!d.smtp_host) return 'Host SMTP wajib diisi.';
    if (!/^[a-z0-9.-]+$/i.test(d.smtp_host)) return 'Host SMTP tidak valid (contoh: smtp.namadomain.com).';
    const port = Number(d.smtp_port);
    if (!Number.isInteger(port) || port < 1 || port > 65535) return 'Port SMTP harus angka 1–65535.';
    if (!EMAIL_RE.test(d.smtp_from_email)) return 'Email pengirim tidak valid.';
  }
  if (d.smtp_reply_to && !EMAIL_RE.test(d.smtp_reply_to)) return 'Email balasan (reply-to) tidak valid.';
  const salah = d.notif_admin_email.split(', ').filter((e) => e && !EMAIL_RE.test(e));
  if (salah.length) return `Email penerima notifikasi tidak valid: ${salah.join(', ')}`;
  if (d.url_aplikasi && !/^https?:\/\/[^\s]+$/i.test(d.url_aplikasi)) return 'Alamat aplikasi harus diawali http:// atau https:// (mis. http://192.168.1.10:3000).';
  return null;
}

async function tampilEmail(res, v, extra = {}) {
  const db = require('../config/db');
  const [log] = await db.query('SELECT * FROM email_log ORDER BY id DESC LIMIT 15').catch(() => [[]]);
  const [[adm]] = await db.query("SELECT GROUP_CONCAT(email SEPARATOR ', ') e FROM users WHERE role IN ('admin','sekretaris') AND email IS NOT NULL AND email <> ''");
  res.render('pengaturan/email', {
    title: 'Pengaturan Email SMTP', v, log, emailAdminAkun: adm.e || '',
    adaPass: !!v.smtp_pass, passRusak: !!v.smtp_pass && email.dekripsi(v.smtp_pass) === null, tujuanTes: '', ...extra,
  });
}

router.get('/email', wrap(async (req, res) => tampilEmail(res, peng.semua())));

router.post('/email', wrap(async (req, res) => {
  const { d, passBaru, hapusPass } = ambilFormSmtp(req.body);
  const tujuanTes = String(req.body.tujuan_tes || '').trim();
  const lama = peng.semua();
  const error = validasiSmtp(d);
  if (error) return tampilEmail(res, { ...lama, ...d }, { error, tujuanTes });

  // Tombol "Tes": pakai isian di form (belum disimpan) untuk mencoba koneksi / kirim email uji
  if (req.body.aksi === 'tes') {
    const override = { ...d, smtp_pass_polos: hapusPass ? '' : (passBaru || email.dekripsi(lama.smtp_pass) || '') };
    let hasil;
    try {
      if (!d.smtp_host) throw new Error('Isi host SMTP terlebih dahulu.');
      if (tujuanTes) {
        if (!EMAIL_RE.test(tujuanTes)) throw new Error('Alamat email tujuan tes tidak valid.');
        const P = peng.semua();
        const info = await email.kirim({
          ke: tujuanTes,
          subjek: `Tes Email — Pendataan Warga ${P.nama_rt}`,
          teks: `Halo,\n\nIni email uji dari aplikasi Pendataan Warga ${P.nama_rt} ${P.wilayah_singkat}.\nJika email ini sampai, pengaturan SMTP sudah benar.\n\nDikirim: ${new Date().toLocaleString('id-ID')}`,
          html: `<p>Halo,</p><p>Ini email uji dari aplikasi <b>Pendataan Warga ${P.nama_rt}</b> ${P.wilayah_singkat}.</p><p>Jika email ini sampai, pengaturan SMTP sudah benar. ✅</p><p style="color:#888;font-size:12px">Dikirim: ${new Date().toLocaleString('id-ID')}</p>`,
        }, override);
        hasil = { ok: true, pesan: `Email uji terkirim ke ${tujuanTes}. Periksa kotak masuk (dan folder spam). ID: ${info.messageId || '-'}` };
      } else {
        await email.tesKoneksi(override);
        hasil = { ok: true, pesan: 'Koneksi & login ke server SMTP berhasil. Isi "Kirim email uji ke" untuk mencoba mengirim email.' };
      }
    } catch (e) {
      hasil = { ok: false, pesan: email.jelaskanError(e) };
    }
    // Isian form dipertahankan (password tidak pernah dikirim balik ke browser)
    return tampilEmail(res, { ...lama, ...d }, { hasilTes: hasil, tujuanTes, passKetik: passBaru });
  }

  // Tombol "Simpan"
  if (hapusPass) d.smtp_pass = '';
  else if (passBaru) d.smtp_pass = email.enkripsi(passBaru);
  await peng.simpan(d);
  await catat(req, { aksi: 'Ubah', objek: 'Pengaturan', ringkasan: 'Pengaturan email diubah', lama, baru: d });
  if (hapusPass || passBaru) await catat(req, { aksi: 'Ubah', objek: 'Pengaturan', ringkasan: hapusPass ? 'Password SMTP dihapus' : 'Password SMTP diganti' });
  req.flash('success', 'Pengaturan email SMTP disimpan.');
  res.redirect('/pengaturan/email');
}));

// Tanda tangan hanya bisa dilihat pengurus (tidak publik)
router.get('/ttd', (req, res) => peng.kirimGambar(res, peng.semua().ttd));

module.exports = router;
