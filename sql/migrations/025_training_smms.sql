-- =====================================================================
-- SmartFin BIMA — Migration 025: Modul training SMMS BIMA (Modul 11–15) + login khusus peserta training
-- Status : ⏳ Belum dijalankan
--
-- 1. Lima modul SMMS masuk ke sistem training yang sama (post-test otomatis, checklist praktik,
--    sertifikat ber-QR, undangan). Di aplikasi ditampilkan sebagai "Modul SMMS 1–5":
--      11 Master Resources · 12 Request & Approval · 13 Vendor, RFQ & Seleksi Vendor
--      14 PO/SO · 15 Gudang, Delivery to Site & Serah Terima
--    Materi mengacu Guide Operation Book SMMS BIMA v2.1 (1 Okt 2026).
-- 2. Gerbang approval TIDAK berlaku untuk modul SMMS (approval SMMS tidak lewat SmartFin), jadi
--    tidak ada baris finance.training_gate untuk modul 11–15.
-- 3. "Beri akses" untuk modul SMMS menambahkan kode SMMS (PIC / Author) yang memang milik modul itu.
--    Tag lapangan "Pengirim/Penerima/Serah Terima Barang <Proj>" tetap diisi manual di Fusion4.
-- 4. PESERTA TANPA KODE FIN: user SMMS (pemohon, storeman, gudang, dst.) kini bisa login SmartFin
--    selama terdaftar di minimal satu sesi training. Akun seperti ini hanya mendapat kode virtual
--    TRN: yang bisa dibuka hanya halaman Training (post-test, sertifikat sendiri) dan Panduan.
--    Semua fungsi lain tetap mewajibkan kode FIN seperti sebelumnya.
-- 5. Bank soal (12 soal/modul) & checklist praktik adalah DRAFT untuk direview trainer.
-- Fungsi yang diubah memakai definisi yang sedang terpasang + penyisipan teks (dicek, gagal bila
-- definisinya sudah berbeda dari yang diharapkan), supaya perubahan lain di fungsi tsb tidak hilang.
-- =====================================================================

-- ---------- 1. modul ----------
insert into finance.training_module (module_no, name, access_pic, access_author) values
  (11, 'Master Resources',                         array['mr'],               array[]::text[]),
  (12, 'Request & Approval Request',               array['req'],              array['rr','ar']),
  (13, 'Vendor, RFQ & Seleksi Vendor',             array['iv','rfq','svr'],   array['rv','av','asv']),
  (14, 'PO/SO',                                    array['po'],               array['apo']),
  (15, 'Gudang, Delivery to Site & Serah Terima',  array['tv'],               array[]::text[])
on conflict (module_no) do nothing;

-- ---------- 2. login & akses peserta training (kode virtual 'trn') ----------
do $mig$
declare d text; n text;
begin
  -- check_session: tambahkan 'trn' ke kode akun bila fungsi meminta 'trn' dan akun terdaftar di sesi training
  d := pg_get_functiondef('finance.check_session(text, text[], text, text)'::regprocedure);
  if position('training_result r where r.employee_id = who' in d) = 0 then
    n := replace(d, '  if not (pics && p_pic) then',
'  if ''trn'' = any(p_pic) and exists (select 1 from finance.training_result r where r.employee_id = who) then
    pics := pics || ''trn''::text;
  end if;
  if not (pics && p_pic) then');
    if n = d then raise exception '025: pola check_session tidak ditemukan'; end if;
    execute n;
  end if;

  -- fin_login: akun tanpa kode FIN boleh masuk bila terdaftar sebagai peserta training (mendapat kode TRN saja)
  d := pg_get_functiondef('public.fin_login(bigint, text)'::regprocedure);
  if position('training_result r where r.employee_id = p_id' in d) = 0 then
    n := replace(d, $x$  if not (v_pics && array['fin','fin-ap','fin-ar','fin-pr','fin-tax','fin-jv','fin-bva','fin-ast','fin-pc','fin-rpt']) then
    return jsonb_build_object('error','Akun ini belum punya akses SmartFin. Minta admin menambahkan PIC FIN.');
  end if;$x$,
$x$  if not (v_pics && array['fin','fin-ap','fin-ar','fin-pr','fin-tax','fin-jv','fin-bva','fin-ast','fin-pc','fin-rpt']) then
    if not exists (select 1 from finance.training_result r where r.employee_id = p_id) then
      return jsonb_build_object('error','Akun ini belum punya akses SmartFin dan belum terdaftar di sesi training. Minta admin menambahkan PIC FIN atau mendaftarkan Anda ke sesi training.');
    end if;
    v_pics := array['trn'];
  end if;$x$);
    if n = d then raise exception '025: pola fin_login (cek kode FIN) tidak ditemukan'; end if;
    d := n;
    n := replace(d, $x$from unnest(v_pics) x where x like 'fin%'),$x$, $x$from unnest(v_pics) x where x like 'fin%' or x = 'trn'),$x$);
    if n = d then raise exception '025: pola fin_login (daftar pic) tidak ditemukan'; end if;
    execute n;
  end if;

  -- fin_login_accounts: peserta training muncul di daftar akun login
  d := pg_get_functiondef('public.fin_login_accounts()'::regprocedure);
  if position('training_result' in d) = 0 then
    n := replace(d, $x$&& array['fin','fin-ap','fin-jv','fin-bva','fin-ast']$x$,
      $x$&& array['fin','fin-ap','fin-jv','fin-bva','fin-ast']
          or exists (select 1 from finance.training_result r where r.employee_id = p."Id"))$x$);
    n := replace(n, $x$     and finance.tokens(coalesce(nullif(btrim(p."PIC"),''), p.pic))$x$,
                    $x$     and (finance.tokens(coalesce(nullif(btrim(p."PIC"),''), p.pic))$x$);
    if n = d or position('and (finance.tokens' in n) = 0 then raise exception '025: pola fin_login_accounts tidak ditemukan'; end if;
    execute n;
  end if;

  -- fungsi training milik peserta: terima juga kode 'trn'
  foreach n in array array['public.fin_training_overview(text)', 'public.fin_start_training_quiz(text, bigint)',
                           'public.fin_submit_training_quiz(text, bigint, jsonb)', 'public.fin_training_cert(text, bigint)'] loop
    d := pg_get_functiondef(n::regprocedure);
    if position($x$'fin-trn','trn']$x$ in d) = 0 then
      if position($x$'fin-ast','fin-trn'])$x$ in d) = 0 then raise exception '025: pola daftar kode % tidak ditemukan', n; end if;
      execute replace(d, $x$'fin-ast','fin-trn'])$x$, $x$'fin-ast','fin-trn','trn'])$x$);
    end if;
  end loop;
end $mig$;

-- ---------- 3. bank soal SMMS (draft, 12 soal per modul) ----------
insert into finance.training_question (module_no, question, options, answer_idx, explanation, created_by)
select v.* from (values
  -- Modul 11 · Master Resources
  (11::smallint, 'Siapa yang boleh menambah atau mengubah item di Master Resources?', jsonb_build_array('Semua pemohon (REQ)', 'Pemegang PIC MR', 'Approver AR', 'Petugas gudang (TV)'), 1::smallint, 'Katalog item dikelola pemegang PIC MR (Input Master Resources).', 'Seed 025'),
  (11::smallint, 'Apa fungsi Master Resources di SMMS?', jsonb_build_array('Daftar vendor aktif', 'Katalog semua item yang bisa diminta di Form Permintaan', 'Daftar PO yang sudah terbit', 'Laporan stok per site'), 1::smallint, 'Master Resources adalah katalog item; Form Permintaan hanya bisa memilih item dari katalog ini.', 'Seed 025'),
  (11::smallint, 'Kelompok item mana yang menghasilkan dokumen SO (Service Order), bukan PO?', jsonb_build_array('Material', 'Consumables', 'Tools', 'ServiceOrder'), 3::smallint, 'ServiceOrder (jasa, sewa alat berat dengan operator) diterbitkan sebagai SO; kelompok lain sebagai PO.', 'Seed 025'),
  (11::smallint, 'Elektroda las dan APD habis pakai sebaiknya dimasukkan ke kelompok apa?', jsonb_build_array('Consumables', 'Material', 'Tools', 'ServiceOrder'), 0::smallint, 'Barang habis pakai seperti elektroda, gas, dan APD masuk Consumables.', 'Seed 025'),
  (11::smallint, 'Pipa, fitting, plat, dan kabel termasuk kelompok apa?', jsonb_build_array('Tools', 'Material', 'Consumables', 'ServiceOrder'), 1::smallint, 'Bahan yang terpasang permanen di pekerjaan masuk kelompok Material.', 'Seed 025'),
  (11::smallint, 'Mengapa spesifikasi, ukuran, dan satuan harus diisi konsisten?', jsonb_build_array('Supaya harga otomatis terisi', 'Supaya item mudah dicari di Form Permintaan dan Laporan Stok akurat', 'Supaya vendor bisa mengedit item', 'Tidak ada pengaruhnya'), 1::smallint, 'Data yang konsisten membuat pencarian item mudah dan stok tidak terpecah ke beberapa item yang sebenarnya sama.', 'Seed 025'),
  (11::smallint, 'Item kelompok ServiceOrder di Laporan Stok Monitoring Barang…', jsonb_build_array('Dihitung sebagai OnHand', 'Tidak dihitung karena bukan barang fisik', 'Dihitung sebagai Handover', 'Dihitung dua kali'), 1::smallint, 'Jasa bukan barang fisik sehingga tidak masuk Laporan Stok.', 'Seed 025'),
  (11::smallint, 'PIC MR baru saja ditambahkan di Fusion4, tetapi form Master Resources belum muncul. Langkah pertama?', jsonb_build_array('Minta kode ALL', 'Refresh Portal SMMS (Ctrl+Shift+R); bila belum muncul, logout lalu login ulang', 'Buat request baru', 'Hubungi vendor'), 1::smallint, 'Sejak v2.1 form langsung aktif setelah refresh; logout-login bila masih belum tampil.', 'Seed 025'),
  (11::smallint, 'Alat kerja yang disewa (bukan dibeli) didaftarkan di kelompok apa, dan apa yang wajib diisi saat request?', jsonb_build_array('Material, tanpa durasi', 'Tools, dengan durasi sewa', 'Consumables, dengan durasi', 'ServiceOrder, tanpa durasi'), 1::smallint, 'Alat kerja/sewa masuk Tools; item sewa wajib diisi durasinya di Form Permintaan.', 'Seed 025'),
  (11::smallint, 'Pemohon di site butuh item yang belum ada di katalog. Apa yang dilakukan?', jsonb_build_array('Mengetik item bebas di request', 'Meminta pemegang PIC MR menambahkan item ke Master Resources dulu', 'Membuat PO langsung', 'Memilih item lain yang mirip'), 1::smallint, 'Request hanya bisa memilih item dari katalog; item baru ditambahkan oleh pemegang PIC MR.', 'Seed 025'),
  (11::smallint, 'Di mana hak akses (kode PIC dan Author) SMMS diatur?', jsonb_build_array('Di Portal SMMS menu Profil', 'Di Data Karyawan Fusion4 SmartGate, kolom PIC dan Author', 'Di Google Sheets', 'Di email vendor'), 1::smallint, 'Kode diatur di Data Karyawan (Fusion4) kolom PIC (menu) dan Author (approval & peran lapangan).', 'Seed 025'),
  (11::smallint, 'Bagaimana kode akses SMMS dicocokkan?', jsonb_build_array('Cukup mengandung teks kodenya', 'Dicocokkan utuh per kode yang dipisah koma', 'Hanya huruf pertama', 'Tidak dibedakan antar kode'), 1::smallint, 'Kode dipisah koma dan dicocokkan utuh, mis. "AR-101", bukan kalimat yang mengandung "AR".', 'Seed 025'),

  -- Modul 12 · Request & Approval Request
  (12::smallint, 'Kode PIC apa yang dibutuhkan untuk membuat Form Permintaan?', jsonb_build_array('RFQ', 'REQ (atau REQ-<Proj>)', 'TV', 'APO'), 1::smallint, 'Menu Request muncul untuk pemegang PIC REQ / REQ-<Proj>.', 'Seed 025'),
  (12::smallint, 'Bagian pertama Form Permintaan yang wajib diisi berurutan adalah…', jsonb_build_array('Daftar item', 'Pembebanan biaya (untuk apa, project, jenis biaya, WO, fungsi)', 'Foto referensi', 'Pilih vendor'), 1::smallint, 'Pembebanan biaya diisi lebih dulu supaya rekap biaya per project, fungsi, dan divisi akurat.', 'Seed 025'),
  (12::smallint, 'Kapan memilih "Non-Project"?', jsonb_build_array('Untuk kebutuhan WO client', 'Untuk kebutuhan overhead divisi/kantor', 'Untuk sewa alat berat di site', 'Saat project belum punya WO'), 1::smallint, 'Non-Project dipakai untuk kebutuhan divisi/kantor (overhead).', 'Seed 025'),
  (12::smallint, 'Perbedaan jenis biaya Direct dan Indirect pada request project?', jsonb_build_array('Direct untuk WO tertentu (scope client); Indirect untuk tim project/PMT, site office, mob-demob', 'Direct untuk barang murah; Indirect untuk barang mahal', 'Direct dibeli tunai; Indirect lewat PO', 'Tidak ada bedanya'), 0::smallint, 'Direct dibebankan ke WO tertentu; Indirect untuk kebutuhan tim/site yang tidak melekat ke satu WO.', 'Seed 025'),
  (12::smallint, 'Staf HSE meminta barang untuk keperluan bagian Quality. Field apa yang perlu disesuaikan?', jsonb_build_array('Project', 'Fungsi / bidang biaya diganti ke Quality', 'Tanggal dibutuhkan', 'Tidak perlu apa-apa'), 1::smallint, 'Fungsi default mengikuti departemen pemohon; ganti bila barang untuk fungsi lain.', 'Seed 025'),
  (12::smallint, 'Apa yang terjadi setelah request dikirim?', jsonb_build_array('Langsung jadi PO', 'Sistem membuat Ref No dan PDF request, status Menunggu Review', 'Vendor langsung menerima email', 'Barang langsung dikirim gudang'), 1::smallint, 'Request mendapat Ref No otomatis, PDF, dan masuk antrean review.', 'Seed 025'),
  (12::smallint, 'Urutan approval request yang benar adalah…', jsonb_build_array('AR lalu RR', 'RR (Review) lalu AR (Approval Direktur)', 'ASV lalu APO', 'Cukup salah satu'), 1::smallint, 'Review oleh RR-<Proj>, lalu approval akhir oleh AR-<Proj>.', 'Seed 025'),
  (12::smallint, 'Request untuk project 015 Area A harus direview pemegang kode apa?', jsonb_build_array('RR', 'RR-015 atau RR-015A', 'AR-016', 'REQ-015'), 1::smallint, 'Kode review mengikuti project (dan area): RR-015 atau RR-015A untuk Area A.', 'Seed 025'),
  (12::smallint, 'Request ditolak di tahap review. Apa akibatnya?', jsonb_build_array('Lanjut ke approval Direktur', 'Request berhenti dan PDF request ikut diperbarui', 'Otomatis dibuat RFQ', 'Request dikirim ulang otomatis'), 1::smallint, 'Ditolak di tahap mana pun berarti request berhenti; PDF diperbarui sesuai status.', 'Seed 025'),
  (12::smallint, 'Di mana approver dapat memproses approval request?', jsonb_build_array('Hanya di email', 'Menu Approval Portal SMMS atau Digital Badge → Approval Issues', 'Hanya di Monitoring Barang', 'Di Google Sheets'), 1::smallint, 'Approval bisa dari Portal SMMS maupun Digital Badge di HP.', 'Seed 025'),
  (12::smallint, 'Request yang berisi item sewa (Tools) wajib diisi apa?', jsonb_build_array('Nama vendor', 'Durasi sewa', 'Harga satuan', 'Nomor PO'), 1::smallint, 'Item sewa wajib diisi durasi.', 'Seed 025'),
  (12::smallint, 'Request tidak muncul di antrean approver. Penyebab paling mungkin?', jsonb_build_array('Server mati', 'Kode RR/AR approver tidak sesuai project (atau project+area) request', 'Vendor belum terdaftar', 'Stok habis'), 1::smallint, 'Cek Area di request dan kode Author approver; harus cocok utuh.', 'Seed 025'),

  -- Modul 13 · Vendor, RFQ & Seleksi Vendor
  (13::smallint, 'Pemegang PIC IV (Input Vendor) bisa melakukan apa?', jsonb_build_array('Review dan approval vendor', 'Hanya registrasi vendor baru, tanpa review/approval', 'Membuat PO', 'Menyetujui pemenang RFQ'), 1::smallint, 'IV khusus input registrasi vendor; review/approval oleh RV dan AV.', 'Seed 025'),
  (13::smallint, 'Urutan approval pendaftaran vendor adalah…', jsonb_build_array('AV lalu RV', 'RV (Review) lalu AV (Approval)', 'ASV lalu APO', 'Langsung aktif'), 1::smallint, 'Vendor direview RV lalu disetujui AV; setelah itu vendor aktif dan bisa diundang RFQ.', 'Seed 025'),
  (13::smallint, 'Registrasi vendor ditolak sistem dengan pesan sudah terdaftar. Data apa yang dicek duplikat?', jsonb_build_array('Nama penanggung jawab', 'NPWP atau Email', 'Alamat', 'Nomor rekening'), 1::smallint, 'Sistem menolak bila NPWP atau Email sudah terdaftar dan menampilkan vendor yang sudah ada.', 'Seed 025'),
  (13::smallint, 'Mengapa Email vendor harus benar dan aktif?', jsonb_build_array('Untuk login vendor ke Portal SMMS', 'Dipakai untuk undangan RFQ, hasil seleksi, dan PIN', 'Untuk pembayaran', 'Tidak wajib'), 1::smallint, 'Undangan RFQ, hasil seleksi, dan PIN dikirim ke email vendor.', 'Seed 025'),
  (13::smallint, 'Item apa yang bisa dipilih saat Buat RFQ?', jsonb_build_array('Semua item Master Resources', 'Item dari request yang sudah Disetujui', 'Item dari request Menunggu Review', 'Item dari PO lama'), 1::smallint, 'RFQ hanya dibuat dari item request berstatus Disetujui.', 'Seed 025'),
  (13::smallint, 'Setelah klik "Buat RFQ & Kirim Undangan", apa yang diterima vendor?', jsonb_build_array('PO resmi', 'Email berisi link Portal Penawaran RFQ dan PIN', 'Telepon dari purchasing', 'SMS kode bayar'), 1::smallint, 'Tiap vendor menerima link portal penawaran dan PIN.', 'Seed 025'),
  (13::smallint, 'Vendor mengirim penawaran lewat WhatsApp/PDF, tidak mengisi portal. Apa yang dilakukan purchasing?', jsonb_build_array('Menolak penawaran', 'Menginput manual di Input Penawaran Vendor (Admin) untuk vendor yang sudah diundang', 'Membuat RFQ baru tanpa vendor', 'Langsung membuat PO'), 1::smallint, 'Pemegang PIC RFQ bisa menginput penawaran manual, khusus vendor yang diundang di RFQ itu.', 'Seed 025'),
  (13::smallint, 'Vendor yang ingin diinput penawarannya belum diundang di RFQ. Langkah yang benar?', jsonb_build_array('Input saja di RFQ yang ada', 'Daftarkan vendor (bila belum), lalu buat RFQ yang mengundang vendor itu', 'Ubah nama vendor lain', 'Kirim PO langsung'), 1::smallint, 'Input manual hanya untuk vendor yang diundang; vendor baru didaftarkan dan diundang lewat RFQ.', 'Seed 025'),
  (13::smallint, 'Minimal syarat agar penawaran manual bisa dikirim?', jsonb_build_array('Semua item harus berharga', 'Minimal 1 item berharga', 'Harus ada PPN', 'Harus ada biaya mobilisasi'), 1::smallint, 'Minimal satu item harus diisi harga; subtotal dihitung otomatis.', 'Seed 025'),
  (13::smallint, 'Siapa yang memilih pemenang dan siapa yang menyetujuinya?', jsonb_build_array('Vendor memilih, Direktur menyetujui', 'Purchasing (SVR) memilih + justifikasi, approver ASV-<Proj> menyetujui', 'Gudang memilih, APO menyetujui', 'Sistem otomatis memilih termurah'), 1::smallint, 'Seleksi oleh pemegang SVR dengan justifikasi, disetujui ASV.', 'Seed 025'),
  (13::smallint, 'Setelah pemenang disetujui ASV, langkah berikutnya?', jsonb_build_array('PO langsung terbit', 'Vendor pemenang menerima email Hasil Seleksi berisi link konfirmasi dan PIN, lalu mengonfirmasi', 'Gudang menerima barang', 'Request dibuat ulang'), 1::smallint, 'Vendor mengonfirmasi kesediaan di halaman Konfirmasi Hasil Seleksi; paket lalu siap diajukan PO/SO.', 'Seed 025'),
  (13::smallint, 'Mengapa form penawaran vendor menampilkan "Pemasukan Penawaran Ditutup"?', jsonb_build_array('PIN salah', 'Pemenang sudah ditetapkan dan PO/SO sudah terbit sehingga RFQ terkunci', 'Email vendor salah', 'Vendor belum diapprove'), 1::smallint, 'RFQ terkunci setelah PO/SO terbit; buat RFQ baru bila perlu pengadaan ulang.', 'Seed 025'),

  -- Modul 14 · PO/SO
  (14::smallint, 'Paket mana yang bisa diajukan menjadi PO/SO?', jsonb_build_array('Semua penawaran masuk', 'Paket pemenang yang sudah dikonfirmasi vendor', 'Request yang baru dikirim', 'RFQ yang belum ada penawaran'), 1::smallint, 'Ajukan PO/SO memilih paket yang sudah dikonfirmasi vendor pemenang.', 'Seed 025'),
  (14::smallint, 'Kode PIC untuk menu Ajukan PO/SO adalah…', jsonb_build_array('PO / PO-<Proj>', 'TV', 'REQ', 'MR'), 0::smallint, 'Menu Ajukan PO/SO untuk pemegang PIC PO / PO-<Proj> (juga RFQ).', 'Seed 025'),
  (14::smallint, 'Siapa yang menyetujui penerbitan PO/SO?', jsonb_build_array('ASV-<Proj>', 'APO-<Proj>', 'RR-<Proj>', 'AV'), 1::smallint, 'Penerbitan PO/SO disetujui pemegang Author APO-<Proj>.', 'Seed 025'),
  (14::smallint, 'Setelah diajukan, status PO/SO menjadi…', jsonb_build_array('Terbit', 'Menunggu Approval', 'Diterima Gudang', 'Draft selamanya'), 1::smallint, 'Pengajuan masuk status Menunggu Approval sampai disetujui APO.', 'Seed 025'),
  (14::smallint, 'Pengadaan jasa sewa alat berat dengan operator diterbitkan sebagai…', jsonb_build_array('PO', 'SO (Service Order)', 'RFQ', 'EUR'), 1::smallint, 'Item kelompok ServiceOrder diterbitkan sebagai SO.', 'Seed 025'),
  (14::smallint, 'Setelah PO/SO disetujui, status request dan RFQ terkait menjadi…', jsonb_build_array('Disetujui', 'PO Diterbitkan', 'Ditolak', 'Menunggu Review'), 1::smallint, 'Request & RFQ terkait berubah menjadi "PO Diterbitkan".', 'Seed 025'),
  (14::smallint, 'Bagaimana pihak luar (vendor, bank, auditor) memastikan PO/SO asli?', jsonb_build_array('Menelepon kantor', 'Memindai QR Code di PO/SO yang membuka po-validate.html', 'Melihat cap basah', 'Membandingkan dengan email'), 1::smallint, 'QR Code di setiap PO/SO membuka halaman validasi yang mencocokkan nomor, vendor, dan nilai dengan database.', 'Seed 025'),
  (14::smallint, 'Halaman po-confirm.html dari SOP lama…', jsonb_build_array('Masih dipakai vendor', 'Sudah tidak dipakai; keaslian dicek lewat po-validate.html', 'Dipakai gudang', 'Dipakai approver'), 1::smallint, 'Sejak v2.0 po-confirm.html tidak dipakai lagi.', 'Seed 025'),
  (14::smallint, 'Di mana approver APO bisa menyetujui PO/SO dari HP?', jsonb_build_array('Monitoring Barang', 'Digital Badge → Approval Issues', 'Portal Penawaran RFQ', 'End User Receiving'), 1::smallint, 'Antrean APO tampil di Digital Badge (Approval Issues) dan menu Approval PO/SO Portal.', 'Seed 025'),
  (14::smallint, 'Di mana arsip PDF PO/SO bisa dilihat dan dibuat ulang?', jsonb_build_array('View Report di Portal SMMS (tab PO/SO)', 'Email vendor saja', 'Monitoring Barang tab Retur', 'Delivery to Site'), 0::smallint, 'View Report menyimpan PDF per tahap; tombol Generate & Lihat PDF membuat ulang bila belum ada.', 'Seed 025'),
  (14::smallint, 'Urutan tahap yang benar sebelum barang bisa diterima gudang HO adalah…', jsonb_build_array('Request → PO → RFQ → Seleksi', 'Request → approval → RFQ → seleksi & konfirmasi vendor → PO/SO disetujui', 'RFQ → Request → PO', 'PO → Request → Seleksi'), 1::smallint, 'Alur end-to-end: request disetujui, RFQ, seleksi & konfirmasi, lalu PO/SO disetujui.', 'Seed 025'),
  (14::smallint, 'Report di View Report tertulis "Belum ada". Apa yang dilakukan?', jsonb_build_array('Ulang seluruh proses PO', 'Klik Generate & Lihat PDF atau tombol buat ulang di baris itu', 'Hubungi vendor', 'Hapus PO'), 1::smallint, 'PDF gagal dibuat saat transaksi; generate ulang dari View Report.', 'Seed 025'),

  -- Modul 15 · Gudang, Delivery to Site & Serah Terima
  (15::smallint, 'Siapa yang mencatat barang masuk dari vendor di gudang HO?', jsonb_build_array('Pemohon REQ', 'Petugas gudang HO dengan PIC TV', 'Approver APO', 'Storeman site'), 1::smallint, 'Terima dari Vendor dilakukan pemegang PIC TV.', 'Seed 025'),
  (15::smallint, 'Vendor baru mengirim sebagian barang dari PO. Bagaimana mencatatnya?', jsonb_build_array('Tunggu sampai lengkap', 'Isi qty yang diterima saja; penerimaan boleh parsial dan sisa tetap terbuka', 'Tolak PO', 'Buat PO baru'), 1::smallint, 'Penerimaan boleh bertahap; sisa qty tetap terbuka sampai lunas.', 'Seed 025'),
  (15::smallint, 'Bagaimana halaman Delivery to Site menentukan peran (pengirim/penerima) dan project?', jsonb_build_array('Dipilih manual oleh user', 'Otomatis dari tag Author setelah scan wajah / QR Badge', 'Dari nomor HP', 'Dari email'), 1::smallint, 'Identitas diverifikasi scan wajah/QR Badge, lalu peran & project dibaca dari tag Author.', 'Seed 025'),
  (15::smallint, 'Format tag Author untuk storeman yang menerima kiriman di project 101 adalah…', jsonb_build_array('TV-101', 'Penerima barang 101', 'REQ-101', 'Monitoring 101'), 1::smallint, 'Tag lapangan: "Penerima barang <Proj>", "Pengirim barang <Proj>", "Serah Terima Barang <Proj>".', 'Seed 025'),
  (15::smallint, 'Penerima di site tidak bisa lanjut setelah scan. Penyebab paling umum?', jsonb_build_array('PO belum terbit', 'GPS belum aktif atau posisi di luar lokasi site', 'Vendor belum konfirmasi', 'Password salah'), 1::smallint, 'GPS wajib aktif dan posisi harus di lokasi site.', 'Seed 025'),
  (15::smallint, 'Setelah penerima klik Simpan Penerimaan, barang tercatat sebagai…', jsonb_build_array('Handover', 'Stok OnHand di site', 'Retur', 'Proses Order'), 1::smallint, 'Barang yang diterima di site menjadi stok OnHand site.', 'Seed 025'),
  (15::smallint, 'Saat Serah Terima Barang ke end user, siapa yang scan wajah / QR Badge di akhir?', jsonb_build_array('Storeman sendiri', 'End user penerima barang', 'Approver APO', 'Vendor'), 1::smallint, 'Tombol Serah Terima (Scan Penerima): end user penerima yang scan wajah/QR Badge.', 'Seed 025'),
  (15::smallint, 'Mengapa Serah Terima Barang wajib memilih Project (Operational) dan No. WO?', jsonb_build_array('Untuk menghitung PPN', 'Supaya serah terima otomatis muncul di Daily Report Operational WO tersebut dan biaya per WO akurat', 'Untuk mengirim email ke vendor', 'Tidak wajib'), 1::smallint, 'Serah terima terhubung ke WO Operational dan tampil di Daily Report WO itu.', 'Seed 025'),
  (15::smallint, 'Pada Kembalikan Barang (retur), siapa yang scan untuk menerima barang kembali?', jsonb_build_array('End user', 'Petugas Gudang', 'Vendor', 'Pemohon REQ'), 1::smallint, 'Storeman tercatat sebagai penyerah, Petugas Gudang yang scan sebagai penerima.', 'Seed 025'),
  (15::smallint, 'Di tab Laporan Stok Monitoring Barang, "Sudah Handover" berarti…', jsonb_build_array('Barang masih di vendor', 'Barang yang sudah diserahkan ke end user (memperhitungkan retur)', 'Barang di gudang HO', 'Barang yang ditolak'), 1::smallint, 'Laporan Stok menampilkan Sedang Proses Order, OnHand di Site, dan Sudah Handover.', 'Seed 025'),
  (15::smallint, 'Wajah tidak dikenali saat scan di Delivery to Site. Solusinya?', jsonb_build_array('Lewati verifikasi', 'Gunakan Scan QR Badge, atau minta HR mengulang Face Enrollment', 'Pakai akun teman', 'Matikan GPS'), 1::smallint, 'Alternatif resmi adalah QR Badge; enrollment wajah diulang oleh HR.', 'Seed 025'),
  (15::smallint, 'Stok site di Monitoring tidak sesuai fisik. Apa yang dicek lebih dulu?', jsonb_build_array('Harga PO', 'Kiriman yang belum dikonfirmasi penerima dan Riwayat Retur', 'Data vendor', 'Kode PIC MR'), 1::smallint, 'Kiriman belum dikonfirmasi dan retur adalah penyebab selisih yang paling umum.', 'Seed 025')
) v(module_no, question, options, answer_idx, explanation, created_by)
where not exists (select 1 from finance.training_question q where q.module_no = v.module_no);

-- ---------- 4. checklist praktik SMMS (draft) ----------
insert into finance.training_check_item (module_no, seq, label)
select v.* from (values
  (11::smallint, 1::smallint, 'Mencari item di Master Resources berdasarkan kelompok & spesifikasi'),
  (11::smallint, 2::smallint, 'Menambah item baru dengan kelompok, spesifikasi, ukuran, dan satuan yang konsisten'),
  (11::smallint, 3::smallint, 'Membedakan item Material / Consumables / Tools / ServiceOrder dengan benar'),
  (11::smallint, 4::smallint, 'Memastikan item baru bisa dipilih di Form Permintaan'),
  (12::smallint, 1::smallint, 'Mengisi pembebanan biaya (project/non-project, jenis biaya, WO, fungsi) dengan benar'),
  (12::smallint, 2::smallint, 'Menambah item, qty, satuan, durasi sewa (bila Tools), dan foto referensi'),
  (12::smallint, 3::smallint, 'Mengirim request dan menemukan Ref No & PDF-nya'),
  (12::smallint, 4::smallint, 'Mereview / menyetujui / menolak request (RR/AR) dari Portal atau Digital Badge'),
  (12::smallint, 5::smallint, 'Melacak status request di Monitoring Barang → Status Proses'),
  (13::smallint, 1::smallint, 'Meregistrasi vendor baru dan memprosesnya sampai aktif (RV/AV)'),
  (13::smallint, 2::smallint, 'Membuat RFQ dari request Disetujui dan mengundang vendor'),
  (13::smallint, 3::smallint, 'Menginput penawaran manual untuk vendor yang diundang'),
  (13::smallint, 4::smallint, 'Memilih pemenang dengan justifikasi di Seleksi Vendor RFQ'),
  (13::smallint, 5::smallint, 'Menyetujui seleksi (ASV) dan memeriksa status konfirmasi vendor'),
  (14::smallint, 1::smallint, 'Mengajukan PO/SO dari paket yang sudah dikonfirmasi vendor'),
  (14::smallint, 2::smallint, 'Menyetujui PO/SO (APO) dari Portal atau Digital Badge'),
  (14::smallint, 3::smallint, 'Memvalidasi keaslian PO/SO dengan scan QR (po-validate)'),
  (14::smallint, 4::smallint, 'Membuka / membuat ulang PDF PO/SO di View Report'),
  (15::smallint, 1::smallint, 'Mencatat Terima dari Vendor di gudang HO, termasuk penerimaan parsial'),
  (15::smallint, 2::smallint, 'Mengirim barang ke site di Delivery to Site (Pengirim)'),
  (15::smallint, 3::smallint, 'Menerima kiriman di site dengan GPS aktif dan foto (Penerima)'),
  (15::smallint, 4::smallint, 'Serah terima ke end user dengan Project & No. WO serta scan penerima'),
  (15::smallint, 5::smallint, 'Mengembalikan barang (retur) dengan scan Petugas Gudang'),
  (15::smallint, 6::smallint, 'Membaca Laporan Stok & Riwayat Retur di Monitoring Barang')
) v(module_no, seq, label)
where not exists (select 1 from finance.training_check_item i where i.module_no = v.module_no);
