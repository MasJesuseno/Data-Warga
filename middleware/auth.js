const { boleh } = require('../config/peran');

exports.requireLogin = (req, res, next) => {
  if (!req.session.user) return res.redirect('/login');
  next();
};

// bidang: lihat config/peran.js
exports.requireAkses = (bidang) => (req, res, next) => {
  if (!req.session.user) return res.redirect('/login');
  if (!boleh(req.session.user, bidang)) {
    return res.status(403).render('error', { title: 'Akses ditolak', message: 'Halaman ini tidak tersedia untuk peran Anda.' });
  }
  next();
};

// Membungkus handler async agar error diteruskan ke error handler Express
exports.wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
