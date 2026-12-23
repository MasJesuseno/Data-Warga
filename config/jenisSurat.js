// Jenis surat yang dilayani. Isian khusus tiap jenis disimpan sebagai JSON di kolom data_tambahan.
// Menambah jenis baru cukup menambah entri di sini; form, validasi, PDF, dan email mengikuti.
const JENIS = {
  domisili: { label: 'Surat Keterangan Domisili', keperluanWajib: true, alamatKtpWajib: true, isian: [] },
  ktp: { label: 'Pengantar KTP', keperluan: 'Pengurusan Kartu Tanda Penduduk (KTP)', isian: [
    { n: 'alasan', label: 'Alasan', opsi: ['KTP baru', 'KTP hilang', 'KTP rusak', 'Perubahan data'], wajib: true }] },
  kk: { label: 'Pengantar Kartu Keluarga', keperluan: 'Pengurusan Kartu Keluarga (KK)', isian: [
    { n: 'alasan', label: 'Alasan', opsi: ['KK baru', 'Penambahan anggota', 'Pengurangan anggota', 'Perubahan data', 'KK hilang/rusak'], wajib: true }] },
  skck: { label: 'Pengantar SKCK', keperluan: 'Pengurusan Surat Keterangan Catatan Kepolisian (SKCK)', isian: [
    { n: 'untuk', label: 'SKCK dipakai untuk', contoh: 'mis. melamar pekerjaan', wajib: true }] },
  nikah: { label: 'Pengantar Nikah', keperluan: 'Pengurusan administrasi pernikahan', isian: [
    { n: 'calon_nama', label: 'Nama calon pasangan', wajib: true },
    { n: 'calon_alamat', label: 'Alamat calon pasangan', wajib: true },
    { n: 'rencana', label: 'Rencana tanggal nikah', tipe: 'date' }] },
  kematian: { label: 'Pengantar Kematian', keperluan: 'Pengurusan surat keterangan / akta kematian', almarhum: true, isian: [
    { n: 'tanggal_meninggal', label: 'Tanggal meninggal', tipe: 'date', wajib: true },
    { n: 'tempat_meninggal', label: 'Tempat meninggal', contoh: 'mis. rumah / nama rumah sakit', wajib: true },
    { n: 'pelapor', label: 'Nama pelapor', wajib: true },
    { n: 'hubungan_pelapor', label: 'Hubungan pelapor', contoh: 'mis. anak', wajib: true }] },
  usaha: { label: 'Pengantar Usaha', keperluan: 'Pengurusan surat keterangan usaha', isian: [
    { n: 'nama_usaha', label: 'Nama usaha', wajib: true },
    { n: 'bidang_usaha', label: 'Bidang usaha', contoh: 'mis. warung makan', wajib: true },
    { n: 'alamat_usaha', label: 'Alamat usaha', wajib: true },
    { n: 'usaha_sejak', label: 'Berdiri sejak (tahun)', contoh: 'mis. 2020' }] },
  lainnya: { label: 'Pengantar Lainnya', keperluanWajib: true, isian: [] },
};

const jenis = (kode) => (Object.hasOwn(JENIS, kode) ? JENIS[kode] : null);
const labelSurat = (s) => (jenis(s.jenis) || JENIS.domisili).label;
const namaField = (kode, n) => `x_${kode}_${n}`; // nama input di form, unik per jenis

function uraiTambahan(s) {
  try { return JSON.parse(s.data_tambahan || '{}'); } catch (e) { return {}; }
}

// Isian khusus sebagai daftar [definisi, nilai] untuk tampilan & PDF
const daftarIsian = (s) => {
  const d = uraiTambahan(s);
  return (jenis(s.jenis) || JENIS.domisili).isian.filter((f) => d[f.n]).map((f) => [f, d[f.n]]);
};

// Data surat tersimpan → bentuk yang dipakai form
const keForm = (s) => ({ ...s, ...Object.fromEntries(Object.entries(uraiTambahan(s)).map(([k, v]) => [namaField(s.jenis, k), v])) });

const tanggalSah = (t) => /^\d{4}-\d{2}-\d{2}$/.test(t) && !Number.isNaN(Date.parse(t)) && new Date(t).toISOString().slice(0, 10) === t;

// Baca & periksa isian yang berlaku untuk semua jenis surat. Mengembalikan { error } atau { data }
function bacaIsian(kode, b) {
  const j = jenis(kode);
  if (!j) return { error: 'Pilih jenis surat.' };
  const teks = (v) => String(v ?? '').trim();
  const alamat_ktp = teks(b.alamat_ktp);
  const keperluan = teks(b.keperluan) || (j.keperluanWajib ? '' : j.keperluan);
  if (j.alamatKtpWajib ? alamat_ktp.length < 10 : alamat_ktp && alamat_ktp.length < 10) return { error: 'Isi alamat sesuai KTP dengan lengkap.' };
  if (!keperluan) return { error: 'Isi keperluan surat.' };
  if (alamat_ktp.length > 255 || keperluan.length > 255) return { error: 'Alamat dan keperluan maksimal 255 karakter.' };
  const tinggal_sejak = teks(b.tinggal_sejak);
  if (tinggal_sejak && !tanggalSah(tinggal_sejak)) return { error: 'Tanggal mulai tinggal tidak valid.' };
  const tambahan = {};
  for (const f of j.isian) {
    const v = teks(b[namaField(kode, f.n)]);
    if (!v && f.wajib) return { error: `${f.label} wajib diisi.` };
    if (!v) continue;
    if (v.length > 200) return { error: `${f.label} terlalu panjang.` };
    if (f.opsi && !f.opsi.includes(v)) return { error: `${f.label} tidak valid.` };
    if (f.tipe === 'date' && !tanggalSah(v)) return { error: `${f.label} tidak valid.` };
    tambahan[f.n] = v;
  }
  return { data: { alamat_ktp, keperluan, tinggal_sejak: tinggal_sejak || null, data_tambahan: Object.keys(tambahan).length ? JSON.stringify(tambahan) : null } };
}

module.exports = { JENIS, jenis, labelSurat, namaField, daftarIsian, keForm, bacaIsian, tanggalSah };
