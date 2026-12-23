// Kop surat (logo + identitas RT) untuk semua dokumen PDF
const peng = require('./pengaturan');

function kop(doc, { judulBesar = true } = {}) {
  const P = peng.semua();
  const L = doc.page.margins.left;
  const W = doc.page.width - L - doc.page.margins.right;
  const yAwal = doc.y;
  const logoSize = 62;
  const adaLogo = peng.adaGambar(P.logo);

  if (adaLogo) {
    try { doc.image(peng.pathGambar(P.logo), L, yAwal, { fit: [logoSize, logoSize], align: 'center', valign: 'center' }); } catch (e) { /* gambar rusak: lewati */ }
  }
  // Teks kop di tengah; bila ada logo, beri ruang di kiri & kanan agar tetap simetris
  const pad = adaLogo ? logoSize + 8 : 0;
  const opt = { width: W - pad * 2, align: 'center' };
  doc.y = yAwal;
  doc.font('Helvetica-Bold').fontSize(judulBesar ? 14 : 12).text(`PENGURUS ${P.nama_rt}`.toUpperCase(), L + pad, doc.y, opt);
  const baris2 = [P.kampung && `KAMPUNG ${P.kampung}`, P.desa && `DESA/KELURAHAN ${P.desa}`].filter(Boolean).join(' - ');
  const baris3 = [P.kecamatan && `KECAMATAN ${P.kecamatan}`, P.kabupaten_kota].filter(Boolean).join(' - ');
  doc.fontSize(judulBesar ? 11 : 10);
  if (baris2) doc.text(baris2.toUpperCase(), L + pad, doc.y, opt);
  if (baris3) doc.text(baris3.toUpperCase(), L + pad, doc.y, opt);
  const baris4 = [P.provinsi, P.negara && P.negara !== 'Indonesia' ? P.negara : '', P.kode_pos && `Kode Pos ${P.kode_pos}`].filter(Boolean).join(' - ');
  const alamat = [P.alamat_sekretariat && `Sekretariat: ${P.alamat_sekretariat}`, baris4].filter(Boolean).join(' · ');
  if (alamat) doc.font('Helvetica').fontSize(9).text(alamat, L + pad, doc.y, opt);

  const yGaris = Math.max(doc.y, adaLogo ? yAwal + logoSize : 0) + 6;
  doc.moveTo(L, yGaris).lineTo(L + W, yGaris).lineWidth(2).stroke();
  doc.moveTo(L, yGaris + 3).lineTo(L + W, yGaris + 3).lineWidth(0.5).stroke();
  doc.lineWidth(1);
  doc.x = L;
  doc.y = yGaris + 16;
}

module.exports = kop;
