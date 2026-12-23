const router = require('express').Router();
const db = require('../config/db');
const { wrap } = require('../middleware/auth');
const { pickWarga, validNik, today, validEmail } = require('../config/helpers');
const { catat } = require('../config/log');
const { daftarKK, kkAktif, jadikanKepala } = require('../config/kk');

const STATUS_KELUAR = { Meninggal: 'Meninggal', 'Pindah Keluar': 'Pindah' };

router.get('/', wrap(async (req, res) => {
  const jenis = req.query.jenis || '';
  const tahun = req.query.tahun || '';
  const [rows] = await db.query(`
    SELECT m.*, u.nama AS petugas FROM mutasi m LEFT JOIN users u ON u.id = m.dicatat_oleh
    WHERE (? = '' OR m.jenis = ?) AND (? = '' OR YEAR(m.tanggal) = ?)
    ORDER BY m.tanggal DESC, m.id DESC`, [jenis, jenis, tahun, tahun]);
  res.render('mutasi/index', { title: 'Mutasi Warga', rows, jenis, tahun });
}));

// ---- Warga masuk: Lahir / Pindah Masuk (menambah warga baru) ----
router.get('/masuk', wrap(async (req, res) => {
  const kkList = await daftarKK();
  res.render('mutasi/masuk', { title: 'Mutasi Masuk (Lahir / Pindah Masuk)', kkList, w: { jenis: req.query.jenis || 'Lahir', tanggal: today(), agama: 'Islam', kewarganegaraan: 'WNI' } });
}));

router.post('/masuk', wrap(async (req, res) => {
  const { jenis, tanggal, asal_tujuan, keterangan, kk_id } = req.body;
  const data = { ...pickWarga(req.body), kk_id };
  if (jenis === 'Lahir') { data.tanggal_lahir = data.tanggal_lahir || tanggal; data.hubungan_keluarga = data.hubungan_keluarga || 'Anak'; }

  let error = null;
  if (!['Lahir', 'Pindah Masuk'].includes(jenis)) error = 'Jenis mutasi tidak valid.';
  else if (!kk_id) error = 'Pilih Kartu Keluarga tujuan.';
  else if (!validNik(data.nik)) error = 'NIK harus 16 digit angka.';
  else if (!data.nama || !data.jenis_kelamin || !tanggal) error = 'Nama, jenis kelamin, dan tanggal wajib diisi.';
  else if (data.email && !validEmail(data.email)) error = 'Alamat email tidak valid.';
  else if (!(await kkAktif(kk_id))) error = 'Kartu Keluarga tidak ditemukan atau sudah diarsipkan.';
  if (error) {
    const kkList = await daftarKK();
    return res.render('mutasi/masuk', { title: 'Mutasi Masuk (Lahir / Pindah Masuk)', kkList, w: { ...req.body, ...data }, error });
  }

  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const [r] = await conn.query('INSERT INTO warga SET ?', [data]);
    await conn.query('INSERT INTO mutasi SET ?', [{
      warga_id: r.insertId, nik: data.nik, nama: data.nama, jenis, tanggal,
      asal_tujuan: asal_tujuan || null, keterangan: keterangan || null, dicatat_oleh: req.session.user.id,
    }]);
    await catat(req, { aksi: 'Tambah', objek: 'Mutasi', id: r.insertId, ringkasan: `${jenis}: ${data.nama} (NIK ${data.nik})`, baru: data }, conn);
    await conn.commit();
  } catch (e) { await conn.rollback(); throw e; } finally { conn.release(); }

  req.flash('success', `Mutasi ${jenis}: ${data.nama} berhasil dicatat.`);
  res.redirect('/mutasi');
}));

// ---- Warga keluar: Meninggal / Pindah Keluar (mengubah status warga) ----
router.get('/keluar', wrap(async (req, res) => {
  const [wargaList] = await db.query(`SELECT w.id, w.nik, w.nama, w.kk_id, w.hubungan_keluarga, k.no_kk FROM warga w JOIN kartu_keluarga k ON k.id = w.kk_id
    WHERE w.status = 'Aktif' ORDER BY w.nama`);
  res.render('mutasi/keluar', { title: 'Mutasi Keluar (Meninggal / Pindah Keluar)', wargaList, m: { jenis: req.query.jenis || 'Pindah Keluar', tanggal: today(), warga_id: req.query.warga_id } });
}));

router.post('/keluar', wrap(async (req, res) => {
  const { jenis, tanggal, asal_tujuan, keterangan, warga_id, kepala_baru } = req.body;
  const ulang = (pesan) => { req.flash('danger', pesan); res.redirect('/mutasi/keluar?' + new URLSearchParams({ warga_id: warga_id || '', jenis: jenis || '' })); };
  if (!['Meninggal', 'Pindah Keluar'].includes(jenis) || !tanggal) return ulang('Jenis mutasi dan tanggal wajib diisi.');

  const conn = await db.getConnection();
  let w, sisa;
  try {
    await conn.beginTransaction();
    [[w]] = await conn.query("SELECT * FROM warga WHERE id = ? AND status = 'Aktif' FOR UPDATE", [warga_id || 0]);
    if (!w) { await conn.rollback(); return ulang('Warga tidak ditemukan atau sudah tidak aktif.'); }
    [sisa] = await conn.query("SELECT id, nama, hubungan_keluarga FROM warga WHERE kk_id = ? AND id <> ? AND status = 'Aktif' FOR UPDATE", [w.kk_id, w.id]);

    // Kepala keluarga yang pergi harus diganti selama masih ada anggota lain
    let pengganti = null;
    if (w.hubungan_keluarga === 'Kepala Keluarga' && sisa.length && !sisa.some((s) => s.hubungan_keluarga === 'Kepala Keluarga')) {
      pengganti = sisa.find((s) => String(s.id) === String(kepala_baru));
      if (!pengganti) { await conn.rollback(); return ulang(`${w.nama} adalah kepala keluarga. Pilih penggantinya dari anggota yang tersisa.`); }
      await jadikanKepala(conn, w.kk_id, pengganti);
    }
    await conn.query('UPDATE warga SET status = ? WHERE id = ?', [STATUS_KELUAR[jenis], w.id]);
    const [r] = await conn.query('INSERT INTO mutasi SET ?', [{
      warga_id: w.id, nik: w.nik, nama: w.nama, jenis, tanggal,
      asal_tujuan: asal_tujuan || null, keterangan: keterangan || null, dicatat_oleh: req.session.user.id,
      kepala_baru_id: pengganti ? pengganti.id : null, hubungan_lama: pengganti ? pengganti.hubungan_keluarga : null,
    }]);
    await catat(req, { aksi: 'Tambah', objek: 'Mutasi', id: r.insertId, ringkasan: `${jenis}: ${w.nama} (NIK ${w.nik})${pengganti ? `; kepala keluarga baru: ${pengganti.nama}` : ''}` }, conn);
    await conn.commit();
  } catch (e) { await conn.rollback(); throw e; } finally { conn.release(); }

  if (!sisa.length) {
    req.flash('warning', `Mutasi ${jenis}: ${w.nama} dicatat. KK ini tidak punya anggota aktif lagi; klik Arsipkan agar tidak terus ditagih iuran.`);
    return res.redirect(`/kk/${w.kk_id}`);
  }
  req.flash('success', `Mutasi ${jenis}: ${w.nama} berhasil dicatat.`);
  res.redirect('/mutasi');
}));

// Hapus catatan mutasi. Untuk Meninggal/Pindah Keluar yang terakhir, status warga (dan kepala keluarga) dikembalikan.
router.post('/:id/hapus', wrap(async (req, res) => {
  const conn = await db.getConnection();
  let pesan = ['success', 'Catatan mutasi dihapus.'];
  try {
    await conn.beginTransaction();
    const [[m]] = await conn.query('SELECT * FROM mutasi WHERE id = ? FOR UPDATE', [req.params.id]);
    if (!m) { await conn.rollback(); return res.redirect('/mutasi'); }
    const [[w]] = await conn.query('SELECT w.id, w.nama, w.status, w.kk_id, k.status AS status_kk FROM warga w JOIN kartu_keluarga k ON k.id = w.kk_id WHERE w.id = ? FOR UPDATE', [m.warga_id || 0]);
    const [[{ n }]] = await conn.query('SELECT COUNT(*) n FROM mutasi WHERE warga_id = ? AND id > ?', [m.warga_id || 0, m.id]);
    let pulih = false;
    if (w && !n && STATUS_KELUAR[m.jenis] && w.status === STATUS_KELUAR[m.jenis]) {
      if (w.status_kk === 'Arsip') {
        await conn.rollback();
        req.flash('danger', 'KK warga ini sudah diarsipkan. Aktifkan dulu KK-nya, lalu hapus catatan mutasi ini.');
        return res.redirect(`/kk/${w.kk_id}`);
      }
      pulih = true;
      await conn.query("UPDATE warga SET status = 'Aktif' WHERE id = ?", [w.id]);
      pesan = ['success', `Catatan mutasi dihapus dan ${w.nama} kembali berstatus Aktif.`];
      if (m.kepala_baru_id) {
        const [u] = await conn.query("UPDATE warga SET hubungan_keluarga = ? WHERE id = ? AND kk_id = ? AND hubungan_keluarga = 'Kepala Keluarga'", [m.hubungan_lama, m.kepala_baru_id, w.kk_id]);
        if (u.affectedRows) await jadikanKepala(conn, w.kk_id, w);
      }
      const [[{ kepala }]] = await conn.query("SELECT COUNT(*) kepala FROM warga WHERE kk_id = ? AND status = 'Aktif' AND hubungan_keluarga = 'Kepala Keluarga'", [w.kk_id]);
      if (kepala > 1) pesan = ['warning', `${pesan[1]} KK ini sekarang punya ${kepala} kepala keluarga; perbaiki lewat Ganti kepala keluarga di halaman KK.`];
    } else if (w && !STATUS_KELUAR[m.jenis]) {
      pesan = ['success', `Catatan mutasi dihapus. Data ${w.nama} tetap ada; hapus dari Data Warga bila memang salah input.`];
    } else if (w) {
      pesan = ['success', 'Catatan mutasi dihapus. Status warga tidak berubah.'];
    }
    await conn.query('DELETE FROM mutasi WHERE id = ?', [m.id]);
    await catat(req, { aksi: 'Hapus', objek: 'Mutasi', id: m.id, ringkasan: `${m.jenis}: ${m.nama} (NIK ${m.nik})${pulih ? '; status kembali Aktif' : ''}`, lama: m }, conn);
    await conn.commit();
  } catch (e) { await conn.rollback(); throw e; } finally { conn.release(); }
  req.flash(...pesan);
  res.redirect('/mutasi');
}));

module.exports = router;
