const router = require('express').Router();
const db = require('../config/db');
const { wrap } = require('../middleware/auth');

// Statistik warga dipakai juga oleh halaman laporan
async function getStatistik() {
  const [[ringkas]] = await db.query(`
    SELECT
      (SELECT COUNT(*) FROM kartu_keluarga WHERE status = 'Aktif') AS total_kk,
      COUNT(*) AS total_warga,
      SUM(jenis_kelamin = 'L') AS laki,
      SUM(jenis_kelamin = 'P') AS perempuan
    FROM warga WHERE status = 'Aktif'`);

  const [usia] = await db.query(`
    SELECT kelompok, COUNT(*) AS jumlah FROM (
      SELECT CASE
        WHEN TIMESTAMPDIFF(YEAR, tanggal_lahir, CURDATE()) < 5 THEN '0-4 (Balita)'
        WHEN TIMESTAMPDIFF(YEAR, tanggal_lahir, CURDATE()) < 13 THEN '5-12 (Anak)'
        WHEN TIMESTAMPDIFF(YEAR, tanggal_lahir, CURDATE()) < 18 THEN '13-17 (Remaja)'
        WHEN TIMESTAMPDIFF(YEAR, tanggal_lahir, CURDATE()) < 60 THEN '18-59 (Dewasa)'
        WHEN tanggal_lahir IS NULL THEN 'Tidak diketahui'
        ELSE '60+ (Lansia)' END AS kelompok,
      CASE
        WHEN tanggal_lahir IS NULL THEN 9
        WHEN TIMESTAMPDIFF(YEAR, tanggal_lahir, CURDATE()) < 5 THEN 1
        WHEN TIMESTAMPDIFF(YEAR, tanggal_lahir, CURDATE()) < 13 THEN 2
        WHEN TIMESTAMPDIFF(YEAR, tanggal_lahir, CURDATE()) < 18 THEN 3
        WHEN TIMESTAMPDIFF(YEAR, tanggal_lahir, CURDATE()) < 60 THEN 4
        ELSE 5 END AS urut
      FROM warga WHERE status = 'Aktif') t
    GROUP BY kelompok, urut ORDER BY urut`);

  const [agama] = await db.query("SELECT agama AS label, COUNT(*) AS jumlah FROM warga WHERE status='Aktif' GROUP BY agama ORDER BY jumlah DESC");
  const [pekerjaan] = await db.query(`SELECT COALESCE(NULLIF(pekerjaan,''),'Tidak diisi') AS label, COUNT(*) AS jumlah
    FROM warga WHERE status='Aktif' GROUP BY label ORDER BY jumlah DESC LIMIT 10`);
  const [pendidikan] = await db.query(`SELECT COALESCE(NULLIF(pendidikan,''),'Tidak diisi') AS label, COUNT(*) AS jumlah
    FROM warga WHERE status='Aktif' GROUP BY label ORDER BY jumlah DESC`);

  return { ringkas, usia, agama, pekerjaan, pendidikan };
}

router.get('/', wrap(async (req, res) => {
  const stat = await getStatistik();
  const [[kas]] = await db.query("SELECT COALESCE(SUM(CASE WHEN jenis='Masuk' THEN jumlah ELSE -jumlah END),0) AS saldo FROM kas");
  const now = new Date();
  const [[iuranBulanIni]] = await db.query(`
    SELECT COUNT(DISTINCT i.kk_id) AS lunas, (SELECT COUNT(*) FROM kartu_keluarga WHERE status = 'Aktif') AS total
    FROM iuran i JOIN kartu_keluarga k ON k.id = i.kk_id AND k.status = 'Aktif' WHERE i.bulan = ? AND i.tahun = ?`, [now.getMonth() + 1, now.getFullYear()]);
  const [mutasi] = await db.query('SELECT * FROM mutasi ORDER BY tanggal DESC, id DESC LIMIT 5');
  res.render('dashboard', { title: 'Dashboard', stat, saldo: kas.saldo, iuranBulanIni, mutasi, bulanIni: now.getMonth() + 1, tahunIni: now.getFullYear() });
}));

module.exports = router;
module.exports.getStatistik = getStatistik;
