-- =====================================================================
-- SmartFin BIMA — Migration 022: Cabut FIN-SUPER dari akun 70 (Zulkifli)
-- Status : ✅ Sudah dijalankan (29 Nov 2026)
--
-- Koreksi migration 021: akun 70 seharusnya hanya ber-PIC ALL (kode SMMS/Fusion4), bukan super admin SmartFin.
-- Token FIN-SUPER dihapus dari kolom PIC dan pic akun 70; kode lain tetap, urutan tetap.
-- Setelah ini super admin SmartFin = akun 21 (CRV) dan 79 (BOD). Akun 70 tidak lagi bisa login SmartFin
-- (tidak punya kode FIN) dan sesinya yang aktif langsung ditolak pada klik berikutnya.
-- =====================================================================

update public."paswordTbl" p
   set "PIC" = v.new_pic, pic = v.new_pic
  from (select "Id",
               nullif(array_to_string(array(
                 select btrim(t.x)
                   from regexp_split_to_table(coalesce(nullif(btrim(q."PIC"),''), q.pic), '[,;\n\r]+') with ordinality t(x, o)
                  where btrim(t.x) <> '' and lower(btrim(t.x)) <> 'fin-super'
                  order by t.o), ', '), '') as new_pic
          from public."paswordTbl" q
         where q."Id" = 70) v
 where p."Id" = v."Id"
   and 'fin-super' = any(finance.tokens(coalesce(nullif(btrim(p."PIC"),''), p.pic)));
