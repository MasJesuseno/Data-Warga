const router = require('express').Router();
const bcrypt = require('bcryptjs');
const db = require('../config/db');
const { requireLogin, wrap } = require('../middleware/auth');
const { catatPercobaan, loginBerhasil } = require('../middleware/keamanan');
const { catat } = require('../config/log');
const { MIN_PASSWORD } = require('../config/helpers');

// Dibandingkan saat username tidak ada, agar lama respons tidak membocorkan username mana yang terdaftar
const HASH_KOSONG = bcrypt.hashSync('tidak-ada', 10);

router.get('/login', (req, res) => {
  if (req.session.user) return res.redirect('/');
  res.render('auth/login', { title: 'Masuk', layout: 'layout-auth' });
});

router.post('/login', wrap(async (req, res, next) => {
  const username = String(req.body.username || '').trim();
  const password = String(req.body.password || '');
  if (!catatPercobaan(req, username)) {
    req.flash('danger', 'Terlalu banyak percobaan masuk. Tunggu 15 menit lalu coba lagi.');
    return res.redirect('/login');
  }
  const [[u]] = await db.query('SELECT u.*, k.status AS status_kk FROM users u LEFT JOIN kartu_keluarga k ON k.id = u.kk_id WHERE u.username = ?', [username]);
  const cocok = await bcrypt.compare(password, u ? u.password_hash : HASH_KOSONG);
  if (!u || !cocok) {
    req.flash('danger', 'Username atau password salah.');
    return res.redirect('/login');
  }
  loginBerhasil(req, username);
  if (u.role === 'warga' && u.status_kk === 'Arsip') {
    req.flash('warning', 'Kartu Keluarga Anda sudah diarsipkan. Hubungi pengurus RT.');
    return res.redirect('/login');
  }
  req.session.regenerate((err) => {
    if (err) return next(err);
    req.session.user = { id: u.id, username: u.username, nama: u.nama, role: u.role, kk_id: u.kk_id, versi_sesi: u.versi_sesi };
    catat(req, { aksi: 'Masuk', objek: 'Akun', id: u.id, ringkasan: `${u.username} masuk` }).then(() => res.redirect('/'));
  });
}));

router.post('/logout', (req, res) => {
  req.session.destroy(() => res.redirect('/login'));
});

router.get('/ganti-password', requireLogin, wrap(async (req, res) => {
  const [[u]] = await db.query('SELECT email FROM users WHERE id = ?', [req.session.user.id]);
  res.render('auth/password', { title: 'Akun Saya', emailSaya: u ? u.email : '' });
}));

router.post('/akun/email', requireLogin, wrap(async (req, res) => {
  const e = String(req.body.email || '').trim();
  if (e && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) req.flash('danger', 'Alamat email tidak valid.');
  else { await db.query('UPDATE users SET email = ? WHERE id = ?', [e || null, req.session.user.id]); req.flash('success', 'Email disimpan.'); }
  res.redirect('/ganti-password');
}));

router.post('/ganti-password', requireLogin, wrap(async (req, res) => {
  const [lama, baru, konfirmasi] = ['lama', 'baru', 'konfirmasi'].map((k) => String(req.body[k] || ''));
  const [[u]] = await db.query('SELECT password_hash FROM users WHERE id = ?', [req.session.user.id]);
  if (!(await bcrypt.compare(lama, u.password_hash))) {
    req.flash('danger', 'Password lama salah.');
  } else if (baru.length < MIN_PASSWORD) {
    req.flash('danger', `Password baru minimal ${MIN_PASSWORD} karakter.`);
  } else if (baru === lama) {
    req.flash('danger', 'Password baru harus berbeda dari password lama.');
  } else if (baru !== konfirmasi) {
    req.flash('danger', 'Konfirmasi password tidak cocok.');
  } else {
    // versi_sesi naik → perangkat lain yang masih login otomatis keluar
    await db.query('UPDATE users SET password_hash = ?, wajib_ganti_password = 0, versi_sesi = versi_sesi + 1 WHERE id = ?', [await bcrypt.hash(baru, 10), req.session.user.id]);
    const [[v]] = await db.query('SELECT versi_sesi FROM users WHERE id = ?', [req.session.user.id]);
    req.session.user.versi_sesi = v.versi_sesi;
    await catat(req, { aksi: 'Ubah', objek: 'Akun', id: req.session.user.id, ringkasan: 'Mengganti password sendiri' });
    req.flash('success', 'Password berhasil diganti.');
  }
  res.redirect('/ganti-password');
}));

module.exports = router;
