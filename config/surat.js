// Logika bersama semua surat (dipakai route admin & portal warga)
const PDFDocument = require('pdfkit');
const db = require('./db');
const h = require('./helpers');
const js = require('./jenisSurat');

const ROMAWI = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];
const peng = require('./pengaturan');
const kop = require('./kop');

const alamatKK = (kk) => [
  `${kk.alamat}${kk.no_rumah ? ' No. ' + kk.no_rumah : ''}`, `RT ${kk.rt}/RW ${kk.rw}`,
  kk.kelurahan, kk.kecamatan, kk.kota,
].filter(Boolean).join(', ');

// Menyimpan pengajuan baru. Data diri disalin dari tabel warga, alamat domisili dari KK-nya. Mengembalikan { id } atau { error }
async function simpanPengajuan(body, userId, kkIdWajib = null) {
  const kode = body.jenis || 'domisili';
  if (!body.warga_id) return { error: 'Pilih warga yang dibuatkan surat.' };
  const isian = js.bacaIsian(kode, body);
  if (isian.error) return isian;
  const emailNotif = String(body.email_notifikasi || '').trim();
  if (emailNotif && !h.validEmail(emailNotif)) return { error: 'Alamat email tidak valid.' };

  const [[w]] = await db.query(
    `SELECT w.*, k.alamat, k.no_rumah, k.rt, k.rw, k.kelurahan, k.kecamatan, k.kota
     FROM warga w JOIN kartu_keluarga k ON k.id = w.kk_id WHERE w.id = ? AND w.status IN ('Aktif', 'Meninggal')`, [body.warga_id]);
  if (!w || (kkIdWajib && w.kk_id !== kkIdWajib)) return { error: 'Warga tidak ditemukan.' };
  if (w.status === 'Meninggal' && !js.jenis(kode).almarhum) return { error: 'Warga ini tercatat sudah meninggal; hanya bisa dibuatkan Pengantar Kematian.' };
  const domisili = alamatKK(w);
  const [r] = await db.query('INSERT INTO surat_domisili SET ?', [{
    jenis: kode, warga_id: w.id, kk_id: w.kk_id, nik: w.nik, nama: w.nama, jenis_kelamin: w.jenis_kelamin,
    tempat_lahir: w.tempat_lahir, tanggal_lahir: w.tanggal_lahir, agama: w.agama, pekerjaan: w.pekerjaan,
    status_perkawinan: w.status_perkawinan, kewarganegaraan: w.kewarganegaraan,
    ...isian.data, alamat_ktp: isian.data.alamat_ktp || domisili, alamat_domisili: domisili, diajukan_oleh: userId,
    email_notifikasi: emailNotif || w.email || null,
  }]);
  return { id: r.insertId };
}

// Menyetujui: memberi nomor surat urut per tahun, tanggal surat & masa berlaku
async function setujui(id, userId) {
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const [[s]] = await conn.query("SELECT id, jenis FROM surat_domisili WHERE id = ? AND status = 'Diajukan' FOR UPDATE", [id]);
    if (!s) { await conn.rollback(); return false; }
    const now = new Date();
    const tahun = now.getFullYear();
    const [[{ maks }]] = await conn.query('SELECT COALESCE(MAX(nomor_urut),0) maks FROM surat_domisili WHERE tahun = ? FOR UPDATE', [tahun]);
    const urut = maks + 1;
    const nomor = `${String(urut).padStart(3, '0')}/${s.jenis === 'domisili' ? peng.semua().kode_surat_efektif : peng.semua().kode_pengantar_efektif}/${ROMAWI[now.getMonth() + 1]}/${tahun}`;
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
const namaFilePdf = (s) => `${s.jenis === 'domisili' ? 'SKD' : 'SP'}-${s.nomor_surat.replace(/\//g, '-')}.pdf`;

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
  const domisili = s.jenis === 'domisili';
  const almarhum = !!js.jenis(s.jenis)?.almarhum;
  kop(doc);

  // Judul
  doc.font('Helvetica-Bold').fontSize(13).text(domisili ? 'SURAT KETERANGAN DOMISILI' : 'SURAT PENGANTAR', L, doc.y, { align: 'center', underline: true, width: W });
  doc.font('Helvetica').fontSize(11).text(`Nomor: ${s.nomor_surat}`, { align: 'center', width: W }).moveDown(1.5);

  const para = (t) => doc.font('Helvetica').fontSize(11).text(t, L, doc.y, { align: 'justify', width: W, lineGap: 3 }).moveDown(0.8);
  const tabel = (baris) => {
    doc.font('Helvetica').fontSize(11);
    for (const [k, v] of baris) {
      const y = doc.y;
      doc.text(k, L + 20, y, { width: 125 });
      const yLabel = doc.y;
      doc.text(':', L + 150, y);
      doc.text(String(v), L + 160, y, { width: W - 160 });
      doc.y = Math.max(doc.y, yLabel) + 4;
    }
    doc.moveDown(0.8);
  };

  para(`Yang bertanda tangan di bawah ini, Ketua ${P.nama_rt}${P.wilayah_lengkap ? ' ' + P.wilayah_lengkap.replace(/, \d{5}$/, '') : ''}, dengan ini menerangkan bahwa:`);
  const beda = s.alamat_ktp !== s.alamat_domisili;
  tabel([
    ['Nama', s.nama],
    ['NIK', s.nik],
    ['Tempat, Tgl. Lahir', `${s.tempat_lahir || '-'}, ${h.tanggal(s.tanggal_lahir)}`],
    ['Jenis Kelamin', s.jenis_kelamin === 'L' ? 'Laki-laki' : s.jenis_kelamin === 'P' ? 'Perempuan' : '-'],
    ['Agama', s.agama || '-'],
    ['Status Perkawinan', s.status_perkawinan || '-'],
    ['Pekerjaan', s.pekerjaan || '-'],
    ['Kewarganegaraan', s.kewarganegaraan || 'WNI'],
    ...(domisili || beda ? [['Alamat sesuai KTP', s.alamat_ktp]] : []),
    ...(domisili ? [] : [[beda ? 'Alamat domisili' : 'Alamat', s.alamat_domisili]]),
  ]);

  if (domisili) {
    const sejak = s.tinggal_sejak ? ` sejak ${h.tanggal(s.tinggal_sejak)}` : '';
    para(`Orang tersebut di atas adalah benar warga kami yang berdomisili / bertempat tinggal${sejak} di:`);
    doc.font('Helvetica-Bold').text(s.alamat_domisili, L + 20, doc.y, { width: W - 20 }).moveDown(0.8);
    para('Walaupun alamat pada Kartu Tanda Penduduk (KTP) yang bersangkutan berada di wilayah lain, yang bersangkutan benar-benar tinggal dan tercatat sebagai warga di lingkungan kami.');
    para(`Surat keterangan ini dibuat untuk keperluan: ${s.keperluan}.`);
  } else {
    para(almarhum ? 'Orang tersebut di atas adalah benar warga kami yang telah meninggal dunia. Surat pengantar ini diberikan untuk:'
      : 'Orang tersebut di atas adalah benar warga kami. Surat pengantar ini diberikan untuk:');
    tabel([['Keperluan', s.keperluan], ...js.daftarIsian(s).map(([f, v]) => [f.label.replace(/ \(.*\)$/, ''), f.tipe === 'date' ? h.tanggal(v) : v])]);
  }
  para(`Surat ${domisili ? 'keterangan' : 'pengantar'} ini berlaku sampai dengan ${h.tanggal(s.berlaku_sampai)}. Demikian surat ini dibuat dengan sebenarnya untuk dapat dipergunakan sebagaimana mestinya.`);

  // Tanda tangan: Ketua RT di kanan; surat pengantar juga perlu diketahui Ketua RW di kiri
  doc.moveDown(1);
  const TINGGI = 60;
  if (doc.y > doc.page.height - 185) doc.addPage();
  const LB = 200;
  const xRt = L + W - LB;
  const yAwal = doc.y;
  const tengah = (t, x, opsi = {}) => doc.text(t, x, doc.y, { width: LB, align: 'center', ...opsi });
  doc.font('Helvetica').fontSize(11);
  tengah(`${P.kota_ttd ? P.kota_ttd + ', ' : ''}${h.tanggal(s.tanggal_surat)}`, xRt);
  const yJabatan = doc.y;
  tengah(`Ketua ${P.nama_rt}`, xRt);
  const yTtd = doc.y + 4;
  const yNama = yTtd + TINGGI + 4;
  if (P.ttd_di_surat === '1' && peng.adaGambar(P.ttd)) {
    try { doc.image(peng.pathGambar(P.ttd), xRt + 40, yTtd, { fit: [120, TINGGI], align: 'center', valign: 'center' }); } catch (e) { /* lewati */ }
  }
  const nama = (n, x) => { doc.y = yNama; doc.font('Helvetica-Bold'); tengah(n || '(............................)', x, { underline: !!n }); };
  nama(P.ketua_rt, xRt);
  if (!domisili) {
    doc.font('Helvetica'); doc.y = yAwal;
    tengah('Mengetahui,', L);
    doc.y = yJabatan;
    tengah(`Ketua RW ${P.rw}`, L);
    nama(P.ketua_rw, L);
  }
  doc.end();
}

module.exports = { pdfBuffer, namaFilePdf, simpanPengajuan, setujui, kirimPdf, alamatKK };
