// Mengisi data contoh (opsional). Jalankan: npm run db:seed
require('dotenv').config({ quiet: true });
const bcrypt = require('bcryptjs');
const db = require('../config/db');

(async () => {
  const [[{ n }]] = await db.query('SELECT COUNT(*) n FROM kartu_keluarga');
  if (n > 0) { console.log('• Data sudah ada, seed dilewati.'); return process.exit(0); }

  const keluarga = [
    { no_kk: '3201010101010001', kepala: 'Budi Santoso', alamat: 'Jl. Melati', no: '12', anggota: [
      ['3201011203800001', 'Budi Santoso', 'L', '1980-03-12', 'Kepala Keluarga', 'Kawin', 'Wiraswasta', 'S1'],
      ['3201014505830002', 'Siti Aminah', 'P', '1983-05-05', 'Istri', 'Kawin', 'Ibu Rumah Tangga', 'SMA'],
      ['3201011007100003', 'Rizki Santoso', 'L', '2010-07-10', 'Anak', 'Belum Kawin', 'Pelajar', 'SMP'],
    ]},
    { no_kk: '3201010101010002', kepala: 'Ahmad Fauzi', alamat: 'Jl. Melati', no: '14', anggota: [
      ['3201012001750004', 'Ahmad Fauzi', 'L', '1975-01-20', 'Kepala Keluarga', 'Kawin', 'PNS', 'S2'],
      ['3201016208780005', 'Dewi Lestari', 'P', '1978-08-22', 'Istri', 'Kawin', 'Guru', 'S1'],
      ['3201011502050006', 'Nabila Fauzi', 'P', '2005-02-15', 'Anak', 'Belum Kawin', 'Mahasiswa', 'SMA'],
      ['3201010309500007', 'Hasan Basri', 'L', '1950-09-03', 'Orang Tua', 'Cerai Mati', 'Pensiunan', 'SMA'],
    ]},
    { no_kk: '3201010101010003', kepala: 'Rina Wati', alamat: 'Jl. Mawar', no: '3', anggota: [
      ['3201015111900008', 'Rina Wati', 'P', '1990-11-11', 'Kepala Keluarga', 'Cerai Hidup', 'Karyawan Swasta', 'D3'],
      ['3201010404180009', 'Kevin Pratama', 'L', '2018-04-04', 'Anak', 'Belum Kawin', 'Belum Bekerja', 'TK'],
    ]},
  ];

  const tahun = new Date().getFullYear();
  for (const k of keluarga) {
    const [r] = await db.query(
      `INSERT INTO kartu_keluarga (no_kk, kepala_keluarga, alamat, no_rumah, rt, rw, kelurahan, kecamatan, kota)
       VALUES (?, ?, ?, ?, '001', '005', 'Sukamaju', 'Cibinong', 'Kab. Bogor')`,
      [k.no_kk, k.kepala, k.alamat, k.no]);
    for (const a of k.anggota) {
      await db.query(
        `INSERT INTO warga (kk_id, nik, nama, jenis_kelamin, tempat_lahir, tanggal_lahir, hubungan_keluarga, status_perkawinan, pekerjaan, pendidikan)
         VALUES (?, ?, ?, ?, 'Bogor', ?, ?, ?, ?, ?)`, [r.insertId, ...a]);
    }
    for (let b = 1; b <= 3; b++) {
      const [i] = await db.query(
        'INSERT INTO iuran (kk_id, bulan, tahun, jumlah, tanggal_bayar) VALUES (?, ?, ?, ?, ?)',
        [r.insertId, b, tahun, 20000, `${tahun}-0${b}-05`]);
      await db.query(
        "INSERT INTO kas (tanggal, jenis, kategori, keterangan, jumlah, iuran_id) VALUES (?, 'Masuk', 'Iuran Warga', ?, ?, ?)",
        [`${tahun}-0${b}-05`, `Iuran ${b}/${tahun} - ${k.kepala}`, 20000, i.insertId]);
    }
  }
  await db.query("INSERT INTO kas (tanggal, jenis, kategori, keterangan, jumlah) VALUES (?, 'Keluar', 'Kebersihan', 'Beli tempat sampah', 75000)", [`${tahun}-02-10`]);

  // Akun warga contoh untuk KK pertama
  const hash = await bcrypt.hash('warga123', 10);
  await db.query("INSERT INTO users (username, password_hash, nama, role, kk_id, wajib_ganti_password) VALUES ('budi', ?, 'Budi Santoso', 'warga', 1, 1)", [hash]);

  console.log('✔ Data contoh ditambahkan. Akun warga contoh → username: budi | password: warga123');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
