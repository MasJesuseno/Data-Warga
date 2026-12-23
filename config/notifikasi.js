// Notifikasi email untuk Surat Keterangan Domisili
//  - Pengajuan baru dari warga  → email ke pengurus (admin)
//  - Surat disetujui            → email ke warga (+ lampiran PDF surat)
//  - Surat ditolak              → email ke warga (+ alasan)
const db = require('./db');
const peng = require('./pengaturan');
const email = require('./email');
const h = require('./helpers');

const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const daftarEmail = (teks) => String(teks || '').split(/[,;\s]+/).map((e) => e.trim()).filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e));
const tautan = (path) => { const u = peng.semua().url_aplikasi; return u ? u.replace(/\/+$/, '') + path : ''; };

// Bungkus isi email dengan kepala & kaki yang seragam
function bungkus(judul, isiHtml) {
  const P = peng.semua();
  return `<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;border:1px solid #e3e3e3;border-radius:8px;overflow:hidden">
    <div style="background:#198754;color:#fff;padding:14px 18px"><b>Pengurus ${esc(P.nama_rt)}</b><br><small>${esc(P.wilayah_lengkap)}</small></div>
    <div style="padding:18px;color:#222;font-size:14px;line-height:1.5"><h3 style="margin-top:0">${esc(judul)}</h3>${isiHtml}</div>
    <div style="background:#f6f6f6;color:#888;font-size:12px;padding:10px 18px">Email ini dikirim otomatis oleh aplikasi Pendataan Warga ${esc(P.nama_rt)}. Mohon tidak membalas jika tidak diperlukan.</div>
  </div>`;
}

const tabel = (baris) => `<table style="border-collapse:collapse;margin:8px 0">${baris.map(([k, v]) =>
  `<tr><td style="padding:3px 12px 3px 0;color:#666">${esc(k)}</td><td style="padding:3px 0"><b>${esc(v)}</b></td></tr>`).join('')}</table>`;
const tombol = (url, label) => (url ? `<p><a href="${esc(url)}" style="background:#198754;color:#fff;padding:9px 16px;border-radius:5px;text-decoration:none;display:inline-block">${esc(label)}</a></p>` : '');

// Penerima pengurus: daftar di pengaturan, atau (bila kosong) email akun Ketua & Sekretaris
async function emailPengurus() {
  const dariPengaturan = daftarEmail(peng.semua().notif_admin_email);
  if (dariPengaturan.length) return dariPengaturan;
  const [rows] = await db.query("SELECT email FROM users WHERE role IN ('admin', 'sekretaris') AND email IS NOT NULL AND email <> ''");
  return daftarEmail(rows.map((r) => r.email).join(','));
}

// Penerima warga: email yang diisi saat pengajuan → email di data warga ybs → email akun warga di KK tersebut
async function emailWarga(s) {
  if (s.email_notifikasi) return daftarEmail(s.email_notifikasi);
  if (s.warga_id) {
    const [[w]] = await db.query('SELECT email FROM warga WHERE id = ?', [s.warga_id]);
    if (w && w.email) return daftarEmail(w.email);
  }
  const [rows] = await db.query("SELECT email FROM users WHERE role = 'warga' AND kk_id = ? AND email IS NOT NULL AND email <> ''", [s.kk_id]);
  return daftarEmail(rows.map((r) => r.email).join(','));
}

async function ambilSurat(id) {
  const [[s]] = await db.query('SELECT s.*, u.nama AS pengaju FROM surat_domisili s LEFT JOIN users u ON u.id = s.diajukan_oleh WHERE s.id = ?', [id]);
  return s;
}

async function suratDiajukan(id) {
  if (peng.semua().notif_surat_admin !== '1') return { ok: false, lewati: true };
  const s = await ambilSurat(id);
  if (!s) return { ok: false, lewati: true };
  const ke = await emailPengurus();
  const url = tautan(`/surat/${s.id}`);
  return email.kirimTercatat({
    ke,
    subjek: `[Pengajuan Baru] Surat Domisili — ${s.nama}`,
    teks: `Ada pengajuan Surat Keterangan Domisili baru.\n\nNama: ${s.nama}\nNIK: ${s.nik}\nKeperluan: ${s.keperluan}\nAlamat KTP: ${s.alamat_ktp}\nDiajukan oleh: ${s.pengaju || '-'}\n${url ? '\nPeriksa di: ' + url : '\nSilakan buka menu Surat Domisili di aplikasi.'}`,
    html: bungkus('Pengajuan Surat Domisili Baru', `<p>Ada pengajuan Surat Keterangan Domisili yang menunggu persetujuan:</p>
      ${tabel([['Nama', s.nama], ['NIK', s.nik], ['Keperluan', s.keperluan], ['Alamat KTP', s.alamat_ktp], ['Diajukan oleh', s.pengaju || '-'], ['Tanggal', h.tanggal(s.created_at)]])}
      ${tombol(url, 'Periksa Pengajuan') || '<p>Silakan buka menu <b>Surat Domisili</b> di aplikasi.</p>'}`),
  }, 'surat-diajukan');
}

async function suratDisetujui(id) {
  if (peng.semua().notif_surat_warga !== '1') return { ok: false, lewati: true };
  const s = await ambilSurat(id);
  if (!s || s.status !== 'Disetujui') return { ok: false, lewati: true };
  const ke = await emailWarga(s);
  if (!ke.length) return { ok: false, lewati: true, pesan: 'Warga belum punya alamat email.' };
  const surat = require('./surat');
  const url = tautan('/portal/surat');
  return email.kirimTercatat({
    ke,
    subjek: `Surat Domisili Disetujui — No. ${s.nomor_surat}`,
    teks: `Yth. ${s.nama},\n\nPengajuan Surat Keterangan Domisili Anda telah DISETUJUI.\n\nNomor surat: ${s.nomor_surat}\nKeperluan: ${s.keperluan}\nBerlaku sampai: ${h.tanggal(s.berlaku_sampai)}\n\nSurat terlampir dalam bentuk PDF dan juga dapat diunduh di aplikasi${url ? ': ' + url : ''}.\n\nPengurus ${peng.semua().nama_rt}`,
    html: bungkus('Surat Domisili Anda Disetujui', `<p>Yth. <b>${esc(s.nama)}</b>,</p><p>Pengajuan Surat Keterangan Domisili Anda telah <b style="color:#198754">disetujui</b>.</p>
      ${tabel([['Nomor surat', s.nomor_surat], ['Keperluan', s.keperluan], ['Tanggal surat', h.tanggal(s.tanggal_surat)], ['Berlaku sampai', h.tanggal(s.berlaku_sampai)]])}
      <p>Surat terlampir dalam bentuk PDF dan siap dicetak.</p>${tombol(url, 'Lihat di Aplikasi')}`),
    lampiran: [{ filename: surat.namaFilePdf(s), content: await surat.pdfBuffer(s), contentType: 'application/pdf' }],
  }, 'surat-disetujui');
}

async function suratDitolak(id) {
  if (peng.semua().notif_surat_warga !== '1') return { ok: false, lewati: true };
  const s = await ambilSurat(id);
  if (!s || s.status !== 'Ditolak') return { ok: false, lewati: true };
  const ke = await emailWarga(s);
  if (!ke.length) return { ok: false, lewati: true, pesan: 'Warga belum punya alamat email.' };
  const url = tautan('/portal/surat/ajukan');
  return email.kirimTercatat({
    ke,
    subjek: `Pengajuan Surat Domisili Belum Dapat Disetujui — ${s.nama}`,
    teks: `Yth. ${s.nama},\n\nPengajuan Surat Keterangan Domisili Anda (keperluan: ${s.keperluan}) belum dapat disetujui.\n\nAlasan: ${s.catatan}\n\nSilakan perbaiki lalu ajukan kembali${url ? ': ' + url : ' melalui aplikasi'}.\n\nPengurus ${peng.semua().nama_rt}`,
    html: bungkus('Pengajuan Belum Dapat Disetujui', `<p>Yth. <b>${esc(s.nama)}</b>,</p><p>Pengajuan Surat Keterangan Domisili Anda untuk keperluan <b>${esc(s.keperluan)}</b> belum dapat disetujui.</p>
      <p style="background:#fff3cd;padding:10px;border-radius:5px"><b>Alasan:</b> ${esc(s.catatan)}</p><p>Silakan perbaiki lalu ajukan kembali.</p>${tombol(url, 'Ajukan Ulang')}`),
  }, 'surat-ditolak');
}

// Jalankan di latar belakang (tidak menunda halaman); hasil tetap tercatat di email_log
const latar = (fn, id) => { setImmediate(() => fn(id).catch((e) => console.error('[notifikasi]', e.message))); };

module.exports = { suratDiajukan, suratDisetujui, suratDitolak, latar, daftarEmail, emailPengurus };
