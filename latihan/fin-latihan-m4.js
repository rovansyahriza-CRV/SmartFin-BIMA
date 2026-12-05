// =====================================================================================
// SmartFin BIMA — MODE LATIHAN · Modul 4 Bank
// Tiruan fin_bank_overview, fin_save_bank, fin_save_bank_txn, fin_decide_bank_txn, fin_save_recon,
// fin_approve_recon dan bukti bank keluar mutasi bank.
// Saldo bank = jumlah mutasi disetujui sampai tanggal tertentu. Mutasi jenis JOURNAL mewakili transaksi
// dari modul lain (pembayaran vendor, penerimaan klien): ikut saldo, tidak tampil di daftar mutasi.
// Data di tab fin_bank, fin_bank_txn, fin_bank_recon (Google Sheet latihan).
// =====================================================================================
(function () {
  const F = window.FINLAT, T = F.T, RPC = F.RPC, num = F.num, rp = F.rp;
  Object.assign(F.SYNC, { fin_bank: 'bank_id', fin_bank_txn: 'txn_id', fin_bank_recon: 'recon_id' });

  const ACCOUNTS = [['1-1300', 'Piutang Usaha'], ['1-1400', 'PPN Masukan'], ['1-1500', 'Uang Muka Vendor (DP)'], ['1-1700', 'Uang Muka Karyawan (Kasbon)'],
    ['3-9000', 'Ekuitas Saldo Awal'], ['4-1000', 'Pendapatan Kontrak'], ['4-9100', 'Pendapatan Bunga Bank / Jasa Giro'], ['6-1000', 'Beban Gaji Overhead'],
    ['6-1400', 'Beban Administrasi Bank'], ['6-1410', 'Beban Pajak Final Bunga Bank'], ['6-1600', 'Beban Bunga Pinjaman'],
    ['6-1610', 'Beban Provisi & Administrasi Pinjaman']].map(([code, name]) => ({ code, name }));
  const IN = ['OPENING', 'INTEREST', 'OTHER_IN'];
  const KINDS = ['OPENING', 'ADMIN_FEE', 'INTEREST', 'INTEREST_TAX', 'TRANSFER', 'OTHER_IN', 'OTHER_OUT'];

  // Rekening demo untuk akun Trainer (tidak tersimpan di Sheet).
  T.fin_bank = [{ bank_id: 769801, bank_name: 'Bank Mandiri', label: 'Mandiri Demo', last4: '0001', coa_code: '1-1201', is_active: true, Latihan_Untuk: 'TRAINER' }];
  T.fin_bank_txn = [{ txn_id: 769811, kind: 'OPENING', bank_id: 769801, txn_date: F.today().slice(0, 8) + '01', amount: 100000000, description: 'Saldo awal demo',
    status: 'APPROVED', requested_by: 'Trainer Latihan', approved_by: 'Trainer Latihan', Latihan_Untuk: 'TRAINER' }];
  T.fin_bank_recon = [];
  F.snapshotSeed();

  const sama = (a, b) => String(a) === String(b);
  const teks = (x) => (x == null ? '' : String(x)).trim();
  const view = (t) => F.view(t);
  const bankOf = (id) => view('fin_bank').find((b) => sama(b.bank_id, id)) || null;
  const tgl10 = (x) => String(x || '').slice(0, 10);
  const efek = (t, bankId) => {
    const a = num(t.amount);
    if (t.kind === 'JOURNAL') return sama(t.bank_id, bankId) ? a : 0;
    if (t.kind === 'TRANSFER') return (sama(t.bank_id, bankId) ? -a : 0) + (sama(t.to_bank_id, bankId) ? a : 0);
    if (!sama(t.bank_id, bankId)) return 0;
    return IN.includes(t.kind) ? a : -a;
  };
  const saldo = (bankId, sampai) => view('fin_bank_txn').filter((t) => t.status === 'APPROVED' && (!sampai || tgl10(t.txn_date) <= sampai))
    .reduce((s, t) => s + efek(t, bankId), 0);
  const opening = (bankId) => view('fin_bank_txn').find((t) => t.kind === 'OPENING' && sama(t.bank_id, bankId) && t.status !== 'REJECTED') || null;
  const acc = (code) => ACCOUNTS.find((a) => a.code === code) || null;

  RPC.fin_bank_overview = async (p) => {
    F.sesi(p, ['fin-ap', 'fin-jv']);
    const banks = view('fin_bank').map((b) => {
      const o = opening(b.bank_id);
      const r = view('fin_bank_recon').filter((x) => sama(x.bank_id, b.bank_id)).sort((x, y) => tgl10(y.period_end).localeCompare(tgl10(x.period_end)))[0];
      return { bank_id: b.bank_id, label: b.label, bank_name: b.bank_name, last4: b.last4 || null, coa_code: b.coa_code, is_active: b.is_active !== false, balance: saldo(b.bank_id),
        opening: o ? { txn_id: o.txn_id, date: o.txn_date, amount: num(o.amount), status: o.status } : null,
        last_recon: r ? { period_end: r.period_end, difference: num(r.difference), status: r.status } : null };
    }).sort((a, b) => a.bank_name.localeCompare(b.bank_name));
    const txns = view('fin_bank_txn').filter((t) => t.kind !== 'JOURNAL').map((t) => {
      const b = bankOf(t.bank_id), tb = t.to_bank_id ? bankOf(t.to_bank_id) : null, c = acc(t.account_code), pr = F.PROJECTS.find((x) => sama(x.project_id, t.project_id));
      return { txn_id: t.txn_id, kind: t.kind, bank_id: t.bank_id, bank_label: b ? b.label : '-', to_bank_id: t.to_bank_id || null, to_bank_label: tb ? tb.label : null,
        txn_date: t.txn_date, amount: num(t.amount), account_code: t.account_code || null, account_name: c ? c.name : null, project_code: pr ? pr.code : null,
        description: t.description, ref_no: t.ref_no || null, status: t.status, requested_by: t.requested_by, approved_by: t.approved_by || null,
        approved_at: t.approved_at || null, reject_reason: t.reject_reason || null };
    }).sort((a, b) => (a.status === 'PLANNED' ? 0 : 1) - (b.status === 'PLANNED' ? 0 : 1) || tgl10(b.txn_date).localeCompare(tgl10(a.txn_date)) || num(b.txn_id) - num(a.txn_id));
    const recons = view('fin_bank_recon').map((r) => {
      const b = bankOf(r.bank_id);
      return { recon_id: r.recon_id, bank_id: r.bank_id, bank_label: b ? b.label : '-', period_end: r.period_end, statement_balance: num(r.statement_balance),
        system_balance: num(r.system_balance), system_now: saldo(r.bank_id, tgl10(r.period_end)), difference: num(r.difference), notes: r.notes || null,
        status: r.status, created_by: r.created_by, approved_by: r.approved_by || null };
    }).sort((a, b) => tgl10(b.period_end).localeCompare(tgl10(a.period_end)) || a.bank_label.localeCompare(b.bank_label));
    return { banks, txns, recons, accounts: ACCOUNTS, projects: F.PROJECTS };
  };

  RPC.fin_save_bank = async (p) => {
    const a = F.sesi(p, ['fin-ap']);
    if (!teks(p.p_bank_name) || !teks(p.p_account_label)) throw F.err('Nama bank dan label rekening wajib diisi');
    if (p.p_account_last4 && !/^[0-9]{4}$/.test(String(p.p_account_last4))) throw F.err('4 digit terakhir harus angka 4 digit');
    await F.reload(true);
    if (view('fin_bank').some((b) => teks(b.label).toLowerCase() === teks(p.p_account_label).toLowerCase())) throw F.err('Label rekening sudah dipakai');
    const n = view('fin_bank').length + 1, coa = '1-12' + String(n).padStart(2, '0');
    const row = { bank_id: F.nid(), bank_name: teks(p.p_bank_name), label: teks(p.p_account_label), last4: p.p_account_last4 || null, coa_code: coa,
      is_active: p.p_is_active !== false, created_by_id: a.id, Latihan_Untuk: F.milik(a) };
    await F.persist('fin_bank', [row], 'tambah rekening ' + row.label);
    return { bank_id: row.bank_id, coa_code: coa };
  };

  RPC.fin_save_bank_txn = async (p) => {
    const a = F.sesi(p, ['fin-ap']);
    if (!KINDS.includes(p.p_kind)) throw F.err('Jenis mutasi tidak dikenal');
    await F.reload(true);
    const b = bankOf(p.p_bank_id);
    if (!b || b.is_active === false) throw F.err('Pilih rekening bank yang aktif');
    if (num(p.p_amount) <= 0) throw F.err('Nilai harus lebih dari 0');
    if (!p.p_txn_date || p.p_txn_date > F.today()) throw F.err('Tanggal tidak valid');
    if (p.p_kind === 'OPENING' && opening(b.bank_id)) throw F.err('Rekening ini sudah punya saldo awal. Tolak dulu yang lama kalau mau diganti.');
    if (p.p_kind !== 'OPENING') { const o = opening(b.bank_id); if (o && p.p_txn_date < tgl10(o.txn_date)) throw F.err(`Tanggal mutasi sebelum tanggal saldo awal (${tgl10(o.txn_date)})`); }
    if (p.p_kind === 'TRANSFER') { const tb = bankOf(p.p_to_bank_id); if (!tb || sama(tb.bank_id, b.bank_id) || tb.is_active === false) throw F.err('Pilih rekening tujuan yang aktif dan berbeda'); }
    if (['OTHER_IN', 'OTHER_OUT'].includes(p.p_kind) && !acc(p.p_account_code)) throw F.err('Pilih akun lawan yang valid (bukan akun kas/bank)');
    if (!teks(p.p_description)) throw F.err('Keterangan wajib diisi');
    const row = { txn_id: F.nid(), kind: p.p_kind, bank_id: b.bank_id, to_bank_id: p.p_kind === 'TRANSFER' ? Number(p.p_to_bank_id) : null, txn_date: p.p_txn_date,
      amount: num(p.p_amount), account_code: ['OTHER_IN', 'OTHER_OUT'].includes(p.p_kind) ? p.p_account_code : null, project_id: p.p_project_id || null,
      description: teks(p.p_description), ref_no: teks(p.p_ref_no) || null, status: 'PLANNED', requested_by: a.nama, requested_by_id: a.id, created_at: F.now(), Latihan_Untuk: F.milik(a) };
    await F.persist('fin_bank_txn', [row], `ajukan mutasi ${row.kind} ${rp(row.amount)}`);
    return { txn_id: row.txn_id, status: 'PLANNED' };
  };

  RPC.fin_decide_bank_txn = async (p) => {
    await F.reload(true);
    const a = F.sesi(p, ['fin-ap', 'fin-jv'], 'PJ');
    const t = view('fin_bank_txn').find((x) => sama(x.txn_id, p.p_txn_id));
    if (!t || t.kind === 'JOURNAL') throw F.err(`Mutasi ${p.p_txn_id} tidak ditemukan`);
    if (t.status !== 'PLANNED') {
      if (t.status === 'APPROVED' && p.p_approve === false) throw F.err('Mutasi yang sudah disetujui tidak bisa ditolak. Buat mutasi koreksi kalau ada kesalahan.');
      throw F.err(`Mutasi ini sudah diproses (status ${t.status})`);
    }
    if (p.p_approve) await F.persist('fin_bank_txn', [{ txn_id: t.txn_id, status: 'APPROVED', approved_by: a.nama, approved_at: F.now() }], 'setujui mutasi ' + t.description);
    else {
      if (!teks(p.p_reason)) throw F.err('Alasan penolakan wajib diisi');
      await F.persist('fin_bank_txn', [{ txn_id: t.txn_id, status: 'REJECTED', reject_reason: teks(p.p_reason), approved_by: a.nama, approved_at: F.now() }], 'tolak mutasi ' + t.description);
    }
    return { txn_id: t.txn_id, status: p.p_approve ? 'APPROVED' : 'REJECTED' };
  };

  RPC.fin_save_recon = async (p) => {
    const a = F.sesi(p, ['fin-ap']);
    await F.reload(true);
    if (!bankOf(p.p_bank_id)) throw F.err('Rekening tidak ditemukan');
    if (!p.p_period_end || p.p_period_end > F.today()) throw F.err('Tanggal rekonsiliasi tidak valid');
    if (p.p_statement_balance == null || p.p_statement_balance === '') throw F.err('Saldo rekening koran wajib diisi');
    const ada = view('fin_bank_recon').find((r) => sama(r.bank_id, p.p_bank_id) && tgl10(r.period_end) === p.p_period_end);
    if (ada && ada.status === 'APPROVED') throw F.err(`Rekonsiliasi rekening ini per ${p.p_period_end} sudah disetujui`);
    const sys = saldo(p.p_bank_id, p.p_period_end), st = num(p.p_statement_balance);
    const row = { recon_id: ada ? ada.recon_id : F.nid(), bank_id: Number(p.p_bank_id), period_end: p.p_period_end, statement_balance: st, system_balance: sys,
      difference: st - sys, notes: teks(p.p_notes) || null, status: 'DRAFT', created_by: a.nama, created_at: F.now(), Latihan_Untuk: F.milik(a) };
    await F.persist('fin_bank_recon', [row], 'simpan rekonsiliasi ' + (bankOf(p.p_bank_id) || {}).label);
    return { recon_id: row.recon_id, system_balance: sys, difference: row.difference };
  };

  RPC.fin_approve_recon = async (p) => {
    await F.reload(true);
    const a = F.sesi(p, ['fin-ap', 'fin-jv'], 'PJ');
    const r = view('fin_bank_recon').find((x) => sama(x.recon_id, p.p_recon_id));
    if (!r) throw F.err('Rekonsiliasi tidak ditemukan');
    if (r.status === 'APPROVED') throw F.err('Rekonsiliasi ini sudah disetujui');
    const sys = saldo(r.bank_id, tgl10(r.period_end)), diff = num(r.statement_balance) - sys;
    if (diff !== 0 && !r.notes) {
      await F.persist('fin_bank_recon', [{ recon_id: r.recon_id, system_balance: sys, difference: diff }], 'cek rekonsiliasi');
      throw F.err(`Masih ada selisih Rp ${diff}. Lengkapi dulu mutasinya, atau isi penjelasan selisih di rekonsiliasi.`);
    }
    await F.persist('fin_bank_recon', [{ recon_id: r.recon_id, system_balance: sys, difference: diff, status: 'APPROVED', approved_by: a.nama, approved_at: F.now() }], 'setujui rekonsiliasi');
    return { recon_id: r.recon_id, status: 'APPROVED', difference: diff };
  };

  const prevVoucher = RPC.fin_voucher;
  RPC.fin_voucher = async (p) => {
    if (p.p_source !== 'bank_txn') return prevVoucher(p);
    const a = F.sesi(p, ['fin-ap', 'fin-jv']);
    const t = view('fin_bank_txn').find((x) => sama(x.txn_id, p.p_id));
    if (!t || t.status !== 'APPROVED') throw F.err('Bukti bank keluar hanya untuk mutasi yang sudah disetujui');
    const b = bankOf(t.bank_id) || {}, tb = t.to_bank_id ? bankOf(t.to_bank_id) : null, amt = num(t.amount);
    const debit = t.kind === 'TRANSFER' ? [tb ? tb.coa_code : '1-12xx', 'Bank · ' + (tb ? tb.label : '')] : t.kind === 'ADMIN_FEE' ? ['6-1400', 'Beban Administrasi Bank']
      : t.kind === 'INTEREST_TAX' ? ['6-1410', 'Beban Pajak Final Bunga Bank'] : [t.account_code, (acc(t.account_code) || {}).name];
    return { voucher_no: 'BBK/LATIHAN/' + String(t.txn_id).slice(-6), kind_label: { TRANSFER: 'Transfer antar rekening', ADMIN_FEE: 'Biaya admin bank', INTEREST_TAX: 'Pajak bunga', OTHER_OUT: 'Pengeluaran bank lainnya' }[t.kind],
      date: t.txn_date, payee: tb ? tb.label : b.bank_name, bank_label: b.label || '-', project_code: null, ref_no: t.ref_no, description: t.description,
      lines: [{ label: t.description, amount: amt }], amount: amt, journal_no: 'JV-LATIHAN',
      journal: [{ account: debit[0], name: debit[1], debit: amt, credit: 0 }, { account: b.coa_code, name: 'Bank · ' + (b.label || ''), debit: 0, credit: amt }],
      signs: [], printed_by: a.nama, issued_at: t.approved_at || t.txn_date };
  };
})();
