-- 027: Sesuaikan 2 soal post-test SMMS dengan perilaku sistem yang berlaku.
--  * Modul SMMS 4 (module_no 14): Ajukan PO/SO tidak memblokir draft yang vendornya belum konfirmasi;
--    pengecekan konfirmasi vendor adalah tanggung jawab purchasing.
--  * Modul SMMS 5 (module_no 15): GPS di Delivery to Site hanya mencatat lokasi, tidak memblokir
--    (barang bisa saja dikirim ke site lain).
-- Aman dijalankan ulang: hanya mengubah baris yang teks soalnya masih versi lama.

begin;

update finance.training_question
set question    = 'Sebelum mengajukan draft PO/SO, apa yang wajib dicek purchasing?',
    options     = jsonb_build_array(
                    'Tidak perlu dicek, semua draft langsung diajukan',
                    'Vendor pemenang sudah konfirmasi kesediaan (status "Sudah Konfirmasi Pemenang")',
                    'Request baru saja dikirim pemohon',
                    'RFQ belum menerima penawaran'),
    answer_idx  = 1,
    explanation = 'Menu Ajukan PO/SO menampilkan semua draft. Purchasing memastikan vendor pemenang sudah konfirmasi di menu Input Penawaran Vendor sebelum mengajukan.'
where module_no = 14
  and question = 'Paket mana yang bisa diajukan menjadi PO/SO?';

update finance.training_question
set question    = 'Penerima di site melihat banner kuning "di luar area site terdaftar" setelah scan. Apa artinya?',
    options     = jsonb_build_array(
                    'Penerimaan diblokir sampai masuk area site',
                    'Lokasi tercatat sebagai koordinat mentah; penerimaan tetap bisa disimpan',
                    'Kiriman otomatis dibatalkan',
                    'Harus login ulang dengan password'),
    answer_idx  = 1,
    explanation = 'GPS hanya mencatat lokasi (barang bisa saja dikirim ke site lain). Penerimaan tetap bisa disimpan dan koordinatnya tercatat untuk audit.'
where module_no = 15
  and question = 'Penerima di site tidak bisa lanjut setelah scan. Penyebab paling umum?';

commit;
