-- 034 · Modul SMMS 3 (Vendor, RFQ & Seleksi) memakai nilai praktik otomatis dari aplikasi latihan
--       (sama seperti Modul SMMS 1 & 2): nilai akhir = 40% post-test + 60% praktik, min 60 / 60.
update finance.training_module
   set practice_mode = 'AUTO', w_test = 40, w_practice = 60, min_test = 60, min_practice = 60
 where module_no = 13;
-- hitung ulang peserta Modul SMMS 3 yang sudah ada (saat ini belum ada)
do $$ declare x record; begin
  for x in select r.result_id from finance.training_result r join finance.training_session s on s.session_id = r.session_id
            where s.module_no = 13 loop
    perform finance.training_recalc(x.result_id);
  end loop;
end $$;
