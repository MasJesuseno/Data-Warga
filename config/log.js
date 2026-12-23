// Log aktivitas: siapa mengubah apa, kapan, beserta nilai sebelum & sesudah. Hanya ditambah, tidak ada menu untuk mengubahnya.
const db = require('./db');

// Tidak pernah dicatat: rahasia & kolom otomatis
const ABAIKAN = ['id', 'password_hash', 'smtp_pass', 'versi_sesi', 'created_at', 'updated_at', 'dicatat_oleh', 'diajukan_oleh', 'diproses_oleh'];

const rapikan = (kolom, v) => {
  if (v === null || v === undefined || v === '') return null;
  return kolom === 'jumlah' ? String(Number(v)) : String(v);
};

// Daftar kolom yang berbeda antara data lama & baru. Hanya kolom yang ada di `baru` yang dibandingkan (bila ada).
function beda(lama, baru) {
  return Object.keys(baru || lama || {}).filter((k) => !ABAIKAN.includes(k))
    .map((k) => ({ kolom: k, lama: rapikan(k, lama?.[k]), baru: rapikan(k, baru?.[k]) }))
    .filter((x) => x.lama !== x.baru);
}

/**
 * catat(req, { aksi, objek, id, ringkasan, lama, baru }, conn)
 * Dengan `conn` (di dalam transaksi) kegagalan mencatat ikut membatalkan perubahan; tanpa `conn` hanya dilaporkan di konsol.
 */
async function catat(req, { aksi, objek, id = null, ringkasan, lama, baru }, conn = null) {
  const rincian = lama || baru ? beda(lama, baru) : [];
  if (lama && baru && !rincian.length) return; // disimpan tanpa perubahan
  const u = req.session.user || {};
  try {
    await (conn || db).query('INSERT INTO log_aktivitas SET ?', [{
      user_id: u.id || null, pelaku: u.nama || '-', peran: u.role || null, aksi, objek, objek_id: id || null,
      ringkasan: String(ringkasan).slice(0, 255), rincian: rincian.length ? JSON.stringify(rincian) : null,
    }]);
  } catch (e) {
    if (conn) throw e;
    console.error('[log aktivitas]', e.message);
  }
}

module.exports = { catat, beda };
