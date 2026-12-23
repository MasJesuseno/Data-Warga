// Membaca & memeriksa file Excel data warga. Tidak menulis ke database; penyimpanan ada di routes/impor.js.
const ExcelJS = require('exceljs');
const db = require('./db');
const { OPSI, validNik, validEmail, today } = require('./helpers');
const { tanggalSah } = require('./jenisSurat');

const MAKS_BARIS = 2000;
const KOLOM = [
  { k: 'no_kk', judul: 'No. KK', lebar: 20, wajib: true, alias: ['nokk', 'nomorkk', 'nomorkartukeluarga'] },
  { k: 'alamat', judul: 'Alamat', lebar: 28, maks: 255 },
  { k: 'no_rumah', judul: 'No. Rumah', lebar: 10, maks: 10, alias: ['norumah'] },
  { k: 'status_rumah', judul: 'Status Rumah', lebar: 15, opsi: OPSI.statusRumah },
  { k: 'nik', judul: 'NIK', lebar: 20, wajib: true },
  { k: 'nama', judul: 'Nama', lebar: 26, wajib: true, maks: 100, alias: ['namalengkap'] },
  { k: 'jenis_kelamin', judul: 'L/P', lebar: 6, wajib: true, opsi: ['L', 'P'], alias: ['jeniskelamin', 'jk'], sinonim: { lakilaki: 'L', pria: 'L', perempuan: 'P', wanita: 'P' } },
  { k: 'tempat_lahir', judul: 'Tempat Lahir', lebar: 16, maks: 100 },
  { k: 'tanggal_lahir', judul: 'Tgl Lahir', lebar: 13, tanggal: true, alias: ['tanggallahir'] },
  { k: 'hubungan_keluarga', judul: 'Hubungan', lebar: 17, wajib: true, opsi: OPSI.hubungan, alias: ['hubungankeluarga', 'hubungandalamkeluarga', 'shdk'], sinonim: { kepala: 'Kepala Keluarga', kk: 'Kepala Keluarga' } },
  { k: 'status_perkawinan', judul: 'Status Kawin', lebar: 14, opsi: OPSI.perkawinan, alias: ['statusperkawinan'], sinonim: { menikah: 'Kawin', belummenikah: 'Belum Kawin', lajang: 'Belum Kawin' } },
  { k: 'agama', judul: 'Agama', lebar: 11, opsi: OPSI.agama, sinonim: { kristenprotestan: 'Kristen', protestan: 'Kristen', budha: 'Buddha', khonghucu: 'Konghucu' } },
  { k: 'pendidikan', judul: 'Pendidikan', lebar: 16, opsi: OPSI.pendidikan, sinonim: { slta: 'SMA', smk: 'SMA', sltp: 'SMP', d4: 'S1', belumsekolah: 'Tidak/Belum Sekolah', tidaksekolah: 'Tidak/Belum Sekolah' } },
  { k: 'pekerjaan', judul: 'Pekerjaan', lebar: 18, maks: 100 },
  { k: 'kewarganegaraan', judul: 'Kewarganegaraan', lebar: 16, opsi: ['WNI', 'WNA'] },
  { k: 'no_hp', judul: 'No. HP', lebar: 15, maks: 20, alias: ['hp', 'telepon'] },
  { k: 'email', judul: 'Email', lebar: 24, maks: 150 },
];
const KK_KOLOM = ['no_kk', 'alamat', 'no_rumah', 'status_rumah'];
const kunci = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
const PETA = Object.fromEntries(KOLOM.flatMap((c) => [kunci(c.judul), kunci(c.k), ...(c.alias || [])].map((a) => [a, c])));

// Nilai sel apa adanya: rumus → hasilnya, teks berformat → teksnya
function isiSel(sel) {
  let v = sel.value;
  if (v && typeof v === 'object' && !(v instanceof Date)) {
    if (v.richText) v = v.richText.map((r) => r.text).join('');
    else if ('result' in v) v = v.result;
    else if ('text' in v) v = v.text?.richText ? v.text.richText.map((r) => r.text).join('') : v.text;
    else v = null;
  }
  return typeof v === 'string' ? v.trim() : v ?? '';
}

function bacaTanggal(v) {
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v.toISOString().slice(0, 10);
  if (typeof v === 'number') return v > 0 && v < 80000 ? new Date(Date.UTC(1899, 11, 30) + Math.floor(v) * 864e5).toISOString().slice(0, 10) : null;
  let m = /^(\d{1,2})[/.\- ](\d{1,2})[/.\- ](\d{4})$/.exec(v);
  const t = m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : v;
  return tanggalSah(t) ? t : null;
}

// File → { baris: [{ no, data, salah: [] }] } atau { error }
async function baca(buffer) {
  if (buffer.subarray(0, 2).toString() !== 'PK') return { error: 'File harus berformat Excel .xlsx.' };
  const wb = new ExcelJS.Workbook();
  try { await wb.xlsx.load(buffer); } catch (e) { return { error: 'File Excel tidak bisa dibaca. Simpan ulang sebagai .xlsx lalu coba lagi.' }; }

  let ws, barisJudul, peta;
  for (const s of wb.worksheets) {
    for (let r = 1; r <= Math.min(10, s.rowCount) && !ws; r++) {
      const p = {};
      s.getRow(r).eachCell((c, i) => { const kol = PETA[kunci(isiSel(c))]; if (kol && !Object.values(p).includes(kol)) p[i] = kol; });
      const ada = Object.values(p).map((c) => c.k);
      if (ada.includes('nik') && ada.includes('nama')) { ws = s; barisJudul = r; peta = p; }
    }
    if (ws) break;
  }
  if (!ws) return { error: 'Baris judul kolom (NIK, Nama, No. KK, ...) tidak ditemukan. Gunakan template yang disediakan.' };
  const kurang = KOLOM.filter((c) => c.wajib && !Object.values(peta).includes(c)).map((c) => c.judul);
  if (kurang.length) return { error: `Kolom wajib belum ada: ${kurang.join(', ')}.` };

  const baris = [];
  ws.eachRow((row, no) => {
    if (no <= barisJudul || baris.length > MAKS_BARIS) return;
    const data = Object.fromEntries(KOLOM.map((c) => [c.k, null]));
    const salah = [];
    for (const [i, c] of Object.entries(peta)) {
      const v = isiSel(row.getCell(Number(i)));
      if (v === '') continue;
      if (['nik', 'no_kk'].includes(c.k)) {
        // Excel hanya menyimpan 15 digit untuk angka, jadi digit ke-16 sudah hilang
        if (typeof v === 'number') salah.push(`${c.judul} tersimpan sebagai angka sehingga digit terakhirnya berubah. Ubah format kolom menjadi Teks, lalu ketik ulang.`);
        else data[c.k] = v.replace(/[\s'.-]/g, '');
      } else if (c.tanggal) {
        data[c.k] = bacaTanggal(v);
        if (!data[c.k]) salah.push(`${c.judul} "${v}" tidak dikenali (gunakan HH/BB/TTTT).`);
        else if (data[c.k] > today()) salah.push(`${c.judul} di masa depan.`);
      } else if (c.opsi) {
        const cocok = c.opsi.find((o) => kunci(o) === kunci(v)) || c.sinonim?.[kunci(v)];
        if (cocok) data[c.k] = cocok; else if (v !== '-') salah.push(`${c.judul} "${v}" tidak dikenali (pilihan: ${c.opsi.join(', ')}).`);
      } else {
        const t = String(v);
        if (t === '-') continue;
        if (c.maks && t.length > c.maks) salah.push(`${c.judul} terlalu panjang (maks. ${c.maks} karakter).`);
        data[c.k] = t;
      }
    }
    if (Object.values(data).every((v) => v === null) && !salah.length) return; // baris kosong
    baris.push({ no, data, salah });
  });
  if (!baris.length) return { error: 'Tidak ada data di bawah baris judul.' };
  if (baris.length > MAKS_BARIS) return { error: `Maksimal ${MAKS_BARIS} baris per file. Bagi menjadi beberapa file.` };
  return { baris };
}

// Tanggal lahir & jenis kelamin tersirat di NIK (digit 7-12, tanggal +40 untuk perempuan) → pendeteksi salah ketik
function cekNik(d) {
  if (!d.tanggal_lahir) return null;
  const [t, b, th] = [Number(d.nik.slice(6, 8)), d.nik.slice(8, 10), d.nik.slice(10, 12)];
  const cocokTgl = `${String(t % 40).padStart(2, '0')}${b}${th}` === d.tanggal_lahir.slice(8) + d.tanggal_lahir.slice(5, 7) + d.tanggal_lahir.slice(2, 4);
  if (!cocokTgl) return 'Tanggal lahir berbeda dengan yang tersirat di NIK.';
  if ((t > 40 ? 'P' : 'L') !== d.jenis_kelamin) return 'Jenis kelamin berbeda dengan yang tersirat di NIK.';
  return null;
}

// Periksa terhadap isi file & database. status tiap baris: baru | lewati | salah
async function periksa(baris) {
  const ada = async (sql, nilai) => (nilai.length ? (await db.query(sql, [nilai]))[0] : []);
  const unik = (k) => [...new Set(baris.map((b) => b.data[k]).filter(Boolean))];
  const dbKK = new Map((await ada(`SELECT k.id, k.no_kk, k.status, (SELECT COUNT(*) FROM warga w WHERE w.kk_id = k.id AND w.status = 'Aktif' AND w.hubungan_keluarga = 'Kepala Keluarga') AS kepala
    FROM kartu_keluarga k WHERE k.no_kk IN (?)`, unik('no_kk'))).map((k) => [k.no_kk, k]));
  const dbNik = new Map((await ada('SELECT w.nik, w.nama, k.no_kk FROM warga w JOIN kartu_keluarga k ON k.id = w.kk_id WHERE w.nik IN (?)', unik('nik'))).map((w) => [w.nik, w]));

  const nikDi = new Map();
  const hasil = baris.map(({ no, data, salah }) => {
    const e = [...salah];
    for (const c of KOLOM) if (c.wajib && !data[c.k] && !e.some((x) => x.startsWith(c.judul))) e.push(`${c.judul} wajib diisi.`);
    if (data.nik && !validNik(data.nik)) e.push('NIK harus 16 digit angka.');
    if (data.no_kk && !validNik(data.no_kk)) e.push('No. KK harus 16 digit angka.');
    if (data.email && !validEmail(data.email)) e.push('Email tidak valid.');
    if (data.nik) {
      if (nikDi.has(data.nik)) e.push(`NIK sama dengan baris ${nikDi.get(data.nik)}.`); else nikDi.set(data.nik, no);
    }
    let lewati = null;
    const w = dbNik.get(data.nik);
    if (w && w.no_kk === data.no_kk) lewati = 'NIK sudah terdaftar di KK ini';
    else if (w) e.push(`NIK sudah terdaftar atas nama ${w.nama} di KK ${w.no_kk}.`);
    if (dbKK.get(data.no_kk)?.status === 'Arsip') e.push('KK ini sudah diarsipkan. Aktifkan dulu di menu Kartu Keluarga.');
    const peringatan = !e.length && !lewati ? cekNik(data) : null;
    return { no, data, salah: e, lewati, peringatan };
  });

  // Pemeriksaan per keluarga
  const keluarga = new Map();
  for (const b of hasil) if (validNik(b.data.no_kk)) keluarga.set(b.data.no_kk, [...(keluarga.get(b.data.no_kk) || []), b]);
  const kkBaru = [];
  for (const [no_kk, isi] of keluarga) {
    const lama = dbKK.get(no_kk);
    const kepala = isi.filter((b) => !b.lewati && b.data.hubungan_keluarga === 'Kepala Keluarga');
    if (lama) {
      if (lama.kepala + kepala.length > 1) kepala.forEach((b) => b.salah.push('KK ini sudah punya kepala keluarga.'));
    } else {
      const nilai = (k) => isi.map((b) => b.data[k]).find(Boolean) || null;
      if (!kepala.length) isi[0].salah.push(`KK ${no_kk} belum punya baris Kepala Keluarga.`);
      if (kepala.length > 1) kepala.slice(1).forEach((b) => b.salah.push(`KK ${no_kk} punya lebih dari satu Kepala Keluarga.`));
      if (!nilai('alamat')) isi[0].salah.push('Alamat wajib diisi untuk KK baru (cukup di salah satu baris).');
      kkBaru.push({ no_kk, kepala_keluarga: kepala[0]?.data.nama, alamat: nilai('alamat'), no_rumah: nilai('no_rumah'), status_rumah: nilai('status_rumah') || 'Milik Sendiri' });
    }
  }
  for (const b of hasil) b.status = b.salah.length ? 'salah' : b.lewati ? 'lewati' : 'baru';
  const jml = (s) => hasil.filter((b) => b.status === s).length;
  return { hasil, kkBaru, idKK: new Map([...dbKK].map(([n, k]) => [n, k.id])), jumlah: { kk: kkBaru.length, baru: jml('baru'), lewati: jml('lewati'), salah: jml('salah'), peringatan: hasil.filter((b) => b.peringatan).length } };
}

const dataWarga = (d) => {
  const w = Object.fromEntries(Object.entries(d).filter(([k]) => !KK_KOLOM.includes(k)));
  return { ...w, kewarganegaraan: w.kewarganegaraan || 'WNI' };
};

function template() {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Data Warga', { views: [{ state: 'frozen', ySplit: 1 }] });
  ws.columns = KOLOM.map((c) => ({ header: c.judul + (c.wajib ? ' *' : ''), width: c.lebar, style: { numFmt: '@' } })); // semua kolom Teks agar NIK utuh
  ws.getRow(1).eachCell((c) => { c.font = { bold: true, color: { argb: 'FFFFFFFF' } }; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF198754' } }; });
  KOLOM.forEach((c, i) => {
    if (!c.opsi) return;
    const h = ws.getColumn(i + 1).letter;
    ws.dataValidations.add(`${h}2:${h}${MAKS_BARIS + 1}`, { type: 'list', allowBlank: true, formulae: [`"${c.opsi.join(',')}"`], showErrorMessage: true, error: 'Pilih dari daftar.' });
  });
  const p = wb.addWorksheet('Petunjuk');
  p.getColumn(1).width = 110;
  ['Isi sheet "Data Warga", satu baris untuk satu orang. Jangan mengubah baris judul.', 'Kolom bertanda * wajib diisi.',
    'Anggota satu keluarga memakai No. KK yang sama, dan tepat satu orang berhubungan "Kepala Keluarga".',
    'Alamat, No. Rumah, dan Status Rumah cukup diisi di baris kepala keluarga. RT/RW dan wilayah mengikuti menu Pengaturan.',
    'NIK dan No. KK harus berformat Teks. Bila menyalin dari file lain, gunakan Tempel Khusus > Nilai.',
    'Tanggal lahir ditulis HH/BB/TTTT, contoh 12/03/1980.', 'Warga yang NIK-nya sudah terdaftar di KK yang sama akan dilewati, tidak ditimpa.',
    `Maksimal ${MAKS_BARIS} baris per file.`].forEach((t) => p.addRow([t]));
  return wb;
}

module.exports = { baca, periksa, dataWarga, template, MAKS_BARIS };
