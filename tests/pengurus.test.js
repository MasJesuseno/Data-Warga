// Tes peran pengurus, mutasi & kepala keluarga, dan log aktivitas
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Klien, nik, q, satu, buatKK, buatWarga } = require('./bantu')('_pengurus', 3989, siapkanAkun);

const ketua = new Klien(), sekre = new Klien(), benda = new Klien();
async function siapkanAkun() {
  await ketua.masuk('admin', 'admin123');
  await ketua.minta('/ganti-password', { lama: 'admin123', baru: 'rahasia-baru', konfirmasi: 'rahasia-baru' });
  for (const [k, role] of [[sekre, 'sekretaris'], [benda, 'bendahara']]) {
    await ketua.minta('/users/tambah', { username: role, nama: `Si ${role}`, role, password: 'awal-12345' });
    await k.masuk(role, 'awal-12345');
    await k.minta('/ganti-password', { lama: 'awal-12345', baru: 'baru-12345', konfirmasi: 'baru-12345' });
  }
}
const logTerakhir = async (objek) => { const r = await satu('SELECT * FROM log_aktivitas WHERE objek = ? ORDER BY id DESC LIMIT 1', [objek]); return r && { ...r, rincian: JSON.parse(r.rincian || '[]') }; };
const status = async (id) => (await satu('SELECT status FROM warga WHERE id = ?', [id])).status;
const hub = async (id) => (await satu('SELECT hubungan_keluarga h FROM warga WHERE id = ?', [id])).h;
const namaKepala = async (kk) => (await satu('SELECT kepala_keluarga n FROM kartu_keluarga WHERE id = ?', [kk])).n;
const kepala = { hubungan_keluarga: 'Kepala Keluarga' }, istri = { hubungan_keluarga: 'Istri' };

test('tiap peran hanya bisa membuka bidangnya', async () => {
  const kk = await buatKK(1); await buatWarga(kk, 2, kepala); await buatWarga(kk, 3);
  const umum = ['/dashboard', '/laporan', '/ganti-password'];
  const penduduk = ['/kk', `/kk/${kk}`, '/warga', '/mutasi', '/mutasi/keluar', '/surat', '/surat/buat', '/laporan/export/warga.xlsx', '/laporan/export/mutasi.xlsx', '/laporan/export/rekap.pdf'];
  const uang = ['/iuran', '/iuran/bayar', '/kas', '/kas/tambah', '/laporan/export/iuran.xlsx', '/laporan/export/kas.xlsx', '/laporan/export/kas.pdf'];
  const sistem = ['/users', '/users/tambah', '/pengaturan', '/pengaturan/email', '/pengaturan/ttd', '/log'];
  const cek = async (k, nama, daftar, harap) => { for (const j of daftar) { const s = (await k.minta(j)).status; assert.ok(harap === 403 ? s === 403 : s !== 403 && s < 500, `${nama} ${j} → ${s}`); } };
  for (const [k, nama, p, u, s] of [[ketua, 'ketua', 200, 200, 200], [sekre, 'sekretaris', 200, 403, 403], [benda, 'bendahara', 403, 200, 403]]) {
    await cek(k, nama, umum, 200); await cek(k, nama, penduduk, p); await cek(k, nama, uang, u); await cek(k, nama, sistem, s);
  }
  assert.equal((await sekre.minta('/kas/tambah', { tanggal: '2026-01-01', jenis: 'Masuk', kategori: 'X', jumlah: 1 })).status, 403);
  assert.equal((await benda.minta(`/kk/${kk}/arsip`, { a: 1 })).status, 403);
  assert.equal((await benda.minta(`/portal?kk_id=${kk}`)).ke, '/dashboard');
});

test('halaman hanya menampilkan tautan yang boleh dibuka', async () => {
  await buatKK(20);
  const b = (await benda.minta('/dashboard')).teks + (await benda.minta('/iuran')).teks + (await benda.minta('/laporan')).teks;
  assert.doesNotMatch(b, /href="\/(kk|warga|mutasi|surat|users|pengaturan|log)/);
  assert.match(b, /Bendahara/);
  const kk = (await satu('SELECT id FROM kartu_keluarga LIMIT 1')).id;
  const s = (await sekre.minta('/dashboard')).teks + (await sekre.minta(`/kk/${kk}`)).teks + (await sekre.minta('/laporan')).teks;
  assert.doesNotMatch(s, /href="\/(iuran|kas|users|pengaturan|log)/);
});

test('pintasan Portal Warga: pratinjau keluarga hanya-lihat', async () => {
  const kk = await buatKK(25); const w = await buatWarga(kk, 26, { ...kepala, nama: 'Pak Pratinjau' });
  for (const k of [ketua, sekre]) {
    assert.match((await k.minta('/dashboard')).teks, /href="\/portal"/);
    const kosong = await k.minta('/portal');
    assert.equal(kosong.status, 200); assert.doesNotMatch(kosong.teks, /Status Iuran/);
    const r = await k.minta(`/portal?kk_id=${kk}&tahun=2025`);
    assert.equal(r.status, 200); assert.match(r.teks, /Pak Pratinjau/); assert.match(r.teks, /Status Iuran Tahun 2025/);
    assert.ok(r.teks.includes(`kk_id=${kk}&amp;tahun=2024`) || r.teks.includes(`kk_id=${kk}&tahun=2024`));
    assert.doesNotMatch(r.teks, /\/portal\/anggota/);
  }
  assert.doesNotMatch((await benda.minta('/dashboard')).teks, /href="\/portal"/);
  assert.equal((await ketua.minta(`/portal/anggota/${w}/edit`, { no_hp: '081' })).ke, '/dashboard');
  assert.equal((await satu('SELECT no_hp FROM warga WHERE id = ?', [w])).no_hp, null);
  // Warga tidak bisa melihat keluarga lain lewat kk_id
  const kk2 = await buatKK(27); await buatWarga(kk2, 28, { nama: 'Bu Tetangga' });
  await ketua.minta('/users/tambah', { username: 'warga27', nama: 'W', role: 'warga', kk_id: kk2, password: 'awal-12345' });
  const warga = new Klien(); await warga.masuk('warga27', 'awal-12345');
  await warga.minta('/ganti-password', { lama: 'awal-12345', baru: 'baru-12345', konfirmasi: 'baru-12345' });
  const p = await warga.minta(`/portal?kk_id=${kk}`);
  assert.match(p.teks, /Bu Tetangga/); assert.doesNotMatch(p.teks, /Pak Pratinjau/); assert.match(p.teks, /\/portal\/anggota/);
});

test('ketua bisa mengubah peran pengurus lain, tetapi bukan dirinya atau warga', async () => {
  const id = async (u) => (await satu('SELECT id FROM users WHERE username = ?', [u])).id;
  const peran = async (u) => (await satu('SELECT role FROM users WHERE username = ?', [u])).role;
  await ketua.minta(`/users/${await id('bendahara')}/peran`, { role: 'sekretaris' });
  assert.equal((await benda.minta('/kas')).status, 403, 'berlaku langsung tanpa login ulang');
  assert.equal((await benda.minta('/kk')).status, 200);
  await ketua.minta(`/users/${await id('bendahara')}/peran`, { role: 'bendahara' });
  await ketua.minta(`/users/${await id('admin')}/peran`, { role: 'bendahara' });
  assert.equal(await peran('admin'), 'admin');
  const kk = await buatKK(30);
  await ketua.minta('/users/tambah', { username: 'wargaku', nama: 'W', role: 'warga', kk_id: kk, password: 'awal-12345' });
  await ketua.minta(`/users/${await id('wargaku')}/peran`, { role: 'admin' });
  assert.equal(await peran('wargaku'), 'warga');
  assert.equal((await sekre.minta(`/users/${await id('sekretaris')}/peran`, { role: 'admin' })).status, 403);
});

test('mutasi kepala keluarga: wajib pengganti, dan pulih saat catatan dihapus', async () => {
  const kk = await buatKK(40); const a = await buatWarga(kk, 41, { ...kepala, nama: 'Pak Lama' }); const b = await buatWarga(kk, 42, { ...istri, nama: 'Bu Baru' });
  const asing = await buatWarga(await buatKK(45), 46);
  await q("UPDATE kartu_keluarga SET kepala_keluarga = 'Pak Lama' WHERE id = ?", [kk]);
  const isi = { warga_id: a, jenis: 'Meninggal', tanggal: '2026-03-01' };
  await sekre.minta('/mutasi/keluar', isi);
  await sekre.minta('/mutasi/keluar', { ...isi, kepala_baru: asing });
  await sekre.minta('/mutasi/keluar', { ...isi, kepala_baru: a });
  assert.equal(await status(a), 'Aktif');
  assert.equal(await hub(asing), 'Anak');
  await sekre.minta('/mutasi/keluar', { ...isi, kepala_baru: b });
  assert.deepEqual([await status(a), await hub(b), await namaKepala(kk)], ['Meninggal', 'Kepala Keluarga', 'Bu Baru']);
  const m = await satu('SELECT id FROM mutasi WHERE warga_id = ?', [a]);
  await sekre.minta(`/mutasi/${m.id}/hapus`, { a: 1 });
  assert.deepEqual([await status(a), await hub(a), await hub(b), await namaKepala(kk)], ['Aktif', 'Kepala Keluarga', 'Istri', 'Pak Lama']);
});

test('hapus mutasi: hanya yang terakhir memulihkan status, KK arsip ditolak', async () => {
  const kk = await buatKK(50); const w = await buatWarga(kk, 51, kepala);
  const r = await sekre.minta('/mutasi/keluar', { warga_id: w, jenis: 'Pindah Keluar', tanggal: '2026-03-01' });
  assert.equal(r.ke, `/kk/${kk}`);
  assert.match((await sekre.minta(r.ke)).teks, /tidak punya anggota aktif lagi/);
  const m1 = (await satu('SELECT id FROM mutasi WHERE warga_id = ?', [w])).id;
  await sekre.minta(`/kk/${kk}/arsip`, { a: 1 });
  await sekre.minta(`/mutasi/${m1}/hapus`, { a: 1 });
  assert.ok(await satu('SELECT id FROM mutasi WHERE id = ?', [m1]), 'KK arsip: catatan tidak boleh terhapus');
  await sekre.minta(`/kk/${kk}/pulihkan`, { a: 1 });
  await q("UPDATE warga SET status = 'Aktif' WHERE id = ?", [w]);
  await sekre.minta('/mutasi/keluar', { warga_id: w, jenis: 'Pindah Keluar', tanggal: '2026-04-01' });
  await sekre.minta(`/mutasi/${m1}/hapus`, { a: 1 });
  assert.equal(await status(w), 'Pindah', 'catatan lama tidak mengubah status');
  await sekre.minta(`/mutasi/${(await satu('SELECT id FROM mutasi WHERE warga_id = ?', [w])).id}/hapus`, { a: 1 });
  assert.equal(await status(w), 'Aktif');
  await sekre.minta('/mutasi/masuk', { jenis: 'Lahir', tanggal: '2026-05-01', kk_id: kk, nik: nik(55), nama: 'Bayi', jenis_kelamin: 'P' });
  const bayi = await satu('SELECT id FROM warga WHERE nik = ?', [nik(55)]);
  await sekre.minta(`/mutasi/${(await satu('SELECT id FROM mutasi WHERE warga_id = ?', [bayi.id])).id}/hapus`, { a: 1 });
  assert.equal(await status(bayi.id), 'Aktif');
});

test('ganti kepala keluarga & nama kepala ikut berubah', async () => {
  const kk = await buatKK(60); const a = await buatWarga(kk, 61, { ...kepala, nama: 'Kepala 60' }); const b = await buatWarga(kk, 62, { ...istri, nama: 'Ibu' });
  await sekre.minta(`/kk/${kk}/kepala`, { warga_id: b, hubungan_lama: 'Suami' });
  assert.deepEqual([await hub(a), await hub(b), await namaKepala(kk)], ['Suami', 'Kepala Keluarga', 'Ibu']);
  await sekre.minta(`/warga/${b}/edit`, { nik: nik(62), nama: 'Ibu Siti', jenis_kelamin: 'P', kk_id: kk, hubungan_keluarga: 'Kepala Keluarga', status: 'Aktif' });
  assert.equal(await namaKepala(kk), 'Ibu Siti');
  assert.ok((await logTerakhir('Warga')).rincian.some((x) => x.kolom === 'nama' && x.lama === 'Ibu' && x.baru === 'Ibu Siti'));
});

test('log: mencatat pelaku & perubahan, tanpa rahasia, hanya untuk ketua', async () => {
  await benda.minta('/kas/tambah', { tanggal: '2026-01-10', jenis: 'Keluar', kategori: 'Kebersihan', keterangan: 'Sapu', jumlah: 50000 });
  const id = (await satu('SELECT MAX(id) id FROM kas')).id;
  let l = await logTerakhir('Kas');
  assert.deepEqual([l.pelaku, l.peran, l.aksi], ['Si bendahara', 'bendahara', 'Tambah']);
  const sama = { tanggal: '2026-01-10', jenis: 'Keluar', kategori: 'Kebersihan', keterangan: 'Sapu', jumlah: '50000' };
  await benda.minta(`/kas/${id}/edit`, sama);
  assert.equal((await logTerakhir('Kas')).id, l.id, 'simpan tanpa perubahan tidak dicatat');
  await benda.minta(`/kas/${id}/edit`, { ...sama, jumlah: '75000' });
  l = await logTerakhir('Kas');
  assert.deepEqual(l.rincian, [{ kolom: 'jumlah', lama: '50000', baru: '75000' }]);
  await benda.minta(`/kas/${id}/hapus`, { a: 1 });
  assert.equal((await logTerakhir('Kas')).aksi, 'Hapus');

  const kk = await buatKK(70);
  await benda.minta('/iuran/bayar', { kk_id: kk, tahun: 2026, bulan: 3, jumlah: 20000, tanggal_bayar: '2026-03-05' });
  assert.match((await logTerakhir('Iuran')).ringkasan, /Kepala 70 2026: Maret/);
  await benda.minta(`/iuran/${(await satu('SELECT id FROM iuran WHERE kk_id = ?', [kk])).id}/hapus`, { a: 1 });
  assert.match((await logTerakhir('Iuran')).ringkasan, /dibatalkan/);

  await ketua.minta('/pengaturan/email', { aksi: 'simpan', smtp_host: 'smtp.contoh.com', smtp_port: 587, smtp_from_email: 'a@contoh.com', smtp_pass: 'RahasiaSMTP99' });
  await benda.minta('/laporan/export/kas.xlsx');
  assert.match((await logTerakhir('Laporan')).ringkasan, /kas\.xlsx/);
  const semua = JSON.stringify((await q('SELECT * FROM log_aktivitas'))[0]);
  assert.match(semua, /Password SMTP diganti/);
  assert.doesNotMatch(semua, /RahasiaSMTP99|enc:v1|\$2[aby]\$|awal-12345|baru-12345/);

  await q("INSERT INTO log_aktivitas (pelaku, aksi, objek, ringkasan) VALUES ('<script>x', 'Ubah', 'KK', 'uji')");
  const hal = await ketua.minta('/log');
  assert.equal(hal.status, 200);
  assert.doesNotMatch(hal.teks, /<script>x/);
  assert.match((await ketua.minta('/log?objek=Kas&q=bendahara&dari=2026-01-01&halaman=99')).teks, /Rincian/);
});

test('siklus surat oleh sekretaris tercatat', async () => {
  const w = await buatWarga(await buatKK(80), 81);
  const isi = { warga_id: w, alamat_ktp: 'Jl. Merdeka No. 5 Bogor', keperluan: 'Uji' };
  const s = (await sekre.minta('/surat/buat', isi)).ke;
  await sekre.minta(`${s}/perbarui`, { ...isi, keperluan: 'Sekolah' });
  await sekre.minta(`${s}/setujui`, { a: 1 });
  await sekre.minta(`${s}/batalkan`, { catatan: 'Salah' });
  const s2 = (await sekre.minta('/surat/buat', isi)).ke;
  await sekre.minta(`${s2}/tolak`, { catatan: 'Kurang' });
  await sekre.minta(`${s2}/hapus`, { a: 1 });
  const [r] = await q("SELECT aksi FROM log_aktivitas WHERE objek = 'Surat' ORDER BY id");
  assert.deepEqual(r.map((x) => x.aksi), ['Tambah', 'Ubah', 'Setujui', 'Batalkan', 'Tambah', 'Tolak', 'Hapus']);
});

test('edit akun portal dari halaman Edit Data Warga', async () => {
  const kk = await buatKK(90); const w = await buatWarga(kk, 91, kepala); const lain = await buatWarga(await buatKK(95), 96);
  assert.match((await ketua.minta(`/warga/${w}/edit`)).teks, /belum punya akun portal/);
  await ketua.minta('/users/tambah', { username: 'portal90', nama: 'Portal', role: 'warga', kk_id: kk, password: 'awal-12345' });
  const akun = () => satu("SELECT * FROM users WHERE kk_id = ? AND role = 'warga'", [kk]);
  const a = await akun(); const url = `/warga/${w}/akun/${a.id}`;
  const warga = new Klien();
  await warga.masuk('portal90', 'awal-12345');
  await warga.minta('/ganti-password', { lama: 'awal-12345', baru: 'milik-warga', konfirmasi: 'milik-warga' });
  assert.match((await ketua.minta(`/warga/${w}/edit`)).teks, /value="portal90"/);

  // Tanpa password: sesi & password warga tetap
  const isi = { username: 'keluarga90', nama: 'Keluarga 90', email: 'k90@contoh.com', password: '' };
  assert.equal((await ketua.minta(url, isi)).ke, `/warga/${w}/edit`);
  let b = await akun();
  assert.deepEqual([b.username, b.nama, b.email, b.wajib_ganti_password], ['keluarga90', 'Keluarga 90', 'k90@contoh.com', 0]);
  assert.equal((await warga.minta('/portal')).status, 200);

  // Isian salah ditolak, ketikan tidak hilang
  for (const [ubah, pesan] of [[{ username: 'ADMIN' }, /sudah dipakai/], [{ username: 'a b' }, /Username 3-50/], [{ nama: ' ' }, /Nama akun wajib/], [{ email: 'salah' }, /email akun tidak valid/], [{ password: 'pendek' }, /minimal 8/]]) {
    const r = await ketua.minta(url, { ...isi, nama: 'Ketikan', ...ubah });
    assert.equal(r.status, 200); assert.match(r.teks, pesan);
    if (!ubah.nama) assert.match(r.teks, /value="Ketikan"/);
  }
  assert.deepEqual(await akun(), b);

  // Ganti password: sesi lama putus, wajib ganti saat masuk
  await ketua.minta(url, { ...isi, password: 'reset-12345' });
  assert.equal((await warga.minta('/portal')).ke, '/login');
  await warga.masuk('keluarga90', 'reset-12345');
  assert.equal((await warga.minta('/portal')).ke, '/ganti-password');
  assert.doesNotMatch(JSON.stringify((await q('SELECT * FROM log_aktivitas'))[0]), /reset-12345/);

  // Sekretaris tetap bisa mengedit warga, tetapi tidak akunnya; akun keluarga lain / pengurus tidak bisa disentuh
  const s = await sekre.minta(`/warga/${w}/edit`);
  assert.equal(s.status, 200); assert.doesNotMatch(s.teks, /akun-portal|keluarga90/);
  assert.equal((await sekre.minta(url, isi)).status, 403);
  b = await akun();
  await ketua.minta(`/warga/${lain}/akun/${a.id}`, { ...isi, username: 'dibajak' });
  const adm = await satu("SELECT * FROM users WHERE username = 'admin'");
  await ketua.minta(`/warga/${w}/akun/${adm.id}`, { ...isi, username: 'dibajak' });
  assert.deepEqual(await akun(), b);
  assert.equal((await satu('SELECT username FROM users WHERE id = ?', [adm.id])).username, 'admin');
  const err = await ketua.minta(`/warga/${w}/edit`, { nik: '1', nama: 'X', kk_id: kk });
  assert.equal(err.status, 200); assert.match(err.teks, /NIK harus 16 digit/); assert.match(err.teks, /akun-portal/);
});
