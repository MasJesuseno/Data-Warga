// Bantuan bersama untuk Kartu Keluarga. KK berstatus 'Arsip' disembunyikan dari pilihan & tagihan, riwayatnya tetap ada.
const db = require('./db');

// Daftar KK untuk dropdown. `sertakanId`: KK yang tetap ditampilkan walau diarsipkan (mis. saat mengedit warga lama).
const daftarKK = async (sertakanId = null) => (await db.query(
  `SELECT id, no_kk, kepala_keluarga, alamat, no_rumah FROM kartu_keluarga
   WHERE status = 'Aktif' OR id = ? ORDER BY kepala_keluarga`, [sertakanId || 0]))[0];

const kkAktif = async (id) => {
  const [[k]] = await db.query("SELECT id, kepala_keluarga FROM kartu_keluarga WHERE id = ? AND status = 'Aktif'", [id || 0]);
  return k || null;
};

// KK untuk rekap iuran satu tahun: semua yang aktif + yang diarsipkan tetapi punya pembayaran di tahun itu,
// supaya total tahun lalu tidak berubah setelah sebuah KK diarsipkan.
const kkUntukIuran = async (tahun) => (await db.query(
  `SELECT id, no_kk, kepala_keluarga, alamat, no_rumah, status FROM kartu_keluarga k
   WHERE k.status = 'Aktif' OR EXISTS (SELECT 1 FROM iuran i WHERE i.kk_id = k.id AND i.tahun = ?)
   ORDER BY kepala_keluarga`, [tahun]))[0];

// Menjadikan seorang anggota sebagai kepala keluarga, sekaligus menyamakan nama di KK
async function jadikanKepala(conn, kkId, warga) {
  await conn.query("UPDATE warga SET hubungan_keluarga = 'Kepala Keluarga' WHERE id = ?", [warga.id]);
  await conn.query('UPDATE kartu_keluarga SET kepala_keluarga = ? WHERE id = ?', [warga.nama, kkId]);
}

module.exports = { jadikanKepala, daftarKK, kkAktif, kkUntukIuran };
