// Pengaturan aplikasi (identitas wilayah RT, pengurus, surat, iuran, logo, tanda tangan).
// Disimpan di tabel `pengaturan` (kunci-nilai) dan di-cache di memori agar cepat dibaca di setiap halaman.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');
const db = require('./db');

// Daftar pengaturan: [kunci, label, nilai bawaan (diambil dari .env lama bila ada)]
const rtEnv = /RT\s*0*(\d+)/i.exec(process.env.NAMA_RT || '')?.[1];
const rwEnv = /RW\s*0*(\d+)/i.exec(process.env.NAMA_RT || '')?.[1];
const pad3 = (s) => (s ? String(s).padStart(3, '0') : '');

const DAFTAR = {
  rt: pad3(rtEnv) || '001',
  rw: pad3(rwEnv) || '001',
  kampung: '',
  desa: (process.env.KELURAHAN || '').replace(/^(Kelurahan|Kel\.|Desa)\s+/i, ''),
  kecamatan: (process.env.KECAMATAN || '').replace(/^(Kecamatan|Kec\.)\s+/i, ''),
  kabupaten_kota: process.env.KOTA || '',
  provinsi: '',
  negara: 'Indonesia',
  kode_pos: '',
  ketua_rt: process.env.KETUA_RT || '',
  alamat_sekretariat: process.env.ALAMAT_SEKRETARIAT || '',
  ketua_rw: '',
  kode_surat: process.env.KODE_SURAT || '',
  kode_surat_pengantar: '',
  skd_masa_berlaku_bulan: process.env.SKD_MASA_BERLAKU_BULAN || '3',
  iuran_bulanan: process.env.IURAN_BULANAN || '20000',
  ttd_di_surat: '1',
  logo: '',
  ttd: '',
  // Email SMTP (diatur di Pengaturan → Email SMTP)
  smtp_aktif: '0',
  smtp_host: '',
  smtp_port: '587',
  smtp_keamanan: 'starttls', // ssl | starttls | none
  smtp_user: '',
  smtp_pass: '', // disimpan terenkripsi
  smtp_from_nama: '',
  smtp_from_email: '',
  smtp_reply_to: '',
  // Notifikasi email
  notif_admin_email: '', // daftar email pengurus (pisahkan koma); kosong = email semua akun admin
  notif_surat_admin: '1', // pengajuan surat baru → email pengurus
  notif_surat_warga: '1', // surat disetujui/ditolak → email warga
  url_aplikasi: '', // mis. http://192.168.1.10:3000 — untuk tautan di email
};
// Kunci yang disimpan oleh form Pengaturan Umum (logo/ttd & SMTP punya form sendiri)
const KUNCI_FORM = Object.keys(DAFTAR).filter((k) => !['logo', 'ttd'].includes(k) && !k.startsWith('smtp_') && !k.startsWith('notif_') && k !== 'url_aplikasi');

let cache = null;

async function muat() {
  const [rows] = await db.query('SELECT kunci, nilai FROM pengaturan');
  cache = { ...DAFTAR };
  for (const r of rows) cache[r.kunci] = r.nilai ?? '';
  return cache;
}

// Ambil semua pengaturan + nilai turunan yang sering dipakai
function semua() {
  const p = { ...DAFTAR, ...(cache || {}) };
  p.nama_rt = `RT ${p.rt} / RW ${p.rw}`;
  p.kode_surat_efektif = p.kode_surat || `SKD/RT${p.rt}/RW${p.rw}`;
  p.kode_pengantar_efektif = p.kode_surat_pengantar || `SP/RT${p.rt}/RW${p.rw}`;
  // "Desa X, Kecamatan Y" untuk teks singkat
  p.wilayah_singkat = [p.kampung && `Kp. ${p.kampung}`, p.desa].filter(Boolean).join(', ');
  p.wilayah_lengkap = [p.kampung && `Kp. ${p.kampung}`, p.desa && `Desa/Kel. ${p.desa}`, p.kecamatan && `Kec. ${p.kecamatan}`,
    p.kabupaten_kota, p.provinsi, p.kode_pos].filter(Boolean).join(', ');
  // Nama kota untuk tempat tanda tangan ("Bogor, 30 Oktober 2026")
  p.kota_ttd = (p.kabupaten_kota || '').replace(/^(Kota|Kabupaten|Kab\.)\s+/i, '') || p.desa || p.kecamatan;
  return p;
}

async function simpan(data) {
  const entri = Object.entries(data);
  if (!entri.length) return;
  await db.query('INSERT INTO pengaturan (kunci, nilai) VALUES ? ON DUPLICATE KEY UPDATE nilai = VALUES(nilai)', [entri]);
  await muat();
}

// Middleware: pastikan cache termuat lalu sediakan `P` untuk semua view
async function middleware(req, res, next) {
  try {
    if (!cache) await muat();
  } catch (e) { cache = null; } // tabel belum ada → pakai bawaan; jalankan npm run db:init
  res.locals.P = semua();
  next();
}

// ---------- Logo & tanda tangan (gambar) ----------
const DIR = path.resolve(process.env.UPLOAD_DIR || path.join(__dirname, '..', 'uploads'), 'pengaturan');
fs.mkdirSync(DIR, { recursive: true });
const MAX_MB = 2;
// Hanya JPG/PNG karena dipakai juga di PDF (PDFKit hanya mendukung dua format ini)
const JENIS = [
  { ext: '.png', mime: 'image/png', cek: (b) => b.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  { ext: '.jpg', mime: 'image/jpeg', cek: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
];

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_MB * 1024 * 1024, files: 2 } })
  .fields([{ name: 'logo', maxCount: 1 }, { name: 'ttd', maxCount: 1 }]);

function terimaGambar(req, res, next) {
  upload(req, res, (err) => {
    req.uploadErrors = [];
    if (err) req.uploadErrors.push(err.code === 'LIMIT_FILE_SIZE' ? `Ukuran gambar maksimal ${MAX_MB} MB.` : 'Gagal mengunggah gambar.');
    for (const f of ['logo', 'ttd']) {
      const file = req.files?.[f]?.[0];
      if (file && !JENIS.some((j) => j.cek(file.buffer))) {
        req.uploadErrors.push(`${f === 'logo' ? 'Logo' : 'Tanda tangan'} harus berupa gambar PNG atau JPG.`);
        delete req.files[f];
      }
    }
    next();
  });
}

function simpanGambar(jenis, file) {
  const j = JENIS.find((x) => x.cek(file.buffer));
  const nama = `${jenis}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}${j.ext}`;
  fs.writeFileSync(path.join(DIR, nama), file.buffer);
  return nama;
}

const pathGambar = (nama) => (nama ? path.join(DIR, path.basename(nama)) : null);
const adaGambar = (nama) => !!nama && fs.existsSync(pathGambar(nama));
const hapusGambar = (nama) => { if (nama) fs.rm(pathGambar(nama), { force: true }, () => {}); };

function kirimGambar(res, nama) {
  if (!adaGambar(nama)) return res.status(404).end();
  res.setHeader('Content-Type', nama.endsWith('.png') ? 'image/png' : 'image/jpeg');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, no-cache');
  fs.createReadStream(pathGambar(nama)).pipe(res);
}

module.exports = { DAFTAR, KUNCI_FORM, muat, semua, simpan, middleware, terimaGambar, simpanGambar, hapusGambar, pathGambar, adaGambar, kirimGambar, MAX_MB };
