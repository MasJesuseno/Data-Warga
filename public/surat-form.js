// Form surat: tampilkan isian sesuai jenis, dan isi email otomatis dari warga yang dipilih
(() => {
  const jenis = document.getElementById('jenisSurat');
  function perbarui() {
    document.querySelectorAll('[data-jenis]').forEach((el) => {
      const cocok = el.dataset.jenis === jenis.value;
      el.style.display = cocok ? '' : 'none';
      el.querySelectorAll('input,select,textarea').forEach((i) => { i.disabled = !cocok; });
    });
    document.querySelectorAll('[data-wajib]').forEach((el) => { el.required = el.dataset.wajib.split(' ').includes(jenis.value); });
  }
  if (jenis) { jenis.addEventListener('change', perbarui); perbarui(); }

  const pilih = document.getElementById('pilihWarga'), em = document.getElementById('emailNotif');
  let manual = false;
  em.addEventListener('input', () => { manual = true; });
  pilih.addEventListener('change', () => {
    const e = pilih.selectedOptions[0]?.dataset.email;
    if (e && (!manual || !em.value)) { em.value = e; manual = false; }
  });
})();
