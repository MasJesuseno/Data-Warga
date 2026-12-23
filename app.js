// Cek library sudah terpasang semua (mis. setelah update versi lupa menjalankan `npm install`)
{
  const fs = require('fs');
  const kurang = Object.keys(require('./package.json').dependencies)
    .filter((m) => !fs.existsSync(require('path').join(__dirname, 'node_modules', m, 'package.json')));
  if (kurang.length) {
    console.error(`\n✘ Library belum terpasang: ${kurang.join(', ')}`);
    console.error('  Jalankan perintah ini di folder aplikasi, lalu ulangi npm start:\n\n    npm install\n');
    process.exit(1);
  }
}
require('dotenv').config({ quiet: true });
const express = require('express');
const session = require('express-session');
const layouts = require('express-ejs-layouts');
const path = require('path');
const helpers = require('./config/helpers');
const db = require('./config/db');
const peng = require('./config/pengaturan');
const { requireLogin, requireAkses } = require('./middleware/auth');
const aman = require('./middleware/keamanan');
const jenisSurat = require('./config/jenisSurat');
const { PERAN, boleh } = require('./config/peran');

if (aman.rahasiaLemah(process.env.SESSION_SECRET)) {
  console.error('\n✘ SESSION_SECRET di file .env masih kosong, terlalu pendek, atau masih contoh.');
  console.error('  Ganti barisnya dengan ini (sudah acak), lalu ulangi npm start:\n');
  console.error(`    SESSION_SECRET=${require('crypto').randomBytes(32).toString('hex')}\n`);
  process.exit(1);
}

const app = express();
app.disable('x-powered-by');
// Isi TRUST_PROXY=1 di .env HANYA bila aplikasi dibuka lewat proxy/tunnel HTTPS (Nginx, Cloudflare Tunnel, dll.)
if (process.env.TRUST_PROXY === '1') app.set('trust proxy', 1);
app.use((req, res, next) => { res.set({ 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'SAMEORIGIN' }); next(); });
app.use(aman.cekAsal);

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.use(layouts);
app.set('layout', 'layout');

app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, 'public')));
// Library tampilan disajikan dari node_modules → aplikasi tetap jalan tanpa internet
app.use('/vendor/bootstrap', express.static(path.join(__dirname, 'node_modules/bootstrap/dist')));
app.use('/vendor/bootstrap-icons', express.static(path.join(__dirname, 'node_modules/bootstrap-icons/font')));
app.use('/vendor/chartjs', express.static(path.join(__dirname, 'node_modules/chart.js/dist')));
app.use(session({
  secret: process.env.SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: 'lax', secure: 'auto', maxAge: 1000 * 60 * 60 * 8 }, // 8 jam
}));

// Variabel global untuk semua view + flash message sederhana
app.use((req, res, next) => {
  res.locals.user = req.session.user || null;
  res.locals.flash = req.session.flash || null;
  delete req.session.flash;
  res.locals.h = helpers;
  res.locals.PERAN = PERAN;
  res.locals.JS = jenisSurat;
  res.locals.boleh = (bidang) => boleh(req.session.user, bidang);
  res.locals.path = req.path;
  res.locals.FOTO_KK_MAX_MB = Number(process.env.FOTO_KK_MAX_MB || 5);
  req.flash = (type, msg) => { req.session.flash = { type, msg }; };
  next();
});

// Pengaturan (identitas RT, logo, dll.) → tersedia sebagai `P` di semua view
app.use(peng.middleware);
app.use((req, res, next) => {
  res.locals.NAMA_RT = res.locals.P.nama_rt;
  res.locals.KELURAHAN = res.locals.P.wilayah_singkat;
  next();
});

// Cocokkan sesi dengan database, lalu perbarui data yang dipakai view
app.use(aman.muatAkun);
app.use((req, res, next) => {
  res.locals.user = req.session.user || null;
  res.locals.wajibGantiPassword = !!req.wajibGantiPassword;
  next();
});
app.use(aman.paksaGantiPassword);

// Logo boleh tampil tanpa login (halaman masuk); tanda tangan TIDAK publik
app.get('/logo', (req, res) => peng.kirimGambar(res, res.locals.P.logo));

// Jumlah pengajuan surat yang menunggu → badge di menu admin
app.use(async (req, res, next) => {
  res.locals.suratPending = 0;
  if (boleh(req.session.user, 'kependudukan')) {
    try {
      const [[r]] = await db.query("SELECT COUNT(*) n FROM surat_domisili WHERE status = 'Diajukan'");
      res.locals.suratPending = r.n;
    } catch (e) { /* tabel belum dibuat: jalankan npm run db:init */ }
  }
  next();
});

app.use('/', require('./routes/auth'));
app.use('/portal', requireLogin, require('./routes/portal'));
app.use('/dashboard', requireAkses('pengurus'), require('./routes/dashboard'));
app.use('/kk', requireAkses('kependudukan'), require('./routes/kk'));
app.use('/impor', requireAkses('kependudukan'), require('./routes/impor'));
app.use('/warga', requireAkses('kependudukan'), require('./routes/warga'));
app.use('/mutasi', requireAkses('kependudukan'), require('./routes/mutasi'));
app.use('/iuran', requireAkses('keuangan'), require('./routes/iuran'));
app.use('/kas', requireAkses('keuangan'), require('./routes/kas'));
app.use('/laporan', requireAkses('pengurus'), require('./routes/laporan'));
app.use('/users', requireAkses('sistem'), require('./routes/users'));
app.use('/surat', requireAkses('kependudukan'), require('./routes/surat'));
app.use('/pengaturan', requireAkses('sistem'), require('./routes/pengaturan'));
app.use('/log', requireAkses('sistem'), require('./routes/log'));

app.get('/', (req, res) => {
  if (!req.session.user) return res.redirect('/login');
  res.redirect(req.session.user.role === 'warga' ? '/portal' : '/dashboard');
});

app.use((req, res) => res.status(404).render('error', { title: 'Tidak ditemukan', message: 'Halaman tidak ditemukan.', layout: req.session.user ? 'layout' : 'layout-auth' }));

app.use((err, req, res, next) => {
  // NIK / No. KK / username kembar: kembali ke form dengan pesan
  if (err.code === 'ER_DUP_ENTRY' && req.method === 'POST' && req.get('Referer')) {
    const field = /for key '(?:\w+\.)?(\w+)'/.exec(err.sqlMessage || '')?.[1];
    const label = { nik: 'NIK', no_kk: 'No. KK', username: 'Username' }[field] || 'Data';
    req.flash('danger', `${label} tersebut sudah terdaftar. Periksa kembali isian Anda.`);
    return res.redirect(req.get('Referer'));
  }
  console.error(err);
  let message = 'Terjadi kesalahan pada server.';
  if (err.code === 'ER_DUP_ENTRY') message = 'Data sudah ada (duplikat). Periksa NIK / No. KK / username.';
  if (err.code === 'ECONNREFUSED') message = 'Tidak bisa terhubung ke MySQL. Pastikan MySQL berjalan dan setelan .env benar.';
  if (err.code === 'ER_BAD_FIELD_ERROR' || err.code === 'ER_NO_SUCH_TABLE') message = 'Struktur database belum diperbarui. Jalankan `npm run db:init`, lalu coba lagi.';
  res.status(500).render('error', { title: 'Error', message, layout: req.session.user ? 'layout' : 'layout-auth' });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`✔ Aplikasi berjalan di http://localhost:${PORT}`));
