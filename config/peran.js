// Peran pengguna & bidang yang boleh diakses. 'admin' = Ketua RT (akses penuh).
const PERAN = { admin: 'Ketua / Admin', sekretaris: 'Sekretaris', bendahara: 'Bendahara', warga: 'Warga' };
const PENGURUS = ['admin', 'sekretaris', 'bendahara'];

const AKSES = {
  pengurus: PENGURUS, // dashboard & laporan ringkas
  kependudukan: ['admin', 'sekretaris'], // KK, warga, mutasi, surat
  keuangan: ['admin', 'bendahara'], // iuran & kas
  sistem: ['admin'], // akun, pengaturan, log aktivitas
};

const boleh = (user, bidang) => !!user && AKSES[bidang].includes(user.role);

module.exports = { PERAN, PENGURUS, boleh };
