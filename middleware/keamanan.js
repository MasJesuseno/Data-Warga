// Pengaman: penolakan form dari situs lain (CSRF), pembatas login, dan pengecekan sesi ke database.
const db = require('../config/db');

// Tolak permintaan pengubah data yang berasal dari situs lain. Browser selalu menyertakan Origin pada POST lintas situs.
exports.cekAsal = (req, res, next) => {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const situs = req.get('Sec-Fetch-Site');
  const asal = req.get('Origin') || req.get('Referer');
  let sah = true;
  if (situs) sah = situs === 'same-origin' || situs === 'none';
  else if (asal) {
    try { sah = new URL(asal).host === req.get('Host'); } catch (e) { sah = false; }
  }
  if (sah) return next();
  res.status(403).type('text/plain; charset=utf-8').send('Permintaan ditolak karena berasal dari situs lain. Buka aplikasi langsung lalu ulangi.');
};

// ---------- Pembatas percobaan login (disimpan di memori) ----------
const JENDELA = 15 * 60 * 1000;
const MAKS_AKUN = 5; // per username dari satu alamat IP
const MAKS_IP = 50; // semua username dari satu alamat IP
const gagal = new Map();

function tambah(kunci) {
  const now = Date.now();
  let g = gagal.get(kunci);
  if (!g || g.sampai <= now) { g = { n: 0, sampai: now + JENDELA }; gagal.set(kunci, g); }
  return ++g.n;
}
setInterval(() => { const now = Date.now(); for (const [k, g] of gagal) if (g.sampai <= now) gagal.delete(k); }, 60 * 1000).unref();

const kunciLogin = (req, username) => [`a|${req.ip}|${username.toLowerCase()}`, `i|${req.ip}`];

// Dihitung SEBELUM password dicek, agar percobaan serentak tidak lolos dari batas
exports.catatPercobaan = (req, username) => {
  const [a, i] = kunciLogin(req, username);
  const nA = tambah(a), nI = tambah(i);
  return nA <= MAKS_AKUN && nI <= MAKS_IP;
};
exports.loginBerhasil = (req, username) => {
  const [a, i] = kunciLogin(req, username);
  gagal.delete(a);
  const g = gagal.get(i);
  if (g) g.n--;
};

// ---------- Sesi selalu dicocokkan dengan database ----------
// Akun yang dihapus, di-reset passwordnya, atau KK-nya diarsipkan langsung kehilangan akses.
exports.muatAkun = async (req, res, next) => {
  const s = req.session.user;
  if (!s) return next();
  try {
    const [[u]] = await db.query(`SELECT u.id, u.username, u.nama, u.role, u.kk_id, u.versi_sesi, u.wajib_ganti_password, k.status AS status_kk
      FROM users u LEFT JOIN kartu_keluarga k ON k.id = u.kk_id WHERE u.id = ?`, [s.id]);
    if (!u || u.versi_sesi !== s.versi_sesi || (u.role === 'warga' && u.status_kk === 'Arsip')) {
      delete req.session.user;
      req.session.flash = { type: 'warning', msg: 'Sesi Anda sudah berakhir. Silakan masuk kembali.' };
      return next();
    }
    req.session.user = { id: u.id, username: u.username, nama: u.nama, role: u.role, kk_id: u.kk_id, versi_sesi: u.versi_sesi };
    req.wajibGantiPassword = !!u.wajib_ganti_password;
    next();
  } catch (e) { next(e); }
};

// Password awal / hasil reset harus diganti sebelum memakai menu lain
exports.paksaGantiPassword = (req, res, next) => {
  if (!req.session.user || !req.wajibGantiPassword || ['/ganti-password', '/logout', '/logo'].includes(req.path)) return next();
  res.redirect('/ganti-password');
};

// SESSION_SECRET bawaan/contoh membuat cookie sesi & password SMTP tidak aman
const CONTOH = ['rahasia-rt', 'isi-dengan-kata-acak-panjang', 'ganti-dengan-kata-acak-yang-panjang'];
exports.rahasiaLemah = (s) => !s || s.length < 32 || CONTOH.includes(s) || /^(ganti|isi)[- ]/i.test(s);
