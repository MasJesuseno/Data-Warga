// Tes surat pengantar & impor Excel
const { test } = require('node:test');
const assert = require('node:assert/strict');
const ExcelJS = require('exceljs');
const { Klien, nik, q, satu, buatKK, buatWarga } = require('./bantu')('_surat', 3991, async () => {
  await admin.masuk('admin', 'admin123');
  await admin.minta('/ganti-password', { lama: 'admin123', baru: 'rahasia-baru', konfirmasi: 'rahasia-baru' });
});
const admin = new Klien();
const surat = async (ke) => satu('SELECT * FROM surat_domisili WHERE id = ?', [ke.split('/').pop()]);
const CONTOH = {
  domisili: { alamat_ktp: 'Jl. Merdeka No. 5 Bogor', keperluan: 'Sekolah' }, ktp: { x_ktp_alasan: 'KTP hilang' }, kk: { x_kk_alasan: 'KK baru' }, skck: { x_skck_untuk: 'melamar kerja' },
  nikah: { x_nikah_calon_nama: 'Ani', x_nikah_calon_alamat: 'Bogor', x_nikah_rencana: '2027-01-10' },
  kematian: { x_kematian_tanggal_meninggal: '2026-12-01', x_kematian_tempat_meninggal: 'Rumah', x_kematian_pelapor: 'Budi', x_kematian_hubungan_pelapor: 'Anak' },
  usaha: { x_usaha_nama_usaha: 'Warung A', x_usaha_bidang_usaha: 'Makanan', x_usaha_alamat_usaha: 'Jl. Uji 1' }, lainnya: { keperluan: 'Izin keramaian' },
};

test('semua jenis surat: dibuat, bernomor urut, tampil, dan jadi PDF', async () => {
  const w = await buatWarga(await buatKK(1), 2);
  let urut = 0;
  for (const [jenis, isi] of Object.entries(CONTOH)) {
    const ke = (await admin.minta('/surat/buat', { warga_id: w, jenis, langsung_setujui: 1, ...isi })).ke;
    assert.ok(ke, jenis);
    const s = await surat(ke);
    assert.deepEqual([s.jenis, s.status, s.nomor_urut], [jenis, 'Disetujui', ++urut]);
    assert.match(s.nomor_surat, jenis === 'domisili' ? /^\d{3}\/SKD\// : /^\d{3}\/SP\//);
    assert.equal((await admin.minta(ke)).status, 200);
    const pdf = await admin.minta(`${ke}/pdf`);
    assert.equal(Buffer.from(pdf.teks).subarray(0, 5).toString(), '%PDF-');
  }
  assert.equal((await admin.minta('/surat')).status, 200);
});

test('isian surat diperiksa sesuai jenis', async () => {
  const w = await buatWarga(await buatKK(10), 11);
  const jml = async () => (await satu('SELECT COUNT(*) n FROM surat_domisili')).n;
  const awal = await jml();
  for (const isi of [{ jenis: 'ktp' }, { jenis: 'ktp', x_ktp_alasan: 'Ngawur' }, { jenis: '__proto__' }, { jenis: 'domisili', keperluan: 'X' }, { jenis: 'lainnya' },
    { jenis: 'nikah', ...CONTOH.nikah, x_nikah_rencana: '2027-02-31' }]) {
    const r = await admin.minta('/surat/buat', { warga_id: w, ...isi });
    assert.equal(r.status, 200, JSON.stringify(isi));
  }
  assert.equal(await jml(), awal);
  const ke = (await admin.minta('/surat/buat', { warga_id: w, jenis: 'usaha', ...CONTOH.usaha })).ke;
  assert.match((await admin.minta(ke)).teks, /value="Warung A"/);
  await admin.minta(`${ke}/perbarui`, { ...CONTOH.usaha, x_usaha_nama_usaha: 'Warung B' });
  assert.match((await surat(ke)).data_tambahan, /Warung B/);
});

test('warga meninggal hanya bisa dibuatkan pengantar kematian; warga mengajukan sendiri', async () => {
  const kk = await buatKK(20); await buatWarga(kk, 21); const alm = await buatWarga(kk, 22, { status: 'Meninggal' }); const lain = await buatWarga(await buatKK(25), 26);
  await admin.minta('/users/tambah', { username: 'warga1', nama: 'W', role: 'warga', kk_id: kk, password: 'awal-12345' });
  const k = new Klien();
  await k.masuk('warga1', 'awal-12345');
  await k.minta('/ganti-password', { lama: 'awal-12345', baru: 'baru-12345', konfirmasi: 'baru-12345' });
  assert.match((await k.minta('/portal/surat/ajukan')).teks, /\(meninggal\)/);
  const aju = (warga_id, jenis) => k.minta('/portal/surat/ajukan', { warga_id, jenis, ...CONTOH[jenis] });
  assert.equal((await aju(alm, 'ktp')).status, 200);
  assert.equal((await aju(lain, 'ktp')).status, 200);
  assert.equal((await satu('SELECT COUNT(*) n FROM surat_domisili WHERE kk_id = ?', [kk])).n, 0);
  assert.equal((await aju(alm, 'kematian')).ke, '/portal/surat');
  assert.match((await k.minta('/portal/surat')).teks, /Pengantar Kematian/);
  assert.equal((await k.minta('/impor')).status, 403);
});

// ---------- Impor ----------
const JUDUL = ['No. KK *', 'Alamat', 'NIK *', 'Nama *', 'L/P *', 'Tgl Lahir', 'Hubungan *', 'Agama', 'Pendidikan'];
async function unggah(baris, judul = JUDUL, nama = 'a.xlsx') {
  const wb = new ExcelJS.Workbook(); const ws = wb.addWorksheet('Data'); ws.addRow(judul); baris.forEach((b) => ws.addRow(b));
  return kirim(Buffer.from(await wb.xlsx.writeBuffer()), nama);
}
function kirim(buf, nama = 'a.xlsx') { const f = new FormData(); f.append('berkas', new Blob([buf]), nama); return admin.minta('/impor', f); }
const kode = (r) => /name="kode" value="(\w+)"/.exec(r.teks)?.[1];
const jml = async () => [(await satu('SELECT COUNT(*) n FROM kartu_keluarga')).n, (await satu('SELECT COUNT(*) n FROM warga')).n];
const KK1 = '3201010101019001', A = '3201011203809001', B = '3201014505839002';
const BENAR = [[KK1, 'Jl. Impor 1', A, 'Pak Impor', 'Laki-laki', '12/03/1980', 'kepala keluarga', 'islam', 'SLTA'], [KK1, null, B, 'Bu Impor', 'P', new Date(Date.UTC(1983, 4, 5)), 'Istri', 'Islam', 'S1']];

test('impor: pratinjau tidak menyimpan, simpan sekali saja, unggah ulang dilewati', async () => {
  const awal = await jml();
  const r = await unggah(BENAR);
  assert.match(r.teks, /1 KK baru/); assert.doesNotMatch(r.teks, /tersirat di NIK/);
  assert.deepEqual(await jml(), awal);
  assert.equal((await admin.minta('/impor/simpan', { kode: 'salah' })).ke, '/impor');
  assert.deepEqual(await jml(), awal);
  const r2 = await unggah(BENAR);
  assert.deepEqual((await Promise.all([1, 2].map(() => admin.minta('/impor/simpan', { kode: kode(r2) })))).map((x) => x.ke).sort(), ['/impor', '/kk']);
  assert.deepEqual(await jml(), [awal[0] + 1, awal[1] + 2]);
  const kk = await satu('SELECT * FROM kartu_keluarga WHERE no_kk = ?', [KK1]);
  assert.deepEqual([kk.kepala_keluarga, kk.alamat], ['Pak Impor', 'Jl. Impor 1']);
  const [w] = await q('SELECT nik, jenis_kelamin, tanggal_lahir, hubungan_keluarga, pendidikan, kewarganegaraan FROM warga WHERE kk_id = ? ORDER BY id', [kk.id]);
  assert.deepEqual(w, [{ nik: A, jenis_kelamin: 'L', tanggal_lahir: '1980-03-12', hubungan_keluarga: 'Kepala Keluarga', pendidikan: 'SMA', kewarganegaraan: 'WNI' },
    { nik: B, jenis_kelamin: 'P', tanggal_lahir: '1983-05-05', hubungan_keluarga: 'Istri', pendidikan: 'S1', kewarganegaraan: 'WNI' }]);
  assert.match((await unggah(BENAR)).teks, /sudah terdaftar/);
  const r3 = await unggah([...BENAR, [KK1, null, '3201011007109003', 'Anak Impor', 'L', '10-07-2010', 'Anak']]);
  assert.match(r3.teks, /2 dilewati/);
  await admin.minta('/impor/simpan', { kode: kode(r3) });
  assert.deepEqual(await jml(), [awal[0] + 1, awal[1] + 3]);
  assert.match((await satu("SELECT ringkasan r FROM log_aktivitas WHERE ringkasan LIKE 'Impor%' ORDER BY id DESC LIMIT 1")).r, /1 warga baru, 2 dilewati/);
});

test('impor: kesalahan dijelaskan dan tidak ada yang bisa disimpan', async () => {
  const kk = '3201010101019100', n = (i) => String(3201010101019100n + BigInt(i));
  const lain = await buatWarga(await buatKK(900), 901);
  assert.ok(lain);
  await q("UPDATE kartu_keluarga SET status = 'Arsip' WHERE id = ?", [await buatKK(910)]);
  const kasus = [
    [[[kk, 'X', 3201010101019101, 'A', 'L', null, 'Kepala Keluarga']], /tersimpan sebagai angka/],
    [[[kk, 'X', '123', 'A', 'L', null, 'Kepala Keluarga']], /NIK harus 16 digit/],
    [[[kk, 'X', n(1), 'A', 'L', '31/02/2000', 'Kepala Keluarga']], /tidak dikenali \(gunakan/],
    [[[kk, 'X', n(1), 'A', 'L', '01/01/2999', 'Kepala Keluarga']], /masa depan/],
    [[[kk, 'X', n(1), 'A', 'Q', null, 'Kepala Keluarga']], /L\/P &#34;Q&#34; tidak dikenali/],
    [[[kk, 'X', n(1), 'A', 'L', null, 'Anak']], /belum punya baris Kepala Keluarga/],
    [[[kk, 'X', n(1), 'A', 'L', null, 'Kepala Keluarga'], [kk, 'X', n(2), 'B', 'L', null, 'Kepala Keluarga']], /lebih dari satu Kepala/],
    [[[kk, null, n(1), 'A', 'L', null, 'Kepala Keluarga']], /Alamat wajib diisi/],
    [[[kk, 'X', n(1), 'A', 'L', null, 'Kepala Keluarga'], [kk, 'X', n(1), 'B', 'L', null, 'Anak']], /NIK sama dengan baris 2/],
    [[[kk, 'X', nik(901), 'A', 'L', null, 'Kepala Keluarga']], /sudah terdaftar atas nama Warga 901/],
    [[[nik(910), 'X', n(1), 'A', 'L', null, 'Kepala Keluarga']], /sudah diarsipkan/],
    [[[kk, 'X', n(1), null, 'L', null, 'Kepala Keluarga']], /Nama wajib diisi/],
  ];
  for (const [isi, pola] of kasus) { const r = await unggah(isi); assert.match(r.teks, pola); assert.equal(kode(r), undefined, String(pola)); }
  assert.match((await unggah([['1']], ['Judul lain'])).teks, /tidak ditemukan/);
  assert.match((await unggah([[n(1), 'A']], ['NIK', 'Nama'])).teks, /Kolom wajib belum ada: No\. KK/);
  assert.match((await kirim(Buffer.from('bukan excel'))).teks, /berformat Excel/);
  assert.match((await kirim(Buffer.from('PK rusak'))).teks, /tidak bisa dibaca/);
  const p = await unggah([['3201010101019200', 'X', '3201011203809201', 'A', 'P', '12/03/1980', 'Kepala Keluarga']]);
  assert.match(p.teks, /Jenis kelamin berbeda/); assert.ok(kode(p), 'peringatan tidak menghalangi');
});

test('template dan hasil export aplikasi bisa diimpor kembali', async () => {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load((await admin.minta('/impor/template.xlsx')).teks);
  assert.match((await kirim(Buffer.from(await wb.xlsx.writeBuffer()))).teks, /Tidak ada data/);
  const ws = wb.getWorksheet('Data Warga');
  const isi = { 'No. KK *': '3201010101019300', Alamat: 'Jl. T', 'NIK *': '3201011203809301', 'Nama *': 'T', 'L/P *': 'L', 'Hubungan *': 'Kepala Keluarga' };
  ws.getRow(1).eachCell((c, i) => { if (isi[c.value]) ws.getRow(2).getCell(i).value = isi[c.value]; });
  assert.ok(kode(await kirim(Buffer.from(await wb.xlsx.writeBuffer()))));
  const ex = await kirim(Buffer.from((await admin.minta('/laporan/export/warga.xlsx')).teks));
  assert.match(ex.teks, /Semua warga di file ini sudah terdaftar/);
});

test('impor 2000 baris selesai dengan cepat', async () => {
  const baris = Array.from({ length: 2000 }, (_, i) => [String(3299000000000000n + BigInt(Math.floor(i / 4))), 'Jl. Banyak', String(3298000000000000n + BigInt(i)), `W ${i}`, 'L', null, i % 4 ? 'Anak' : 'Kepala Keluarga']);
  const awal = await jml(); const t = Date.now();
  assert.equal((await admin.minta('/impor/simpan', { kode: kode(await unggah(baris)) })).ke, '/kk');
  assert.deepEqual(await jml(), [awal[0] + 500, awal[1] + 2000]);
  assert.ok(Date.now() - t < 20000, `${Date.now() - t} ms`);
});
