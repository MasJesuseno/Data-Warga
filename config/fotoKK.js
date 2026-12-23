// Upload & penyimpanan foto/scan Kartu Keluarga.
// File disimpan di folder uploads/kk (BUKAN di folder public) dan hanya bisa dibuka lewat route yang dicek login-nya,
// karena KK berisi data pribadi (NIK seluruh anggota keluarga).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');

const MAX_MB = Number(process.env.FOTO_KK_MAX_MB || 5);
const DIR = path.resolve(process.env.UPLOAD_DIR || path.join(__dirname, '..', 'uploads'), 'kk');
fs.mkdirSync(DIR, { recursive: true });

// Jenis file dikenali dari isi file (magic bytes), bukan dari nama/ekstensi yang bisa dipalsukan
const JENIS = [
  { ext: '.jpg', mime: 'image/jpeg', cek: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { ext: '.png', mime: 'image/png', cek: (b) => b.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  { ext: '.webp', mime: 'image/webp', cek: (b) => b.slice(0, 4).toString() === 'RIFF' && b.slice(8, 12).toString() === 'WEBP' },
  { ext: '.pdf', mime: 'application/pdf', cek: (b) => b.slice(0, 5).toString() === '%PDF-' },
];
const MIME = Object.fromEntries(JENIS.map((j) => [j.ext, j.mime]));

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_MB * 1024 * 1024, files: 1 } });

// Middleware: terima satu file di field "foto_kk". Error upload disimpan ke req.uploadError, bukan melempar 500.
function terimaFoto(req, res, next) {
  upload.single('foto_kk')(req, res, (err) => {
    if (err) {
      req.uploadError = err.code === 'LIMIT_FILE_SIZE'
        ? `Ukuran file terlalu besar (maksimal ${MAX_MB} MB).`
        : 'Gagal mengunggah file. Coba lagi.';
    } else if (req.file && !JENIS.some((j) => j.cek(req.file.buffer))) {
      req.uploadError = 'Format file tidak didukung. Gunakan foto JPG, PNG, WEBP, atau scan PDF.';
      req.file = null;
    }
    next();
  });
}

// Simpan buffer ke disk dengan nama acak; kembalikan nama file
function simpan(file) {
  const jenis = JENIS.find((j) => j.cek(file.buffer));
  const nama = `kk-${Date.now()}-${crypto.randomBytes(6).toString('hex')}${jenis.ext}`;
  fs.writeFileSync(path.join(DIR, nama), file.buffer);
  return nama;
}

function hapus(nama) {
  if (!nama) return;
  const p = path.join(DIR, path.basename(nama));
  fs.rm(p, { force: true }, () => {});
}

// Kirim file ke browser (inline). Header no-store agar tidak tersimpan di cache browser bersama.
function kirim(res, nama, unduh = false) {
  const p = path.join(DIR, path.basename(nama || ''));
  if (!nama || !fs.existsSync(p)) return res.status(404).render('error', { title: 'Tidak ditemukan', message: 'File foto KK tidak ditemukan.' });
  const ext = path.extname(p).toLowerCase();
  res.setHeader('Content-Type', MIME[ext] || 'application/octet-stream');
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Disposition', `${unduh ? 'attachment' : 'inline'}; filename="foto-kk${ext}"`);
  fs.createReadStream(p).pipe(res);
}

const isPdf = (nama) => /\.pdf$/i.test(nama || '');

module.exports = { terimaFoto, simpan, hapus, kirim, isPdf, MAX_MB, DIR };
