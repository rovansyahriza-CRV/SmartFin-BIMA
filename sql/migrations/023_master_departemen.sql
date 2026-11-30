-- =====================================================================
-- SmartFin BIMA — Migration 023: Rapikan master divisi & departemen SmartGate
-- Status : ✅ Sudah dijalankan (29 Nov 2026)
--
-- Tabel bersama SmartGate (Fusion4): public."departemenTbl" (master) dan public."karyawanTbl".
--   1. Tambah departemen Accounts Payable (AP) di Divisi Finance (peran FIN-AP di SmartFin).
--   2. Daftarkan ke master semua pasangan divisi–departemen yang sudah dipakai karyawan tapi belum ada:
--      Direksi/Board of Directors; Operation/Civil Construction, Direct Project (Umum), Mechanical Construction;
--      Supply Chains/Logistics & Distribution, Procurement / Purchasing, Warehousing & Inventory Control;
--      Business Development/Tender & Proposal (Bidding).
--   3. Seragamkan ejaan divisi karyawan "Bussiness Development" -> "Business Development".
--   4. Karyawan dengan divisi kosong tapi departemen Warehousing & Inventory Control -> divisi Supply Chains
--      (satu-satunya divisi yang memiliki departemen itu).
--   Tidak ada baris master yang dihapus atau diubah; kolom selain Divisi di karyawanTbl tidak disentuh
--   (DigitalPIN tetap terkunci oleh trigger). Tidak ada fungsi database yang bergantung pada ejaan lama.
-- =====================================================================

insert into public."departemenTbl" ("Divisi", "NamaDept", "Status") values
  ('Finance',              'Accounts Payable (AP)',           'Aktif'),
  ('Direksi',              'Board of Directors',              'Aktif'),
  ('Operation',            'Civil Construction',              'Aktif'),
  ('Operation',            'Direct Project (Umum)',           'Aktif'),
  ('Operation',            'Mechanical Construction',         'Aktif'),
  ('Supply Chains',        'Logistics & Distribution',        'Aktif'),
  ('Supply Chains',        'Procurement / Purchasing',        'Aktif'),
  ('Supply Chains',        'Warehousing & Inventory Control', 'Aktif'),
  ('Business Development', 'Tender & Proposal (Bidding)',     'Aktif')
on conflict ("Divisi", "NamaDept") do nothing;

update public."karyawanTbl" set "Divisi" = 'Business Development'
 where "Divisi" = 'Bussiness Development';

update public."karyawanTbl" set "Divisi" = 'Supply Chains'
 where coalesce(btrim("Divisi"), '') = '' and "Departemen" = 'Warehousing & Inventory Control';
