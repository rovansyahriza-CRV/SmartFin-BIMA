# SmartFin BIMA

Smart Financial System BIMA. Sistem ini terintegrasi dengan **SMMS** (material & jasa) dan **Fusion4 SmartGate** (SDM & payroll), dan semuanya ada di satu project Supabase: `nhmpwjriextmbotmvvbu`.

- Alur sistem (whiteboard): https://claude.ai/artifact/AT32YFAykZEzGiNaGHf5Y8
- Dummy page dashboard: https://claude.ai/artifact/BoqyjLuW8tmcnaASCrgLzT

## Struktur database

| Schema | Isi |
|---|---|
| `public` | Tabel SMMS & Fusion4 (sudah ada) |
| `operational` | Proyek, kontrak, BOQ, Work Order (sudah ada) |
| `finance` | **Baru**: COA, budget, jurnal, AP |

## Fase 1: AP + Budget vs Actual

| File | Isi | Status |
|---|---|---|
| `sql/migrations/001_finance_foundation.sql` | Schema finance, COA, budget, jurnal, invoice, jadwal bayar, view 3-way match & Budget vs Actual | ✅ Sudah dijalankan (26 Nov 2026) |
| `sql/migrations/002_auto_journal.sql` | Trigger jurnal otomatis (penerimaan vendor, serah terima, retur, invoice, pembayaran) + backfill | ✅ Sudah dijalankan (26 Nov 2026) |
| `sql/migrations/003_fixed_asset.sql` | Register aset tetap per unit (otomatis dari SMMS) + penyusutan bulanan | ✅ Sudah dijalankan (26 Nov 2026) |
| `sql/migrations/004_auth_api.sql` | Login SmartFin (PIC = menu, Author = approval) + API `fin_*` untuk halaman web | ✅ Sudah dijalankan (26 Nov 2026) |
| `sql/migrations/005_payment.sql` | Rekening bank, termin vendor, jadwal & approval pembayaran (APY), biaya tambahan invoice | ✅ Sudah dijalankan (27 Nov 2026) |
| `sql/migrations/006_documents.sql` | Checklist & upload dokumen invoice (Gate A uang muka, Gate B invoice), invoice HOLD kalau dokumen belum lengkap | ✅ Sudah dijalankan (27 Nov 2026) |
| `sql/migrations/007_payment_doc_hold.sql` | Pembayaran HOLD kalau dokumen belum lengkap, hand over dihitung sebagai bukti terima site | ✅ Sudah dijalankan (27 Nov 2026) |
| `sql/migrations/008_cash.sql` | Petty cash site, pengeluaran langsung tanpa PO, kasbon karyawan, hak akses FIN-PC & APC | ✅ Sudah dijalankan (27 Nov 2026) |
| `sql/migrations/009_bank.sql` | Saldo awal rekening (cut-off manual), mutasi bank lain-lain, rekonsiliasi bulanan | ✅ Sudah dijalankan (27 Nov 2026) |
| `sql/migrations/010_reports.sql` | Menu Laporan (PIC FIN-RPT): neraca saldo, buku besar, laba rugi + per proyek, neraca, arus kas, detail jurnal | ✅ Sudah dijalankan (27 Nov 2026) |
| `sql/migrations/011_ar.sql` | Piutang klien (PIC FIN-AR, approve PJ): invoice dari SMS approved + manual, retensi, PPN/PPh per invoice, penerimaan ke bank | ✅ Sudah dijalankan (27 Nov 2026) |
| `sql/migrations/012_payroll.sql` | Payroll (PIC FIN-PR): jurnal gaji bulanan dari Fusion4 dengan alokasi proyek, pembayaran THP / BPJS / PPh 21 (approve APY) | ✅ Sudah dijalankan (27 Nov 2026) |
| `sql/migrations/013_asset_disposal.sql` | Pelepasan aset tetap (dijual / dihapus): diajukan FIN-AST, disetujui PJ, jurnal laba/rugi | ✅ Sudah dijalankan (27 Nov 2026) |
| `sql/migrations/014_bank_fin_jv.sql` | Menu Bank bisa dibuka FIN-JV (approver PJ tidak perlu FIN-AP); input tetap FIN-AP | ✅ Sudah dijalankan (27 Nov 2026) |
| `sql/migrations/015_tax.sql` | Menu Pajak (PIC FIN-TAX): rekap PPN (masa = tanggal faktur), PPh 21, PPh 23, PPh dipotong klien, tanggal faktur | ✅ Sudah dijalankan (27 Nov 2026) |
| `sql/migrations/016_funding.sql` | Pendanaan: pinjaman bank / non-bank (modal kerja, leasing), jadwal angsuran, bunga per proyek, arus kas pendanaan | ✅ Sudah dijalankan (28 Nov 2026) |
| `sql/migrations/017_voucher_signature.sql` | Bukti Bank Keluar (BBK) PDF dengan QR tanda tangan digital + halaman verifikasi publik `verifikasi.html` | ✅ Sudah dijalankan (28 Nov 2026) |
| `sql/migrations/018_invoice_cancel_recheck.sql` | Hutang Vendor: batalkan invoice yang belum di-approve, cek ulang status, cek ulang otomatis saat penerimaan SMMS berubah | ✅ Sudah dijalankan (28 Nov 2026) |
| `sql/migrations/019_training.sql` | Training & Sertifikat: sesi per modul, post-test pilihan ganda dinilai otomatis + checklist praktik, bank soal, sertifikat ber-QR otomatis, gerbang approval per modul | ✅ Sudah dijalankan (29 Nov 2026) |
| `sql/migrations/020_training_access.sql` | Beri akses dari sertifikat: daftar "Lulus, belum punya kode", tombol Beri akses (super admin) yang menambah kode modul ke PIC/Author tanpa mengubah kode lain, riwayat pemberian akses | ✅ Sudah dijalankan (29 Nov 2026) |
| `sql/migrations/021_fin_super.sql` | Super admin SmartFin pakai kode `FIN-SUPER` (akun 70, 21 CRV, 79 BOD). Token `ALL` di PIC/Author (milik SMMS/Fusion4) tidak lagi dibaca SmartFin | ✅ Sudah dijalankan (29 Nov 2026) |
| `sql/migrations/022_fin_super_zulkifli.sql` | Koreksi 021: cabut `FIN-SUPER` dari akun 70 (Zulkifli), PIC kembali `ALL` saja. Super admin SmartFin = 21 (CRV) dan 79 (BOD) | ✅ Sudah dijalankan (29 Nov 2026) |

### Rencana jurnal otomatis (migration 002)

| Event | Debit | Kredit |
|---|---|---|
| Barang diterima dari vendor (`vendorReceiving`) | 1-1600 Persediaan Material di Site | 2-1150 Hutang Belum Ditagih |
| Invoice vendor cocok (3-way match) | 2-1150 Hutang Belum Ditagih + 1-1400 PPN Masukan | 2-1100 Hutang Usaha (dan 2-1410 PPh 23 untuk jasa) |
| Pembayaran vendor | 2-1100 Hutang Usaha | 1-1200 Bank |
| Serah terima ke end user (`endUserReceiving`) | 5-1100 Beban Material Proyek | 1-1600 Persediaan Material di Site |

Semua jurnal otomatis masuk sebagai **DRAFT**. Jurnal baru berstatus POSTED setelah di-approve Finance lewat `finance.post_journal()`, dan fungsi itu menolak jurnal yang tidak balance.

| Retur material dari end user (`materialReturn`) | 1-1600 Persediaan | 5-1100 Beban Material Proyek |
| DP dibayar sebelum invoice | 1-1500 Uang Muka Vendor | 1-1200 Bank |

Klasifikasi saat barang diterima dari vendor:

| Jenis | Penanda | Akun debit |
|---|---|---|
| Material, Consumables, Coating, dll | — | 1-1600 Persediaan |
| Service Order | DocType SO | 5-1200 Beban Jasa / Sewa |
| Tools / Heavy Equipment **sewa** | `Duration` di Request terisi | 5-1200 Beban Jasa / Sewa |
| Tools / Heavy Equipment **beli**, harga/unit ≥ batas kapitalisasi | `Duration` kosong | 1-2100 Aset Tetap |
| Tools / Heavy Equipment **beli**, harga/unit < batas kapitalisasi | `Duration` kosong | 5-1250 Beban Peralatan Kecil |

Batas kapitalisasi disimpan di `finance.setting` (key `capitalization_threshold`), saat ini 0 dan **wajib ditetapkan akuntan**. Register aset & penyusutan bulanan: migration 003.

Kalau data SMMS diedit atau dihapus: jurnal yang masih DRAFT ikut diperbarui atau di-VOID, sedangkan jurnal yang sudah POSTED tidak diubah. Untuk yang POSTED, sistem membuat jurnal penyesuaian sebesar selisihnya. Error di trigger tidak pernah menggagalkan transaksi SMMS; error dicatat di `finance.auto_journal_error`.

### Asumsi yang perlu dikonfirmasi

1. `request.PROJECTID` (14, 15, 901) = `operational.projects.code` ('014', '015', '901'). Kolom `smms_project_id` di projects masih kosong.
2. Nilai komitmen PO memakai subtotal sebelum PPN.
3. Penanda sewa vs beli untuk Tools/Heavy Equipment = kolom `Duration` di Request (dikonfirmasi 26 Nov 2026).
4. Nomor & nama akun COA masih contoh dan **wajib direview akuntan/konsultan pajak**.

### Register aset & penyusutan (migration 003)

1. Tools/HE yang **dibeli** dan masuk Aset Tetap: saat diterima di SMMS, SmartFin otomatis membuat **1 kartu aset per unit** dengan status `PERLU_DILENGKAPI`. Datanya ditarik dari SMMS: item, kode item, PO, vendor, tanggal terima, harga, proyek, dan site.
2. Finance mengisi **kategori** (KEL1–KEL4, yang memberi umur default), lalu bisa mengubah umur, nilai sisa, dan metode. Setelah lengkap, status otomatis jadi `AKTIF`.
3. Penyusutan mulai **bulan berikutnya** setelah tanggal terima. Jalankan `finance.run_depreciation('YYYY-MM-01')` tiap akhir bulan; aman dijalankan ulang. Hasilnya jurnal DRAFT: Dr 6-1300 Beban Penyusutan / Cr 1-2900 Akumulasi, per proyek.
4. Kalau qty penerimaan di SMMS dikurangi atau dihapus: unit yang belum disusutkan ikut dihapus, sedangkan unit yang sudah disusutkan ditandai `PERLU_DICEK`.

Umur KEL1–KEL4 (4/8/16/20 tahun) mengacu ke kelompok harta fiskal UU PPh. Penggolongan tiap alat dan umur komersialnya **wajib dicek akuntan**.

### Hak akses SmartFin (migration 004)

Diatur lewat `paswordTbl`, dengan pola yang sama seperti modul Operational:

| Kolom | Kode | Arti |
|---|---|---|
| PIC (menu) | `FIN` | Dashboard |
| | `FIN-AP` | Hutang vendor & invoice, input menu Bank |
| | `FIN-JV` | Jurnal; bisa membuka menu Bank untuk approval PJ (migration 014) |
| | `FIN-BVA` | Budget vs Actual / RAB |
| | `FIN-AST` | Aset tetap |
| | `FIN-AR` | Piutang klien: invoice ke klien & penerimaan uang (migration 011) |
| | `FIN-PR` | Payroll: jurnal gaji dari Fusion4, alokasi proyek, pembayaran gaji/BPJS/PPh 21 (migration 012). Pemegang `FIN-AP` hanya melihat total, tanpa rincian per karyawan |
| | `FIN-TAX` | Rekap pajak per masa + melengkapi nomor/tanggal faktur (migration 015) |
| | `FIN-RPT` | Laporan keuangan: neraca saldo, buku besar, laba rugi, neraca, arus kas (migration 010) |
| | `FIN-PC` | Kas & Kasbon: pemegang kas site input nota, ajukan isi kas / kasbon (migration 008) |
| | `FIN-ALL` | Semua menu SmartFin |
| PIC | `FIN-SUPER` | **Super admin SmartFin**: semua menu + semua approval (AI, PJ, AB, APY, APC) + admin training, bebas gerbang training. Dipegang akun 21 (CRV) dan 79 (BOD) (akun 70 dicabut di migration 022). `ALL` di PIC/Author adalah kode SMMS/Fusion4 dan **tidak** dibaca SmartFin sejak migration 021 |
| Author (approval) | `AI` / `AI-014` | Approve invoice, untuk semua proyek atau hanya proyek 014 |
| | `PJ` / `PJ-014` | Posting jurnal, approve saldo awal / mutasi bank / rekonsiliasi (migration 009), approve invoice klien & penerimaan per proyek (migration 011), approve pelepasan aset (migration 013) |
| | `AB` | Approve budget/RAB |
| | `APY` | Approve pembayaran vendor, isi kas site, pengeluaran langsung, kasbon, pembayaran gaji/BPJS/PPh 21 (migration 012) |
| | `APC` / `APC-014` | Approve nota petty cash & nota kasbon (migration 008) |

Web hanya memanggil fungsi `public.fin_*`. Setiap fungsi mengecek token sesi (8 jam), PIC, dan Author di server, sedangkan tabel `finance` tetap tertutup untuk akses langsung.

## Halaman web

| File | Isi |
|---|---|
| `index.html` | Login + halaman Dashboard, Hutang Vendor, Jurnal, Budget vs Actual, Aset Tetap |
| `app.js` | Logika halaman. Semua data lewat API `fin_*`, hanya memakai publishable key |
| `style.css` | Tampilan (warna BIMA) |

Menu yang muncul mengikuti PIC akun. Tombol approval (Posting, Approve) hanya muncul untuk pemegang Author yang sesuai, dan tetap dicek ulang di server.

### Pembayaran vendor (migration 005)

| Termin di RFQ | Jadwal otomatis |
|---|---|
| Before Delivery | Uang muka 100% saat PO/SO Approved |
| Partial (DP x%) | Uang muka x% saat PO Approved, sisanya saat invoice approve |
| Net N / N Days | Pelunasan saat invoice approve, jatuh tempo = tanggal invoice + N hari |
| After Received | Pelunasan, jatuh tempo = tanggal invoice |
| Back to Back | Pelunasan tanpa tanggal, ditandai "menunggu klien" |

- Kalau satu vendor mengirim termin lebih dari sekali, yang dipakai adalah kiriman **terakhir**.
- Uang muka yang sudah dibayar otomatis memotong hutang saat invoice di-approve. Uang muka yang belum dibayar dibatalkan dan digabung ke pelunasan.
- Alur bayar: pemegang **APY** menyetujui, lalu PIC FIN-AP menandai **lunas** dengan memilih rekening, tanggal, dan nomor bukti. Approver dan pembayar boleh orang yang sama. Kalau dibayar sebagian, sisanya otomatis jadi jadwal baru.
- Rekening bank dikelola di menu **Bank**. Tiap rekening otomatis mendapat sub-akun COA `1-12xx`.
- Invoice bisa memuat **biaya mobilisasi / jasa lain**. Biaya ini langsung jadi beban 5-1200, dan totalnya tidak boleh melebihi penawaran vendor di RFQ.
- Perbaikan: `ALL` di kolom PIC sekarang juga memberi semua level approval (super admin). Sejak migration 021 diganti kode `FIN-SUPER`.

### Dokumen invoice & uang muka (migration 006)

Checklist dokumen dipilih otomatis dari termin dan jenis PO/SO. Dokumen dari SMMS dicentang sendiri, sisanya diupload ke Google Drive lewat bridge Apps Script yang sama dengan SMMS.

**Gate A – sebelum uang muka disetujui (APY)**

| Dokumen | Status |
|---|---|
| PO / SO approved | Otomatis dari SMMS |
| Invoice DP / Proforma vendor | Wajib |
| Jaminan Uang Muka (penerbit, nomor, nilai, berlaku s/d) | Wajib (bisa dimatikan lewat setting `dp_bond_required`) |
| Faktur Pajak DP | Opsional |
| Kwitansi | Opsional |

Serah terima belum diminta di tahap uang muka.

**Gate B – sebelum invoice di-approve (AI)**

| Dokumen | Status |
|---|---|
| PO / SO approved | Otomatis dari SMMS |
| Surat jalan vendor | Otomatis dari SMMS (khusus PO) |
| Bukti terima site | Otomatis dari SMMS (khusus PO) |
| Invoice asli vendor | Wajib |
| Faktur Pajak | Wajib kalau ada PPN |
| Timesheet / Laporan pekerjaan | Wajib untuk SO |
| Kwitansi | Opsional |

- Dokumen wajib belum lengkap: invoice berstatus **HOLD**, dan uang muka tidak bisa disetujui. Begitu lengkap, status pindah sendiri ke MATCHED.
- Dokumen tidak bisa dihapus setelah invoice / uang muka disetujui.
- **Pembayaran ikut HOLD (migration 007):** jadwal pelunasan tidak bisa disetujui APY maupun ditandai lunas selama checklist Gate B invoice-nya belum lengkap (berlaku juga untuk invoice lama). Uang muka memakai Gate A.
- Bukti terima site dianggap ada kalau sudah ada Site Receiving **atau** Hand over di SMMS. Kalau belum, checklist menampilkan no. surat jalan dan site tujuan yang belum dikonfirmasi.
- File maksimal 10 MB. Bridge Drive (Apps Script "BIMA Drive Bridge") menyimpan dokumen di `SMMS-BIMA-Files/finance/yyyy-MM` **tanpa** link publik, jadi hanya akun yang diberi akses ke folder `finance` yang bisa membuka file.

### Kas & Kasbon (migration 008)

| Alur | Siapa | Jurnal otomatis |
|---|---|---|
| Kas site baru (plafon & batas per nota diisi manual) | FIN-AP | Sub-akun `1-11xx` dibuat otomatis |
| Isi kas site dari bank HO | Diajukan pemegang kas / FIN-AP → **APY** → FIN-AP tandai dibayar | Dr Kas Site / Cr Bank |
| Nota kas site + foto nota | Pemegang kas (FIN-PC) → **APC** | Dr Beban (+PPN Masukan) / Cr Kas Site |
| Pengeluaran langsung tanpa PO (listrik, sewa, BPJS, reimburse) | FIN-AP + nota/tagihan → **APY** → dibayar | Dr Beban (+PPN) / Cr Bank (+Hutang PPh 23) |
| Kasbon karyawan | Karyawan / pemegang kas / FIN-AP → **APY** → dibayar | Dr Uang Muka Karyawan `1-1700` / Cr Bank |
| Nota kasbon + foto nota | Penerima kasbon → **APC** | Dr Beban / Cr Uang Muka Karyawan |
| Tutup kasbon | FIN-AP | Sisa dikembalikan: Dr Bank / Cr 1-1700 · kekurangan dibayar: Dr 1-1700 / Cr Bank |

- Nota di atas **batas per nota** ditolak (harus lewat PO di SMMS). Nota juga ditolak kalau saldo kas tidak cukup.
- Isi kas tidak boleh membuat saldo melebihi **plafon**; form isi kas otomatis menyarankan nilai sampai plafon.
- Foto nota wajib (faktur pajak wajib kalau ada PPN). Tanpa dokumen, nota tidak bisa disetujui APC dan pengeluaran langsung HOLD.
- Pemegang kas (hanya FIN-PC) cuma melihat kas, nota, dan kasbon miliknya. FIN-AP, APC, dan APY melihat semuanya.
- Nota yang disetujui dan pengeluaran langsung yang dibayar masuk ke **komitmen & realisasi Budget vs Actual** proyeknya.

### Saldo awal, mutasi & rekonsiliasi bank (migration 009)

Ada di menu **Bank** (PIC FIN-AP). Semua diinput **FIN-AP** dan disetujui **PJ**; begitu disetujui, jurnalnya langsung POSTED.

| Jenis | Jurnal |
|---|---|
| Saldo awal (tanggal cut-off diisi manual, 1x per rekening) | Dr Bank / Cr 3-9000 Ekuitas Saldo Awal |
| Biaya admin bank | Dr 6-1400 / Cr Bank |
| Bunga / jasa giro | Dr Bank / Cr 4-9100 |
| Pajak bunga (PPh final dipotong bank) | Dr 6-1410 / Cr Bank |
| Transfer antar rekening sendiri | Dr Bank tujuan / Cr Bank asal |
| Uang masuk / keluar lain | Bank vs akun lawan yang dipilih (bukan akun kas/bank) |

- Mutasi bertanggal sebelum tanggal saldo awal ditolak. Mutasi yang sudah disetujui tidak bisa ditolak; koreksi dengan mutasi baru.
- **Rekonsiliasi**: FIN-AP isi saldo akhir rekening koran per tanggal, SmartFin menghitung selisih dengan saldo jurnal sampai tanggal itu. PJ menyetujui kalau selisih 0, atau kalau selisihnya sudah diberi penjelasan.

### Laporan keuangan (migration 010)

Satu menu **Laporan** (PIC `FIN-RPT`; `ALL` dan `FIN-ALL` otomatis termasuk) dengan tab, filter periode, filter proyek, dan tombol **Ekspor Excel** (.xlsx).

| Tab | Isi |
|---|---|
| Neraca Saldo | Saldo awal, debit, kredit, saldo akhir per akun + cek seimbang |
| Buku Besar | Mutasi satu akun dengan saldo berjalan; klik baris untuk melihat jurnalnya |
| Laba Rugi | Pendapatan, beban pokok proyek (5-xxxx), laba kotor, beban usaha (6-xxxx), laba bersih + ringkasan margin per proyek |
| Neraca | Aset, liabilitas, ekuitas per tanggal akhir, termasuk laba ditahan dan laba tahun berjalan + cek seimbang |
| Arus Kas | Saldo kas & bank awal, arus kas operasi / investasi / pendanaan / setoran saldo awal, saldo akhir + rincian |

- Jurnal VOID tidak pernah dihitung. Jurnal DRAFT ikut dihitung kalau "Termasuk jurnal DRAFT" dicentang; matikan untuk angka final (hanya POSTED).
- Klik akun di Neraca Saldo, Laba Rugi, atau Neraca untuk membuka Buku Besar akun itu.
- Filter proyek memakai proyek di baris jurnal; neraca per proyek wajar tidak seimbang.


### Piutang klien (migration 011)

Menu **Piutang Klien (AR)**: diinput PIC `FIN-AR`, disetujui Author `PJ` (atau `PJ-<kode proyek>`). Pemegang `FIN-JV` + PJ juga bisa membuka menu untuk approve. Begitu disetujui, jurnal langsung POSTED.

- **Dasar tagihan**: SMS berstatus APPROVED di SMMS operational (nilai diambil dari item SMS, tidak bisa diketik ulang) ditambah baris manual. Satu SMS hanya bisa masuk satu invoice; kalau invoice ditolak, SMS-nya dilepas dan bisa ditagih lagi.
- **Nomor invoice** otomatis `INV/BIMA/yyyy/mm/nnn` kalau dikosongkan.
- **Retensi** (% per invoice progress) dicatat di 1-1310 Piutang Retensi, lalu dicairkan lewat invoice jenis *Pencairan retensi* (tidak boleh melebihi sisa retensi proyek).
- **Pajak dipilih per invoice**, dasar = nilai yang jatuh tagih (DPP − retensi):

| Pilihan | Perlakuan |
|---|---|
| PPN WAPU | Dicatat untuk faktur, tidak ditagih dan tidak dijurnal (klien yang setor) |
| PPN dipungut BIMA | Ikut ditagih, Cr 2-1500 PPN Keluaran |
| PPh 23 | Dipotong klien saat bayar → Dr 1-1450 PPh 23 Dibayar Dimuka |
| PPh 4(2) | Dipotong klien saat bayar → Dr 6-1420 Beban PPh Final Jasa Konstruksi |

- **Jurnal invoice**: Dr 1-1300 Piutang Usaha + Dr 1-1310 Piutang Retensi / Cr 4-1000 Pendapatan Kontrak + Cr 2-1500 (PPN dipungut BIMA). Pencairan retensi: Dr 1-1300 / Cr 1-1310.
- **Penerimaan**: FIN-AR isi uang masuk ke rekening + PPh yang dipotong klien; PJ menyetujui → Dr Bank + Dr PPh / Cr 1-1300. Status invoice otomatis *Dibayar sebagian* / *Lunas*. Penerimaan tidak boleh melebihi sisa piutang (termasuk yang masih menunggu PJ).
- No. faktur pajak bisa dilengkapi setelah invoice disetujui (buka detail invoice).

### Payroll dari Fusion4 (migration 012)

Menu **Payroll** (PIC `FIN-PR`) membaca hasil *Proses Payroll Bulanan* Fusion4 (`payrollBulananTbl`) per bulan.

1. **Alokasi proyek**: default 100% ke proyek internal sesuai Divisi karyawan (901 Direksi, 902 Business Development, 903 HR, 904 Supply Chains, 905 Operation). Klik **Atur** untuk membagi karyawan ke beberapa proyek, misalnya 60% 014 + 40% 015. Total harus 100%.
2. **Buat jurnal**: satu jurnal per bulan (tanggal akhir bulan), diringkas per akun & proyek tanpa nama karyawan, masuk DRAFT, lalu diposting PJ di menu Jurnal.

| Baris | Akun |
|---|---|
| Karyawan di proyek klien | Dr 5-1300 Beban Tenaga Kerja Proyek (bruto + BPJS perusahaan) |
| Karyawan di proyek internal | Dr 6-1000 Beban Gaji Overhead (bruto) + Dr 6-1100 Beban BPJS Perusahaan |
| Uang kompensasi PKWT | Dr 6-1200 |
| Kewajiban | Cr 2-1300 Hutang BPJS (karyawan + perusahaan), Cr 2-1400 Hutang PPh 21, Cr 2-1200 Hutang Gaji (THP) |

3. Payroll diproses ulang di Fusion4 atau alokasi diubah → **Perbarui jurnal**. Jurnal DRAFT diganti; jurnal yang sudah POSTED dibuatkan jurnal penyesuaian sebesar selisihnya.
4. **Pembayaran** (setelah jurnal POSTED): FIN-PR klik **Bayar** untuk THP, BPJS, atau PPh 21; APY menyetujui → Dr Hutang Gaji/BPJS/PPh 21 / Cr Bank, langsung POSTED. Tidak boleh melebihi sisa hutang periode itu.

Jurnal ditolak kalau ada potongan gaji di luar BPJS & PPh 21 (belum didukung) atau ada divisi yang tidak punya proyek internal (atur alokasinya dulu).

### Pelepasan aset tetap (migration 013)

Di menu **Aset Tetap**, tombol **Lepas** di tiap aset (PIC `FIN-AST`) untuk aset yang **dijual** atau **dihapus** (rusak / hilang). Author `PJ` / `PJ-<proyek>` menyetujui di tabel *Pelepasan Aset*.

- Syarat: penyusutan sudah dijalankan sampai bulan sebelum tanggal pelepasan (kalau aset masih AKTIF), supaya nilai buku benar.
- Saat disetujui: nilai buku dihitung ulang, status aset jadi DIJUAL / DIHAPUS (tidak disusutkan lagi, tidak bisa diedit), jurnal langsung POSTED.

| Jenis | Jurnal |
|---|---|
| Dijual | Dr Bank (harga + PPN) + Dr 1-2900 Akumulasi / Cr 1-2100 Aset Tetap + Cr 2-1500 PPN Keluaran; selisih harga jual vs nilai buku → Cr 4-9200 Laba atau Dr 6-1500 Rugi Pelepasan Aset |
| Dihapus | Dr 1-2900 Akumulasi + Dr 6-1500 Rugi (nilai buku) / Cr 1-2100 Aset Tetap |

### Rekap pajak (migration 015)

Menu **Pajak** (PIC `FIN-TAX`) menampilkan rekap per masa (bulan) dari transaksi SmartFin, plus **Ekspor Excel** (sheet Ringkasan, PPN Keluaran, PPN Masukan, PPN WAPU, PPh 23 dipotong BIMA, PPh dipotong klien). Ini bahan lapor SPT, belum file impor Coretax / e-Faktur / e-Bupot.

| Bagian | Sumber | Masa |
|---|---|---|
| PPN Keluaran | Invoice klien PPN dipungut BIMA, penjualan aset ber-PPN | Tanggal faktur pajak |
| PPN Masukan | Invoice vendor, nota kas, pengeluaran langsung ber-PPN | Tanggal faktur pajak |
| PPN WAPU | Invoice klien yang PPN-nya dipungut klien (informasi) | Tanggal faktur pajak |
| PPh 21 | Payroll Fusion4 + setoran PPh 21 di menu Payroll | Bulan payroll |
| PPh 23 dipotong BIMA | Invoice vendor jasa, pengeluaran langsung | Tanggal invoice / bayar |
| PPh 23 / 4(2) dipotong klien | Penerimaan invoice klien | Tanggal terima |
| PPh final bunga | Mutasi bank pajak bunga | Tanggal mutasi |

- Kalau tanggal faktur belum diisi, masa sementara memakai tanggal transaksi dan barisnya ditandai **belum diisi**. Klik **Isi faktur** untuk melengkapi nomor & tanggal faktur (FIN-TAX untuk semua dokumen; FIN-AP / FIN-AR / FIN-AST untuk dokumen modulnya sendiri).
- Tabel **Saldo Akun Pajak** menunjukkan saldo PPN Keluaran, PPN Masukan, Hutang PPh 21, Hutang PPh 23, dan PPh 23 Dibayar Dimuka per akhir masa (jurnal POSTED) untuk cek setoran.

### Pendanaan (migration 016)

Menu **Pendanaan** (input `FIN-AP`; bisa dilihat `FIN-JV`) untuk pinjaman **bank** dan **non-bank**, jenis **modal kerja**, **leasing**, atau lainnya. Setiap pinjaman punya **kode proyek** (proyek klien atau internal 901–905); bunga & biaya dibebankan ke proyek itu.

| Langkah | Diinput | Disetujui | Jurnal (langsung POSTED) |
|---|---|---|---|
| Register pinjaman baru | FIN-AP | PJ proyek | — (jadwal angsuran dibuat otomatis) |
| Register pinjaman **berjalan** (sisa pokok per cut-off) | FIN-AP | PJ proyek | Dr 3-9000 Ekuitas Saldo Awal / Cr hutang pinjaman |
| Pencairan | FIN-AP | PJ proyek | Dr Bank (atau akun lain, mis. 2-1100 kalau leasing dibayar langsung ke vendor) + Dr 6-1610 provisi / Cr hutang pinjaman |
| Angsuran | FIN-AP | APY proyek | Dr hutang pinjaman (pokok) + Dr 6-1600 bunga + Dr 6-1610 denda/biaya / Cr Bank + Cr 2-1410 PPh 23 bunga (non-bank) |
| Biaya lain | FIN-AP | APY proyek | Dr 6-1610 / Cr Bank |

- Akun hutang: **2-1600** Hutang Bank, **2-1610** Hutang Pinjaman Non-Bank, **2-1700** Hutang Leasing.
- Metode jadwal: **Anuitas**, **Flat**, **Bunga saja (pokok di akhir)**, atau **Manual** (angsuran diisi sesuai tagihan / rekening koran, cocok untuk KMK rekening koran). Nilai angsuran tetap bisa disesuaikan dengan tagihan aktual.
- Pencairan tidak boleh melebihi plafon; pokok angsuran tidak boleh melebihi sisa pokok. Pinjaman otomatis **Lunas** saat sisa pokok 0 (pencairan baru membuka lagi).
- PPh 23 atas bunga pinjaman non-bank ikut muncul di menu **Pajak** (PPh 23 dipotong BIMA). Di laporan **Arus Kas**, jurnal pinjaman masuk kategori **Pendanaan**.

### Bukti Bank Keluar + tanda tangan digital QR (migration 017)

Tombol **Cetak BBK** muncul di transaksi uang keluar yang sudah selesai:

| Menu | Transaksi | Muncul saat |
|---|---|---|
| Pembayaran | Uang muka & pelunasan vendor | Lunas |
| Kas & Kasbon | Isi kas site, pengeluaran langsung, kasbon | Dibayar / ditutup |
| Bank | Biaya admin, pajak bunga, transfer antar rekening, pengeluaran lain | Disetujui PJ |
| Payroll | Gaji bersih, setoran BPJS, setoran PPh 21 | Disetujui APY |
| Pendanaan (detail pinjaman) | Angsuran & biaya pinjaman | Disetujui APY |

- PDF A4: kop BIMA, nomor **BBK/yyyy/mm/nnnn**, penerima, rekening, proyek, rincian, terbilang, baris jurnal, dan **QR per penandatangan** (penginput, approver, pembayar).
- Tanda tangan diambil dari jejak approval yang sudah ada: tidak ada langkah tanda tangan tambahan. **Nomor BBK & QR terbit otomatis** (trigger) saat transaksi lunas / disetujui, urut tanggal bayar; transaksi final lama diberi nomor saat migration dijalankan. Cetak ulang = nomor & QR sama.
- **PDF tidak disimpan di server**: dibuat di browser saat tombol diklik dan terunduh ke perangkat pencetak. Yang tersimpan permanen di database: nomor BBK, isi pokok, kode QR.
- Yang bisa mencetak: pemegang akses menunya (PIC). Kas & Kasbon untuk non-HO: hanya pengaju, penerima kasbon, atau pemegang kas.
- QR membuka **`verifikasi.html?k=SF-…`** (tanpa login): status **Sah** / **Tidak berlaku** / **Tidak ditemukan**, nomor bukti, jenis, tanggal, penerima, nilai, rekening, proyek, dan semua penandatangan. Kode QR acak 64 bit.
- Library PDF (jsPDF 2.5.1) dan QR (qrcode-generator 1.4.4) dimuat dari jsDelivr saat tombol diklik pertama kali.

### Batalkan & cek ulang invoice vendor (migration 018)

- **Batalkan** (FIN-AP): untuk invoice RECEIVED / MATCHED / HOLD, alasan wajib. Invoice batal tidak dihitung di 3-way match, jadi barangnya bisa diinvoice ulang (nomor yang sama boleh). Invoice yang sudah di-approve tidak bisa dibatalkan: koreksi lewat jurnal penyesuaian.
- **Cek ulang** (FIN-AP, di invoice HOLD): hitung ulang 3-way match dan kelengkapan dokumen.
- **Otomatis**: setiap penerimaan barang di SMMS ditambah / diubah / dihapus, invoice terbuka di baris PO itu dicek ulang. Kalau cek ulang gagal, transaksi SMMS tetap jalan dan error dicatat di `finance.auto_journal_error` (`RECHECK`).
- Nomor invoice ganda dari vendor yang sama ditolak dengan pesan jelas (kecuali yang lama sudah dibatalkan).

### Training & sertifikat (migration 019)

Menu **Bantuan → Training & Sertifikat** (semua user).

- **Admin training / trainer** (`FIN-TRN` atau `FIN-SUPER`): buat sesi per modul (1–7), daftarkan peserta (bisa banyak sekaligus,
  ada tombol "semua yang wajib modul ini"), lalu centang **checklist praktik** tiap peserta. Nilai post-test tidak diinput manual.
- **Post-test otomatis** (peserta, dari akun sendiri): tombol *Mulai post-test* di "Sesi & post-test saya". Server mengambil
  **10 soal acak** dari bank soal modul dan mengacak urutan pilihannya; kunci jawaban tidak pernah dikirim ke browser.
  Batas waktu **20 menit** (lewat waktu = terkirim otomatis / nilai 0), maks **3 percobaan**, nilai = persentase benar,
  yang dipakai nilai terbaik. Percobaan habis → trainer menekan *Reset post-test* (remedial).
- **Lulus** = nilai post-test ≥ nilai lulus (default **70**) **dan** semua langkah checklist praktik tercentang → sertifikat terbit
  otomatis: nomor `SF-TRN/yyyy/mm/nnnn` dan kode QR `SF-` + 16 hex. Bila checklist modul ditambah langkah, peserta yang belum
  dicentang langkah baru jadi belum lulus (sertifikat dicabut sementara) sampai dicentang lagi.
- **Bank soal & checklist** (FIN-TRN/FIN-SUPER): per modul, tambah/ubah/nonaktifkan soal (4 pilihan, 1 kunci) dan atur langkah praktik.
  Migration mengisi awal 12 soal + 4–5 langkah per modul (hanya bila tabel masih kosong). Post-test tidak bisa dimulai bila soal
  aktif modul itu kurang dari jumlah soal per post-test.
- **Semua user**: lihat & cetak sertifikat miliknya (PDF A4 landscape, ttd Trainer + Director, QR ke `verifikasi.html`).
- **Rekap karyawan × modul**: "Wajib" = punya kode menu dan kode approval modul itu (lihat `TRN_NEED` di `app.js`) tapi belum lulus.
- **Gerbang approval (Opsi B)**: tiap fungsi approval dipetakan ke modul di `finance.training_gate`. Bila gerbang modul dinyalakan
  (hanya `FIN-SUPER`), `finance.check_session` menolak approval dari akun tanpa sertifikat aktif modul itu. Default semua gerbang **mati**;
  akun `FIN-SUPER` dikecualikan. Fungsi approval yang belum punya modul (Budget, pelepasan aset, posting jurnal) tidak digerbang.
- **Lulus ≠ otomatis dapat akses** (migration 020): sertifikat tidak mengubah `paswordTbl`. Tabel "Lulus, belum punya kode akses"
  menampilkan yang sudah bersertifikat tapi belum punya kode menu/approval modul itu. Tombol **Beri akses** (hanya `FIN-SUPER`) menambahkan
  kode pilihan (boleh bersuffix proyek, mis. `APY-014`) ke kolom `PIC`, `pic` dan `Author` **tanpa mengubah kode SMMS/Fusion4**;
  server hanya menerima kode milik modul itu (`finance.training_module.access_pic/access_author`) dan mewajibkan sertifikat aktif.
  Setiap pemberian tercatat di `finance.training_access_log` (nilai lama & baru). Kode baru berlaku setelah user login ulang.
- **Pengaturan** (`FIN-SUPER`): nilai lulus, nama Director, jumlah soal, batas menit, maks percobaan (`finance.setting`:
  `training_pass_score`, `training_director_name`, `training_quiz_count`, `training_quiz_minutes`, `training_quiz_max_attempts`).
- `verifikasi.html` kini membaca QR BBK maupun sertifikat.
