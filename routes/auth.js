const router = require('express').Router();
const bcrypt = require('bcryptjs');
const db = require('../config/db');
const { requireLogin, wrap } = require('../middleware/auth');

router.get('/login', (req, res) => {
  if (req.session.user) return res.redirect('/');
  res.render('auth/login', { title: 'Masuk', layout: 'layout-auth' });
});

router.post('/login', wrap(async (req, res) => {
  const { username, password } = req.body;
  const [[u]] = await db.query('SELECT * FROM users WHERE username = ?', [String(username || '').trim()]);
  if (!u || !(await bcrypt.compare(password || '', u.password_hash))) {
    req.flash('danger', 'Username atau password salah.');
    return res.redirect('/login');
  }
  req.session.regenerate((err) => {
    if (err) throw err;
    req.session.user = { id: u.id, username: u.username, nama: u.nama, role: u.role, kk_id: u.kk_id };
    res.redirect('/');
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
  const { lama, baru, konfirmasi } = req.body;
  const [[u]] = await db.query('SELECT password_hash FROM users WHERE id = ?', [req.session.user.id]);
  if (!(await bcrypt.compare(lama || '', u.password_hash))) {
    req.flash('danger', 'Password lama salah.');
  } else if (!baru || baru.length < 6) {
    req.flash('danger', 'Password baru minimal 6 karakter.');
  } else if (baru !== konfirmasi) {
    req.flash('danger', 'Konfirmasi password tidak cocok.');
  } else {
    await db.query('UPDATE users SET password_hash = ? WHERE id = ?', [await bcrypt.hash(baru, 10), req.session.user.id]);
    req.flash('success', 'Password berhasil diganti.');
  }
  res.redirect('/ganti-password');
}));

module.exports = router;
