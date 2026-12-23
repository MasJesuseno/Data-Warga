const router = require('express').Router();
const bcrypt = require('bcryptjs');
const db = require('../config/db');
const { wrap } = require('../middleware/auth');

router.get('/', wrap(async (req, res) => {
  const [rows] = await db.query(`SELECT u.id, u.username, u.nama, u.role, u.email, u.created_at, k.no_kk, k.id AS kk_id
    FROM users u LEFT JOIN kartu_keluarga k ON k.id = u.kk_id ORDER BY u.role, u.nama`);
  res.render('users/index', { title: 'Akun Pengguna', rows });
}));

router.get('/tambah', wrap(async (req, res) => {
  const [kkList] = await db.query('SELECT id, no_kk, kepala_keluarga FROM kartu_keluarga ORDER BY kepala_keluarga');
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
  else if (!password || password.length < 6) error = 'Password minimal 6 karakter.';
  if (!error) {
    const [[ada]] = await db.query('SELECT id FROM users WHERE username = ?', [username]);
    if (ada) error = 'Username sudah dipakai.';
  }
  if (error) {
    const [kkList] = await db.query('SELECT id, no_kk, kepala_keluarga FROM kartu_keluarga ORDER BY kepala_keluarga');
    return res.render('users/form', { title: 'Tambah Akun', u: req.body, kkList, error });
  }
  await db.query('INSERT INTO users (username, password_hash, nama, role, email, kk_id) VALUES (?, ?, ?, ?, ?, ?)',
    [username, await bcrypt.hash(password, 10), nama, role, emailU || null, role === 'warga' ? kk_id : null]);
  req.flash('success', `Akun "${username}" dibuat.`);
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
  const pass = req.body.password;
  if (!pass || pass.length < 6) { req.flash('danger', 'Password baru minimal 6 karakter.'); return res.redirect('/users'); }
  await db.query('UPDATE users SET password_hash = ? WHERE id = ?', [await bcrypt.hash(pass, 10), req.params.id]);
  req.flash('success', 'Password berhasil direset.');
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
