// =====================================================================================
// SmartFin BIMA — MODE LATIHAN: konfigurasi
// LATIHAN_SHEET_URL = Web App Apps Script yang SAMA dengan aplikasi latihan SMMS
// (satu Google Sheet untuk semua modul; data SmartFin di tab fin_*).
// =====================================================================================
window.LATIHAN_SHEET_URL = 'https://script.google.com/macros/s/AKfycbwdGYESarZIC1K_gb9NSeYgunD-gRiYOmEXzWAwSS75G5NrDwD7IaGQAuFByPQjp-cbIw/exec';

// Database (Supabase) — HANYA untuk RPC latihan_* : login peserta dengan password SMMS,
// status nilai, dan post-test. Kunci publik yang sama dengan aplikasi SmartFin.
window.LATIHAN_DB = {
  url: 'https://nhmpwjriextmbotmvvbu.supabase.co',
  key: 'sb_publishable_XNqLw7iz873TtrLn9ag8dQ_AkL2rImz'
};

// Password akun "Trainer Latihan" (peserta login dengan password SMMS masing-masing).
window.LATIHAN_PASSWORD = 'latihan';
