const router = require('express').Router();
const ExcelJS = require('exceljs');
const PDFDocument = require('pdfkit');
const db = require('../config/db');
const { wrap, requireAkses } = require('../middleware/auth');
const { catat } = require('../config/log');
const { getStatistik } = require('./dashboard');
const { getKas } = require('./kas');
const h = require('../config/helpers');
const { kkUntukIuran } = require('../config/kk');

const peng = require('../config/pengaturan');
const kop = require('../config/kop');
const NAMA_RT = () => peng.semua().nama_rt;
const WILAYAH = () => peng.semua().wilayah_singkat;

router.get('/', wrap(async (req, res) => {
  const stat = await getStatistik();
  const [[mut]] = await db.query(`SELECT
      SUM(jenis='Lahir') lahir, SUM(jenis='Meninggal') meninggal,
      SUM(jenis='Pindah Masuk') masuk, SUM(jenis='Pindah Keluar') keluar
    FROM mutasi WHERE YEAR(tanggal) = YEAR(CURDATE())`);
  res.render('laporan/index', { title: 'Laporan & Export', stat, mut, tahun: new Date().getFullYear() });
}));

// Export mengikuti bidang masing-masing peran dan dicatat, karena berisi data pribadi / keuangan
const unduhan = (judul) => wrap(async (req, res, next) => { await catat(req, { aksi: 'Unduh', objek: 'Laporan', ringkasan: judul }); next(); });
router.use(['/export/warga.xlsx', '/export/mutasi.xlsx', '/export/rekap.pdf'], requireAkses('kependudukan'));
router.use(['/export/iuran.xlsx', '/export/kas.xlsx', '/export/kas.pdf'], requireAkses('keuangan'));
router.get('/export/:berkas', (req, res, next) => unduhan(`Export ${req.params.berkas}`)(req, res, next));

// ---------- Helper Excel ----------
function sheetDenganJudul(wb, nama, judul, kolom) {
  const ws = wb.addWorksheet(nama);
  ws.mergeCells(1, 1, 1, kolom.length);
  ws.getCell(1, 1).value = judul;
  ws.getCell(1, 1).font = { bold: true, size: 14 };
  ws.mergeCells(2, 1, 2, kolom.length);
  ws.getCell(2, 1).value = `${NAMA_RT()} ${WILAYAH()} — dicetak ${h.tanggal(h.today())}`;
  ws.addRow([]);
  const header = ws.addRow(kolom.map((k) => k.header));
  header.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  header.eachCell((c) => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF198754' } }; c.border = { bottom: { style: 'thin' } }; });
  kolom.forEach((k, i) => { ws.getColumn(i + 1).width = k.width || 15; });
  return ws;
}

async function kirimExcel(res, wb, filename) {
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  await wb.xlsx.write(res);
  res.end();
}

// ---------- Export Excel ----------
router.get('/export/warga.xlsx', wrap(async (req, res) => {
  const [warga] = await db.query(`SELECT w.*, k.no_kk, k.alamat, k.no_rumah FROM warga w JOIN kartu_keluarga k ON k.id = w.kk_id
    WHERE w.status = 'Aktif' ORDER BY k.no_kk, FIELD(w.hubungan_keluarga,'Kepala Keluarga','Suami','Istri','Anak'), w.tanggal_lahir`);
  const [kk] = await db.query(`SELECT k.*, (SELECT COUNT(*) FROM warga w WHERE w.kk_id = k.id AND w.status='Aktif') jml FROM kartu_keluarga k WHERE k.status = 'Aktif' ORDER BY k.kepala_keluarga`);
  const wb = new ExcelJS.Workbook();

  const ws = sheetDenganJudul(wb, 'Data Warga', 'DATA WARGA', [
    { header: 'No', width: 5 }, { header: 'NIK', width: 19 }, { header: 'Nama', width: 25 }, { header: 'L/P', width: 5 },
    { header: 'Tempat Lahir' }, { header: 'Tgl Lahir', width: 12 }, { header: 'Umur', width: 6 }, { header: 'Agama', width: 10 },
    { header: 'Pendidikan', width: 12 }, { header: 'Pekerjaan', width: 18 }, { header: 'Status Kawin', width: 13 },
    { header: 'Hubungan', width: 15 }, { header: 'No. KK', width: 19 }, { header: 'Alamat', width: 25 }, { header: 'No. HP', width: 15 }, { header: 'Email', width: 26 },
  ]);
  warga.forEach((w, i) => ws.addRow([i + 1, w.nik, w.nama, w.jenis_kelamin, w.tempat_lahir, w.tanggal_lahir, h.umur(w.tanggal_lahir),
    w.agama, w.pendidikan, w.pekerjaan, w.status_perkawinan, w.hubungan_keluarga, w.no_kk, `${w.alamat} No. ${w.no_rumah || '-'}`, w.no_hp, w.email]));

  const ws2 = sheetDenganJudul(wb, 'Kartu Keluarga', 'DAFTAR KARTU KELUARGA', [
    { header: 'No', width: 5 }, { header: 'No. KK', width: 19 }, { header: 'Kepala Keluarga', width: 25 }, { header: 'Alamat', width: 30 },
    { header: 'RT/RW', width: 9 }, { header: 'Status Rumah', width: 15 }, { header: 'Jml Anggota', width: 12 },
  ]);
  kk.forEach((k, i) => ws2.addRow([i + 1, k.no_kk, k.kepala_keluarga, `${k.alamat} No. ${k.no_rumah || '-'}`, `${k.rt}/${k.rw}`, k.status_rumah, k.jml]));

  await kirimExcel(res, wb, `data-warga-${h.today()}.xlsx`);
}));

router.get('/export/iuran.xlsx', wrap(async (req, res) => {
  const tahun = Number(req.query.tahun) || new Date().getFullYear();
  const kk = await kkUntukIuran(tahun);
  const [bayar] = await db.query('SELECT kk_id, bulan, jumlah FROM iuran WHERE tahun = ?', [tahun]);
  const map = {};
  for (const b of bayar) (map[b.kk_id] ||= {})[b.bulan] = Number(b.jumlah);
  const wb = new ExcelJS.Workbook();
  const ws = sheetDenganJudul(wb, `Iuran ${tahun}`, `REKAP IURAN WARGA TAHUN ${tahun}`, [
    { header: 'No', width: 5 }, { header: 'Kepala Keluarga', width: 25 },
    ...h.BULAN.slice(1).map((b) => ({ header: b.slice(0, 3), width: 9 })), { header: 'Total', width: 12 },
  ]);
  kk.forEach((k, i) => {
    const m = map[k.id] || {};
    const vals = Array.from({ length: 12 }, (_, j) => m[j + 1] || null);
    const row = ws.addRow([i + 1, k.kepala_keluarga, ...vals, vals.reduce((s, v) => s + (v || 0), 0)]);
    for (let c = 3; c <= 15; c++) row.getCell(c).numFmt = '#,##0';
  });
  await kirimExcel(res, wb, `iuran-${tahun}.xlsx`);
}));

router.get('/export/kas.xlsx', wrap(async (req, res) => {
  const tahun = Number(req.query.tahun) || new Date().getFullYear();
  const kas = await getKas(tahun, 0);
  const wb = new ExcelJS.Workbook();
  const ws = sheetDenganJudul(wb, `Kas ${tahun}`, `BUKU KAS RT TAHUN ${tahun}`, [
    { header: 'Tanggal', width: 12 }, { header: 'Kategori', width: 18 }, { header: 'Keterangan', width: 40 },
    { header: 'Masuk', width: 14 }, { header: 'Keluar', width: 14 }, { header: 'Saldo', width: 14 },
  ]);
  ws.addRow(['', '', 'Saldo awal', null, null, kas.saldo_awal]);
  kas.rows.forEach((r) => ws.addRow([r.tanggal, r.kategori, r.keterangan,
    r.jenis === 'Masuk' ? Number(r.jumlah) : null, r.jenis === 'Keluar' ? Number(r.jumlah) : null, r.saldo]));
  const t = ws.addRow(['', '', 'TOTAL', kas.masuk, kas.keluar, kas.saldo_akhir]);
  t.font = { bold: true };
  ['D', 'E', 'F'].forEach((c) => { ws.getColumn(c).numFmt = '#,##0'; });
  await kirimExcel(res, wb, `kas-${tahun}.xlsx`);
}));

router.get('/export/mutasi.xlsx', wrap(async (req, res) => {
  const [rows] = await db.query('SELECT * FROM mutasi ORDER BY tanggal DESC');
  const wb = new ExcelJS.Workbook();
  const ws = sheetDenganJudul(wb, 'Mutasi', 'DATA MUTASI WARGA', [
    { header: 'Tanggal', width: 12 }, { header: 'Jenis', width: 15 }, { header: 'NIK', width: 19 }, { header: 'Nama', width: 25 },
    { header: 'Asal/Tujuan', width: 25 }, { header: 'Keterangan', width: 30 },
  ]);
  rows.forEach((r) => ws.addRow([r.tanggal, r.jenis, r.nik, r.nama, r.asal_tujuan, r.keterangan]));
  await kirimExcel(res, wb, `mutasi-warga-${h.today()}.xlsx`);
}));

// ---------- Export PDF ----------
function pdfBaru(res, filename, judul) {
  const doc = new PDFDocument({ size: 'A4', margin: 40 });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="${filename}"`);
  doc.pipe(res);
  kop(doc, { judulBesar: false });
  doc.font('Helvetica-Bold').fontSize(13).text(judul, { align: 'center' });
  doc.font('Helvetica').fontSize(9).text(`Dicetak: ${h.tanggal(h.today())}`, { align: 'center' }).moveDown();
  return doc;
}

// Tabel sederhana untuk PDFKit
function tabel(doc, headers, widths, rows, aligns = []) {
  const x0 = doc.page.margins.left;
  const rowH = 18;
  const drawRow = (cells, bold) => {
    if (doc.y + rowH > doc.page.height - doc.page.margins.bottom) { doc.addPage(); }
    const y = doc.y;
    let x = x0;
    doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(9);
    cells.forEach((c, i) => {
      doc.rect(x, y, widths[i], rowH).stroke('#999');
      doc.fillColor('#000').text(String(c ?? ''), x + 3, y + 5, { width: widths[i] - 6, align: aligns[i] || 'left', lineBreak: false, ellipsis: true });
      x += widths[i];
    });
    doc.x = x0; doc.y = y + rowH;
  };
  drawRow(headers, true);
  rows.forEach((r) => drawRow(r, false));
  doc.moveDown();
}

router.get('/export/rekap.pdf', wrap(async (req, res) => {
  const stat = await getStatistik();
  const [kk] = await db.query(`SELECT k.*, (SELECT COUNT(*) FROM warga w WHERE w.kk_id=k.id AND w.status='Aktif') jml
    FROM kartu_keluarga k WHERE k.status = 'Aktif' ORDER BY k.kepala_keluarga`);
  const doc = pdfBaru(res, 'rekap-warga.pdf', 'REKAPITULASI DATA WARGA');
  const r = stat.ringkas;
  doc.font('Helvetica-Bold').fontSize(11).text('Ringkasan');
  tabel(doc, ['Keterangan', 'Jumlah'], [250, 100], [
    ['Jumlah Kartu Keluarga', r.total_kk], ['Jumlah Warga Aktif', r.total_warga],
    ['Laki-laki', r.laki || 0], ['Perempuan', r.perempuan || 0],
  ], ['left', 'right']);
  doc.font('Helvetica-Bold').fontSize(11).text('Berdasarkan Kelompok Usia');
  tabel(doc, ['Kelompok Usia', 'Jumlah'], [250, 100], stat.usia.map((u) => [u.kelompok, u.jumlah]), ['left', 'right']);
  doc.font('Helvetica-Bold').fontSize(11).text('Berdasarkan Agama');
  tabel(doc, ['Agama', 'Jumlah'], [250, 100], stat.agama.map((u) => [u.label, u.jumlah]), ['left', 'right']);
  doc.font('Helvetica-Bold').fontSize(11).text('Daftar Kartu Keluarga');
  tabel(doc, ['No', 'No. KK', 'Kepala Keluarga', 'Alamat', 'Jml'], [30, 110, 150, 180, 45],
    kk.map((k, i) => [i + 1, k.no_kk, k.kepala_keluarga, `${k.alamat} No. ${k.no_rumah || '-'}`, k.jml]),
    ['center', 'left', 'left', 'left', 'center']);
  doc.end();
}));

router.get('/export/kas.pdf', wrap(async (req, res) => {
  const tahun = Number(req.query.tahun) || new Date().getFullYear();
  const kas = await getKas(tahun, 0);
  const doc = pdfBaru(res, `kas-${tahun}.pdf`, `LAPORAN KAS RT TAHUN ${tahun}`);
  tabel(doc, ['Tanggal', 'Keterangan', 'Masuk', 'Keluar', 'Saldo'], [65, 190, 85, 85, 90], [
    ['', 'Saldo awal', '', '', h.rupiah(kas.saldo_awal)],
    ...kas.rows.map((r) => [r.tanggal, r.keterangan || r.kategori,
      r.jenis === 'Masuk' ? h.rupiah(r.jumlah) : '', r.jenis === 'Keluar' ? h.rupiah(r.jumlah) : '', h.rupiah(r.saldo)]),
    ['', 'TOTAL', h.rupiah(kas.masuk), h.rupiah(kas.keluar), h.rupiah(kas.saldo_akhir)],
  ], ['left', 'left', 'right', 'right', 'right']);
  const P = peng.semua();
  if (doc.y > doc.page.height - 160) doc.addPage();
  doc.moveDown(2).font('Helvetica').fontSize(10).text(`${P.kota_ttd ? P.kota_ttd + ', ' : ''}${h.tanggal(h.today())}`, 360).text('Mengetahui,', 360).text('Ketua ' + NAMA_RT(), 360);
  const yT = doc.y + 2;
  if (peng.adaGambar(P.ttd)) { try { doc.image(peng.pathGambar(P.ttd), 370, yT, { fit: [110, 50] }); } catch (e) { /* lewati */ } }
  doc.y = yT + 54;
  doc.font('Helvetica-Bold').text(P.ketua_rt || '(............................)', 360);
  doc.end();
}));

module.exports = router;
