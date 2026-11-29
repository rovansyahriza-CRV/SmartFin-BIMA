-- =====================================================================
-- SmartFin BIMA — Migration 021: Super admin SmartFin pakai kode FIN-SUPER (bukan ALL)
-- Status : ✅ Sudah dijalankan (29 Nov 2026)
--
-- Masalah: kolom PIC/Author dipakai bersama SMMS & Fusion4. Kode ALL di sana (mis. "semua menu SMMS")
-- ikut terbaca SmartFin sebagai super admin: semua menu, semua level approval, dan bebas gerbang training.
--
-- Perubahan:
--   1. finance.tokens() tidak lagi membaca token ALL (di PIC maupun Author). Super admin SmartFin sekarang
--      ditandai kode FIN-SUPER di kolom PIC; di dalam SmartFin kode itu tetap diterjemahkan ke 'all' + semua
--      kode menu & approval, jadi semua pengecekan 'all' yang sudah ada tetap berlaku. FIN-SUPER juga
--      mencakup FIN-TRN (admin training).
--   2. FIN-SUPER ditambahkan ke PIC (dan kolom kembarnya, pic) akun 70, 21 (CRV) dan 79 (BOD), tanpa
--      mengubah kode lain. Kode ALL di akun mana pun TIDAK dihapus, sehingga akses SMMS/Fusion4 tetap.
--   Fungsi SMMS/Fusion4 tidak memakai finance.tokens(), jadi tidak terpengaruh.
--   Akibat: akun 16 (ALL hanya untuk SMMS) tidak lagi super admin SmartFin dan, tanpa kode FIN, tidak
--   bisa login SmartFin. Sesi yang sedang aktif langsung mengikuti aturan baru (dicek ulang tiap klik).
-- =====================================================================

create or replace function finance.tokens(p_text text)
returns text[] language sql immutable set search_path = '' as $function$
  with parsed as (
    select coalesce(array_agg(lower(btrim(x))) filter (where btrim(x) <> '' and lower(btrim(x)) <> 'all'), array[]::text[]) as v
      from regexp_split_to_table(coalesce(p_text,''), '[,;\n\r]+') x
  )
  select case
           when 'fin-super' = any(v) then v || array['all','fin','fin-ap','fin-ar','fin-pr','fin-tax','fin-jv','fin-bva','fin-ast','fin-pc','fin-rpt','fin-trn','ai','pj','ab','apy','apc']
           when 'fin-all' = any(v)   then v || array['fin','fin-ap','fin-ar','fin-pr','fin-tax','fin-jv','fin-bva','fin-ast','fin-pc','fin-rpt']
           else v end
    from parsed;
$function$;

update public."paswordTbl"
   set "PIC" = finance.append_codes(coalesce(nullif(btrim("PIC"),''), pic), array['FIN-SUPER']),
       pic   = finance.append_codes(coalesce(nullif(btrim("PIC"),''), pic), array['FIN-SUPER'])
 where "Id" in (70, 21, 79)
   and not ('fin-super' = any(finance.tokens(coalesce(nullif(btrim("PIC"),''), pic))));
