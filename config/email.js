// Pengiriman email lewat SMTP (mis. Sumopod, Gmail, Mailtrap, hosting cPanel, dll.)
// Pengaturan diambil dari tabel `pengaturan` (menu Pengaturan → Email SMTP).
const crypto = require('crypto');
const nodemailer = require('nodemailer');
const peng = require('./pengaturan');

// ---------- Enkripsi password SMTP di database (AES-256-GCM) ----------
// Kunci diturunkan dari SESSION_SECRET di .env. Jika SESSION_SECRET diganti, password SMTP perlu diisi ulang.
const kunci = () => crypto.createHash('sha256').update(`smtp:${process.env.SESSION_SECRET || 'rahasia-rt'}`).digest();
const PREFIX = 'enc:v1:';

function enkripsi(teks) {
  if (!teks) return '';
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', kunci(), iv);
  const isi = Buffer.concat([c.update(String(teks), 'utf8'), c.final()]);
  return PREFIX + Buffer.concat([iv, c.getAuthTag(), isi]).toString('base64');
}

function dekripsi(nilai) {
  if (!nilai) return '';
  if (!nilai.startsWith(PREFIX)) return nilai;
  try {
    const b = Buffer.from(nilai.slice(PREFIX.length), 'base64');
    const d = crypto.createDecipheriv('aes-256-gcm', kunci(), b.subarray(0, 12));
    d.setAuthTag(b.subarray(12, 28));
    return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8');
  } catch (e) {
    return null; // SESSION_SECRET berubah → password tidak bisa dibaca
  }
}

// ---------- Transport ----------
function konfigurasi(override = {}) {
  const P = { ...peng.semua(), ...override };
  const port = Number(P.smtp_port) || (P.smtp_keamanan === 'ssl' ? 465 : 587);
  const pass = override.smtp_pass_polos !== undefined ? override.smtp_pass_polos : dekripsi(P.smtp_pass);
  return {
    P,
    pass,
    transport: {
      host: P.smtp_host,
      port,
      secure: P.smtp_keamanan === 'ssl', // SSL/TLS langsung (biasanya port 465)
      requireTLS: P.smtp_keamanan === 'starttls', // STARTTLS wajib (biasanya port 587)
      ignoreTLS: P.smtp_keamanan === 'none',
      auth: P.smtp_user ? { user: P.smtp_user, pass: pass || '' } : undefined,
      connectionTimeout: 15000,
      greetingTimeout: 10000,
      socketTimeout: 20000,
    },
  };
}

function siap(P = peng.semua()) {
  return P.smtp_aktif === '1' && !!P.smtp_host && !!P.smtp_from_email;
}

// Pesan error SMTP yang lebih mudah dipahami
function jelaskanError(e) {
  const m = `${e.code || ''} ${e.responseCode || ''} ${e.message || ''}`;
  if (/EAUTH|535|534|authentication/i.test(m)) return 'Login SMTP ditolak — periksa username & password SMTP.';
  if (/ENOTFOUND|EAI_AGAIN/i.test(m)) return 'Host SMTP tidak ditemukan — periksa penulisan host dan koneksi internet.';
  if (/ECONNREFUSED/i.test(m)) return 'Koneksi ditolak — periksa port SMTP.';
  if (/ETIMEDOUT|ESOCKET.*timeout|Greeting never received|Timeout/i.test(m)) return 'Waktu koneksi habis — port mungkin diblokir jaringan/ISP, atau pilihan keamanan (SSL/STARTTLS) tidak cocok dengan port.';
  if (/STARTTLS/i.test(m)) return 'Server tidak mendukung STARTTLS di port ini — coba SSL/TLS (port 465) atau sesuaikan port.';
  if (/wrong version number|ssl3_get_record|packet length too long|unknown protocol/i.test(m)) return 'Jenis keamanan tidak cocok dengan port — coba SSL/TLS untuk port 465 atau STARTTLS untuk port 587.';
  if (/sender|from address|550|553|554/i.test(m)) return `Server menolak email (alamat pengirim mungkin belum diverifikasi di penyedia SMTP). Detail: ${e.message}`;
  return e.message || 'Gagal mengirim email.';
}

// Cek koneksi & login ke server SMTP tanpa mengirim email
async function tesKoneksi(override) {
  const { transport } = konfigurasi(override);
  const t = nodemailer.createTransport(transport);
  try { await t.verify(); } finally { t.close(); }
}

/**
 * Kirim email. Contoh: kirim({ ke: 'warga@contoh.com', subjek: 'Halo', teks: '...', html: '<p>...</p>' })
 * Mengembalikan info dari nodemailer; melempar error bila gagal.
 */
async function kirim({ ke, subjek, teks, html, lampiran }, override) {
  const { P, transport } = konfigurasi(override);
  if (!P.smtp_host || !P.smtp_from_email) throw new Error('Pengaturan SMTP belum lengkap (host dan email pengirim wajib diisi).');
  const t = nodemailer.createTransport(transport);
  try {
    return await t.sendMail({
      from: P.smtp_from_nama ? { name: P.smtp_from_nama, address: P.smtp_from_email } : P.smtp_from_email,
      replyTo: P.smtp_reply_to || undefined,
      to: ke,
      subject: subjek,
      text: teks,
      html,
      attachments: lampiran,
    });
  } finally { t.close(); }
}

// Kirim + catat ke email_log. Tidak pernah melempar error, agar kegagalan email tidak mengganggu proses utama.
async function kirimTercatat(opts, jenis = 'umum') {
  const db = require('./db');
  const ke = [].concat(opts.ke).filter(Boolean);
  const catat = (status, ket) => db.query('INSERT INTO email_log (jenis, tujuan, subjek, status, keterangan) VALUES (?, ?, ?, ?, ?)',
    [jenis, ke.join(', ').slice(0, 500), String(opts.subjek || '').slice(0, 255), status, String(ket || '').slice(0, 500)]).catch(() => {});
  if (!siap()) return { ok: false, lewati: true, pesan: 'Email belum diaktifkan di Pengaturan → Email SMTP.' };
  if (!ke.length) return { ok: false, lewati: true, pesan: 'Tidak ada alamat email tujuan.' };
  try {
    const info = await kirim({ ...opts, ke });
    await catat('Terkirim', info.messageId);
    return { ok: true, pesan: `Email terkirim ke ${ke.join(', ')}.` };
  } catch (e) {
    const pesan = jelaskanError(e);
    console.error(`[email:${jenis}] gagal ke ${ke.join(', ')}: ${e.message}`);
    await catat('Gagal', pesan);
    return { ok: false, pesan: `Email gagal dikirim: ${pesan}` };
  }
}

module.exports = { kirimTercatat, enkripsi, dekripsi, kirim, tesKoneksi, siap, jelaskanError, konfigurasi };
