// Logika bersama Surat Keterangan Domisili (dipakai route admin & portal warga)
const PDFDocument = require('pdfkit');
const db = require('./db');
const h = require('./helpers');

const ROMAWI = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];
const peng = require('./pengaturan');
const kop = require('./kop');

const alamatKK = (kk) => [
  `${kk.alamat}${kk.no_rumah ? ' No. ' + kk.no_rumah : ''}`, `RT ${kk.rt}/RW ${kk.rw}`,
  kk.kelurahan, kk.kecamatan, kk.kota,
].filter(Boolean).join(', ');

function validasiPengajuan(b) {
  if (!b.warga_id) return 'Pilih warga yang dibuatkan surat.';
  if (!b.alamat_ktp || b.alamat_ktp.trim().length < 10) return 'Isi alamat sesuai KTP dengan lengkap.';
  if (!b.keperluan || !b.keperluan.trim()) return 'Isi keperluan surat.';
  if (b.email_notifikasi && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(b.email_notifikasi.trim())) return 'Alamat email tidak valid.';
  return null;
}

// Menyimpan pengajuan baru. Data diri disalin dari tabel warga, alamat domisili dari KK-nya.
async function simpanPengajuan(body, userId, kkIdWajib = null) {
  const [[w]] = await db.query(
    `SELECT w.*, k.alamat, k.no_rumah, k.rt, k.rw, k.kelurahan, k.kecamatan, k.kota
     FROM warga w JOIN kartu_keluarga k ON k.id = w.kk_id WHERE w.id = ? AND w.status = 'Aktif'`, [body.warga_id]);
  if (!w || (kkIdWajib && w.kk_id !== kkIdWajib)) return { error: 'Warga tidak ditemukan.' };
  const [r] = await db.query('INSERT INTO surat_domisili SET ?', [{
    warga_id: w.id, kk_id: w.kk_id, nik: w.nik, nama: w.nama, jenis_kelamin: w.jenis_kelamin,
    tempat_lahir: w.tempat_lahir, tanggal_lahir: w.tanggal_lahir, agama: w.agama, pekerjaan: w.pekerjaan,
    status_perkawinan: w.status_perkawinan, kewarganegaraan: w.kewarganegaraan,
    alamat_ktp: body.alamat_ktp.trim(), alamat_domisili: alamatKK(w),
    tinggal_sejak: body.tinggal_sejak || null, keperluan: body.keperluan.trim(), diajukan_oleh: userId,
    email_notifikasi: (body.email_notifikasi || '').trim() || w.email || null,
  }]);
  return { id: r.insertId };
}

// Menyetujui: memberi nomor surat urut per tahun, tanggal surat & masa berlaku
async function setujui(id, userId) {
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const [[s]] = await conn.query("SELECT id FROM surat_domisili WHERE id = ? AND status = 'Diajukan' FOR UPDATE", [id]);
    if (!s) { await conn.rollback(); return false; }
    const now = new Date();
    const tahun = now.getFullYear();
    const [[{ maks }]] = await conn.query('SELECT COALESCE(MAX(nomor_urut),0) maks FROM surat_domisili WHERE tahun = ? FOR UPDATE', [tahun]);
    const urut = maks + 1;
    const nomor = `${String(urut).padStart(3, '0')}/${peng.semua().kode_surat_efektif}/${ROMAWI[now.getMonth() + 1]}/${tahun}`;
    const berlaku = new Date(now);
    berlaku.setMonth(berlaku.getMonth() + (Number(peng.semua().skd_masa_berlaku_bulan) || 3));
    const fmt = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    await conn.query(
      `UPDATE surat_domisili SET status='Disetujui', nomor_urut=?, tahun=?, nomor_surat=?, tanggal_surat=?, berlaku_sampai=?, diproses_oleh=?
       WHERE id = ?`, [urut, tahun, nomor, fmt(now), fmt(berlaku), userId, id]);
    await conn.commit();
    return nomor;
  } catch (e) { await conn.rollback(); throw e; } finally { conn.release(); }
}

// Membuat PDF surat (A4) dan mengirimkannya ke browser
const namaFilePdf = (s) => `SKD-${s.nomor_surat.replace(/\//g, '-')}.pdf`;

// Kirim PDF ke browser
function kirimPdf(res, s) {
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="${namaFilePdf(s)}"`);
  const doc = new PDFDocument({ size: 'A4', margins: { top: 50, bottom: 50, left: 70, right: 70 } });
  doc.pipe(res);
  isiPdf(doc, s);
}

// Hasilkan PDF sebagai Buffer (untuk lampiran email)
function pdfBuffer(s) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margins: { top: 50, bottom: 50, left: 70, right: 70 } });
    const bagian = [];
    doc.on('data', (b) => bagian.push(b));
    doc.on('end', () => resolve(Buffer.concat(bagian)));
    doc.on('error', reject);
    isiPdf(doc, s);
  });
}

function isiPdf(doc, s) {

  const L = doc.page.margins.left;
  const W = doc.page.width - L - doc.page.margins.right;

  const P = peng.semua();
  kop(doc);

  // Judul
  doc.font('Helvetica-Bold').fontSize(13).text('SURAT KETERANGAN DOMISILI', L, doc.y, { align: 'center', underline: true, width: W });
  doc.font('Helvetica').fontSize(11).text(`Nomor: ${s.nomor_surat}`, { align: 'center', width: W }).moveDown(1.5);

  const para = (t) => doc.font('Helvetica').fontSize(11).text(t, L, doc.y, { align: 'justify', width: W, lineGap: 3 }).moveDown(0.8);
  para(`Yang bertanda tangan di bawah ini, Ketua ${P.nama_rt}${P.wilayah_lengkap ? ' ' + P.wilayah_lengkap.replace(/, \d{5}$/, '') : ''}, dengan ini menerangkan bahwa:`);

  // Data diri
  const baris = [
    ['Nama', s.nama],
    ['NIK', s.nik],
    ['Tempat, Tgl. Lahir', `${s.tempat_lahir || '-'}, ${h.tanggal(s.tanggal_lahir)}`],
    ['Jenis Kelamin', s.jenis_kelamin === 'L' ? 'Laki-laki' : s.jenis_kelamin === 'P' ? 'Perempuan' : '-'],
    ['Agama', s.agama || '-'],
    ['Status Perkawinan', s.status_perkawinan || '-'],
    ['Pekerjaan', s.pekerjaan || '-'],
    ['Kewarganegaraan', s.kewarganegaraan || 'WNI'],
    ['Alamat sesuai KTP', s.alamat_ktp],
  ];
  const xLabel = L + 20, xTitik = L + 150, xIsi = L + 160;
  for (const [k, v] of baris) {
    const y = doc.y;
    doc.text(k, xLabel, y, { width: 125 });
    doc.text(':', xTitik, y);
    doc.text(String(v), xIsi, y, { width: W - 160 });
    doc.y = Math.max(doc.y, y) + 4;
  }
  doc.moveDown(0.8);

  const sejak = s.tinggal_sejak ? ` sejak ${h.tanggal(s.tinggal_sejak)}` : '';
  para(`Orang tersebut di atas adalah benar warga kami yang berdomisili / bertempat tinggal${sejak} di:`);
  doc.font('Helvetica-Bold').text(s.alamat_domisili, L + 20, doc.y, { width: W - 20 }).moveDown(0.8);
  para('Walaupun alamat pada Kartu Tanda Penduduk (KTP) yang bersangkutan berada di wilayah lain, yang bersangkutan benar-benar tinggal dan tercatat sebagai warga di lingkungan kami.');
  para(`Surat keterangan ini dibuat untuk keperluan: ${s.keperluan}.`);
  para(`Surat keterangan ini berlaku sampai dengan ${h.tanggal(s.berlaku_sampai)}. Demikian surat keterangan ini dibuat dengan sebenarnya untuk dapat dipergunakan sebagaimana mestinya.`);

  // Tanda tangan (gambar TTD Ketua RT bila diunggah & diaktifkan di Pengaturan)
  doc.moveDown(1.5);
  if (doc.y > doc.page.height - 200) doc.addPage();
  const xTtd = L + W - 200;
  doc.font('Helvetica').text(`${P.kota_ttd || ''}${P.kota_ttd ? ', ' : ''}${h.tanggal(s.tanggal_surat)}`, xTtd, doc.y, { width: 200, align: 'center' });
  doc.text(`Ketua ${P.nama_rt}`, xTtd, doc.y, { width: 200, align: 'center' });
  const yTtd = doc.y + 4;
  const tinggiTtd = 60;
  if (P.ttd_di_surat === '1' && peng.adaGambar(P.ttd)) {
    try { doc.image(peng.pathGambar(P.ttd), xTtd + 40, yTtd, { fit: [120, tinggiTtd], align: 'center', valign: 'center' }); } catch (e) { /* lewati */ }
  }
  doc.y = yTtd + tinggiTtd + 4;
  doc.font('Helvetica-Bold').text(P.ketua_rt || '(............................)', xTtd, doc.y, { width: 200, align: 'center', underline: !!P.ketua_rt });

  doc.end();
}

module.exports = { pdfBuffer, namaFilePdf, simpanPengajuan, validasiPengajuan, setujui, kirimPdf, alamatKK };
