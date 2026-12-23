const router = require('express').Router();
const bcrypt = require('bcryptjs');
const db = require('../config/db');
const { wrap } = require('../middleware/auth');
const { daftarKK } = require('../config/kk');
const { MIN_PASSWORD } = require('../config/helpers');

router.get('/', wrap(async (req, res) => {
  const [rows] = await db.query(`SELECT u.id, u.username, u.nama, u.role, u.email, u.created_at, k.no_kk, k.id AS kk_id
    FROM users u LEFT JOIN kartu_keluarga k ON k.id = u.kk_id ORDER BY u.role, u.nama`);
  res.render('users/index', { title: 'Akun Pengguna', rows });
}));

router.get('/tambah', wrap(async (req, res) => {
  const kkList = await daftarKK();
  let u = { role: req.query.kk_id ? 'warga' : 'admin', kk_id: req.query.kk_id || '' };
  if (req.query.kk_id) {
    const kk = kkList.find((k) => String(k.id) === String(req.query.kk_id));
    if (kk) u = { ...u, nama: kk.kepala_keluarga, username: kk.no_kk };
  }
  res.render('users/form', { title: 'Tambah Akun', u, kkList });
}));

router.post('/tambah', wrap(async (req, res) => {
  const { username, nama, role, kk_id, password } = req.body;
  const emailU = String(req.body.email || '').trim();
  let error = null;
  if (emailU && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailU)) error = 'Alamat email tidak valid.';
  else if (!/^[a-zA-Z0-9_.]{3,50}$/.test(username || '')) error = 'Username 3-50 karakter (huruf, angka, titik, garis bawah).';
  else if (!nama) error = 'Nama wajib diisi.';
  else if (!['admin', 'warga'].includes(role)) error = 'Peran tidak valid.';
  else if (role === 'warga' && !kk_id) error = 'Akun warga harus terhubung ke Kartu Keluarga.';
  else if (String(password || '').length < MIN_PASSWORD) error = `Password minimal ${MIN_PASSWORD} karakter.`;
  if (!error) {
    const [[ada]] = await db.query('SELECT id FROM users WHERE username = ?', [username]);
    if (ada) error = 'Username sudah dipakai.';
  }
  if (error) {
    const kkList = await daftarKK();
    return res.render('users/form', { title: 'Tambah Akun', u: req.body, kkList, error });
  }
  await db.query('INSERT INTO users (username, password_hash, nama, role, email, kk_id, wajib_ganti_password) VALUES (?, ?, ?, ?, ?, ?, 1)',
    [username, await bcrypt.hash(String(password), 10), nama, role, emailU || null, role === 'warga' ? kk_id : null]);
  req.flash('success', `Akun "${username}" dibuat. Pemilik akun akan diminta mengganti password saat pertama masuk.`);
  res.redirect('/users');
}));

router.post('/:id/email', wrap(async (req, res) => {
  const e = String(req.body.email || '').trim();
  if (e && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) { req.flash('danger', 'Alamat email tidak valid.'); return res.redirect('/users'); }
  await db.query('UPDATE users SET email = ? WHERE id = ?', [e || null, req.params.id]);
  req.flash('success', 'Email akun diperbarui.');
  res.redirect('/users');
}));

router.post('/:id/reset', wrap(async (req, res) => {
  if (Number(req.params.id) === req.session.user.id) { req.flash('warning', 'Untuk akun sendiri, gunakan menu Akun saya.'); return res.redirect('/ganti-password'); }
  const pass = String(req.body.password || '');
  if (pass.length < MIN_PASSWORD) { req.flash('danger', `Password baru minimal ${MIN_PASSWORD} karakter.`); return res.redirect('/users'); }
  await db.query('UPDATE users SET password_hash = ?, wajib_ganti_password = 1, versi_sesi = versi_sesi + 1 WHERE id = ?', [await bcrypt.hash(pass, 10), req.params.id]);
  req.flash('success', 'Password direset. Pemilik akun akan diminta menggantinya saat masuk.');
  res.redirect('/users');
}));

router.post('/:id/hapus', wrap(async (req, res) => {
  if (Number(req.params.id) === req.session.user.id) {
    req.flash('danger', 'Tidak bisa menghapus akun yang sedang dipakai.');
  } else {
    await db.query('DELETE FROM users WHERE id = ?', [req.params.id]);
    req.flash('success', 'Akun dihapus.');
  }
  res.redirect('/users');
}));

module.exports = router;
