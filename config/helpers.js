const BULAN = ['', 'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];

const rupiah = (n) => 'Rp ' + Number(n || 0).toLocaleString('id-ID', { maximumFractionDigits: 0 });

const tanggal = (s) => {
  if (!s) return '-';
  const [y, m, d] = String(s).slice(0, 10).split('-');
  return `${Number(d)} ${BULAN[Number(m)]} ${y}`;
};

const umur = (tgl) => {
  if (!tgl) return '-';
  const lahir = new Date(tgl);
  const now = new Date();
  let u = now.getFullYear() - lahir.getFullYear();
  const m = now.getMonth() - lahir.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < lahir.getDate())) u--;
  return u;
};

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const OPSI = {
  agama: ['Islam', 'Kristen', 'Katolik', 'Hindu', 'Buddha', 'Konghucu', 'Lainnya'],
  pendidikan: ['Tidak/Belum Sekolah', 'TK', 'SD', 'SMP', 'SMA', 'D1', 'D2', 'D3', 'S1', 'S2', 'S3'],
  perkawinan: ['Belum Kawin', 'Kawin', 'Cerai Hidup', 'Cerai Mati'],
  hubungan: ['Kepala Keluarga', 'Istri', 'Suami', 'Anak', 'Menantu', 'Cucu', 'Orang Tua', 'Mertua', 'Famili Lain', 'Lainnya'],
  statusRumah: ['Milik Sendiri', 'Kontrak/Sewa', 'Menumpang', 'Lainnya'],
  kategoriKas: ['Iuran Warga', 'Sumbangan', 'Kebersihan', 'Keamanan', 'Kegiatan', 'Sosial', 'Perbaikan Fasilitas', 'Administrasi', 'Lainnya'],
};

// Kolom data warga yang diterima dari form
const WARGA_FIELDS = ['nik', 'nama', 'jenis_kelamin', 'tempat_lahir', 'tanggal_lahir', 'agama', 'pendidikan', 'pekerjaan',
  'status_perkawinan', 'hubungan_keluarga', 'kewarganegaraan', 'no_hp', 'email'];

const pickWarga = (body) => {
  const data = {};
  for (const f of WARGA_FIELDS) data[f] = body[f] === '' || body[f] === undefined ? null : String(body[f]).trim();
  return data;
};

const MIN_PASSWORD = 8;
const validNik = (s) => /^\d{16}$/.test(String(s || ''));
const validEmail = (s) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(s || '').trim());

const isPdf = (nama) => /\.pdf$/i.test(nama || '');

module.exports = { MIN_PASSWORD, isPdf, BULAN, rupiah, tanggal, umur, today, OPSI, WARGA_FIELDS, pickWarga, validNik, validEmail };
