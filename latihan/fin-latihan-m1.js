// =====================================================================================
// SmartFin BIMA — MODE LATIHAN · Modul 1 Kas & Kasbon
// Tiruan fin_cash_overview, fin_request_cash, fin_decide_cash, fin_pay_cash, fin_create_expense,
// fin_decide_expense, fin_close_kasbon, fin_save_fund, fin_doc_checklist, fin_add_document,
// fin_remove_document dan fin_voucher. Aturan & pesan meniru fungsi database SmartFin asli.
// Saldo kas site = saldo awal + isi kas yang dibayar − nota yang disetujui (versi asli: dari jurnal).
// Data di tab fin_cash_fund, fin_cash_request, fin_cash_expense, fin_document (Google Sheet latihan).
// =====================================================================================
(function () {
  const F = window.FINLAT, T = F.T, RPC = F.RPC, num = F.num, rp = F.rp;
  Object.assign(F.SYNC, { fin_cash_fund: 'fund_id', fin_cash_request: 'request_id', fin_cash_expense: 'expense_id', fin_document: 'doc_id' });

  // ---------- data referensi (akun & proyek dari SmartFin asli; bank & orang fiktif) ----------
  const ACCOUNTS = [['5-1100', 'Beban Material Proyek'], ['5-1200', 'Beban Jasa / Sewa Alat Proyek'], ['5-1250', 'Beban Peralatan Kecil Proyek'],
    ['5-1300', 'Beban Tenaga Kerja Proyek'], ['5-1400', 'Beban Operasional Site (Petty Cash)'], ['6-1000', 'Beban Gaji Overhead'],
    ['6-1100', 'Beban BPJS Perusahaan'], ['6-1400', 'Beban Administrasi Bank']].map(([code, name]) => ({ code, name }));
  const PROJECTS = [['014', 'Small Pipeline & Maintenances Services'], ['015', 'TUBULAR & PIPE CONSTRUCTION MAINTENANCE SERVICES'],
    ['901', 'Direksi (Non-Project)'], ['905', 'Operation Overhead (Non-Project)']].map(([code, name]) => ({ project_id: 'p-' + code, code, name }));
  const BANKS = [{ bank_id: 1, label: 'Mandiri Operasional HO', bank_name: 'Bank Mandiri' }, { bank_id: 2, label: 'BCA Proyek', bank_name: 'BCA' }];
  const ORANG = [[89100001, 'Rudi Hartono'], [89100002, 'Sinta Dewi'], [89100003, 'Andi Pratama'], [89100004, 'Bayu Saputra']].map(([id, name]) => ({ id, name }));
  F.ORANG_M1 = ORANG; F.BANKS = BANKS; F.PROJECTS = PROJECTS; F.ACCOUNTS = ACCOUNTS;
  const DOC_TYPES = [
    { gate: 'DIRECT', rule: 'ALWAYS', source: 'UPLOAD', doc_name: 'Nota / tagihan', doc_type: 'DIR_BILL', is_active: true, sort_order: 10 },
    { gate: 'DIRECT', rule: 'IF_PPN', source: 'UPLOAD', doc_name: 'Faktur Pajak', doc_type: 'DIR_TAX', is_active: true, sort_order: 20 },
    { gate: 'DIRECT', rule: 'OPTIONAL', source: 'UPLOAD', doc_name: 'Kwitansi', doc_type: 'DIR_RECEIPT', is_active: true, sort_order: 30 },
    { gate: 'NOTA', rule: 'ALWAYS', source: 'UPLOAD', doc_name: 'Foto nota / kwitansi', doc_type: 'NOTA_RECEIPT', is_active: true, sort_order: 10 },
    { gate: 'NOTA', rule: 'IF_PPN', source: 'UPLOAD', doc_name: 'Faktur Pajak', doc_type: 'NOTA_TAX', is_active: true, sort_order: 20 }];

  // Kas demo untuk akun Trainer (tidak tersimpan di Sheet).
  T.fin_cash_fund = [{ fund_id: 700001, fund_name: 'Kas Site Demo Trainer', project_id: 'p-015', custodian_id: 7399, coa_code: '1-1101',
    ceiling: 10000000, max_per_note: 2000000, is_active: true, opening_balance: 4000000, Latihan_Untuk: 'TRAINER' }];
  T.fin_cash_request = []; T.fin_cash_expense = []; T.fin_document = [];
  F.snapshotSeed();

  const sama = (a, b) => String(a) === String(b);
  const teks = (x) => (x == null ? '' : String(x)).trim();
  const namaOrang = (id) => { const a = F.akunById(id); if (a) return a.nama; const o = ORANG.find((x) => sama(x.id, id)); return o ? o.name : '#' + id; };
  const proj = (id) => PROJECTS.find((p) => sama(p.project_id, id)) || null;
  const acc = (code) => ACCOUNTS.find((a) => a.code === code) || null;
  const bank = (id) => BANKS.find((b) => sama(b.bank_id, id)) || null;
  const isHO = (a) => a.pic.includes('fin-ap');
  const view = (t) => F.view(t);
  const byId = (t, k, v) => (T[t] || []).find((r) => sama(r[k], v)) || null;

  function fundBalance(f) {
    const topup = view('fin_cash_request').filter((r) => r.kind === 'TOPUP' && sama(r.fund_id, f.fund_id) && ['PAID', 'CLOSED'].includes(r.status))
      .reduce((s, r) => s + num(r.paid_amount || r.amount), 0);
    const spent = view('fin_cash_expense').filter((e) => e.source === 'PETTY_CASH' && sama(e.fund_id, f.fund_id) && e.status === 'APPROVED')
      .reduce((s, e) => s + num(e.amount), 0);
    return num(f.opening_balance) + topup - spent;
  }
  function docChecklist(gate, refId) {
    let hasPpn;
    if (gate === 'NOTA') { const e = byId('fin_cash_expense', 'expense_id', refId); if (!e) return []; hasPpn = num(e.ppn_amount) > 0; }
    else { const r = byId('fin_cash_request', 'request_id', refId); if (!r || r.kind !== 'DIRECT') return []; hasPpn = num(r.ppn_amount) > 0; }
    return DOC_TYPES.filter((t) => t.gate === gate).map((t) => {
      const items = (T.fin_document || []).filter((d) => d.doc_type === t.doc_type && (gate === 'NOTA' ? sama(d.expense_id, refId) : sama(d.request_id, refId)))
        .map((d) => ({ doc_id: d.doc_id, label: d.ref_no || d.file_name || 'Dokumen', url: d.file_url || null, uploaded_by: d.uploaded_by, uploaded_at: d.uploaded_at }));
      const required = t.rule === 'ALWAYS' || (t.rule === 'IF_PPN' && hasPpn);
      return { doc_type: t.doc_type, doc_name: t.doc_name, source: 'UPLOAD', required, ok: items.length > 0, items, note: null };
    });
  }
  const docMissing = (gate, refId) => { const m = docChecklist(gate, refId).filter((x) => x.required && !x.ok).map((x) => x.doc_name); return m.length ? m.join(', ') : null; };
  F.docMissing = docMissing;

  // ---------- fin_cash_overview ----------
  RPC.fin_cash_overview = async (p) => {
    const a = F.sesi(p, ['fin-ap', 'fin-pc']);
    const ho = isHO(a);
    const funds = view('fin_cash_fund').map((f) => ({
      fund_id: f.fund_id, fund_name: f.fund_name, project_id: f.project_id, project_code: (proj(f.project_id) || {}).code || null, custodian_id: f.custodian_id,
      custodian_name: namaOrang(f.custodian_id), coa_code: f.coa_code, ceiling: num(f.ceiling), max_per_note: num(f.max_per_note), is_active: f.is_active !== false,
      balance: fundBalance(f),
      pending_notes: view('fin_cash_expense').filter((e) => sama(e.fund_id, f.fund_id) && e.status === 'SUBMITTED').reduce((s, e) => s + num(e.amount), 0),
      pending_topup: view('fin_cash_request').filter((r) => sama(r.fund_id, f.fund_id) && ['PLANNED', 'APPROVED'].includes(r.status)).reduce((s, r) => s + num(r.amount), 0),
    })).sort((x, y) => x.fund_name.localeCompare(y.fund_name));
    const sortKey = { PLANNED: 1, APPROVED: 2, PAID: 3 };
    const requests = view('fin_cash_request').map((r) => {
      const f = byId('fin_cash_fund', 'fund_id', r.fund_id), c = acc(r.account_code), b = bank(r.bank_id), notes = view('fin_cash_expense').filter((e) => sama(e.kasbon_id, r.request_id));
      return Object.assign({}, r, { fund_name: f ? f.fund_name : null, employee_name: r.employee_id ? namaOrang(r.employee_id) : null,
        project_code: (proj(r.project_id) || {}).code || null, account_name: c ? c.name : null, bank_label: b ? b.label : null,
        docs_missing: r.kind === 'DIRECT' && r.status === 'PLANNED' ? docMissing('DIRECT', r.request_id) : null,
        settled: r.kind === 'KASBON' ? notes.filter((e) => e.status === 'APPROVED').reduce((s, e) => s + num(e.amount), 0) : null,
        pending_notes: r.kind === 'KASBON' ? notes.filter((e) => e.status === 'SUBMITTED').reduce((s, e) => s + num(e.amount), 0) : null });
    }).sort((x, y) => (sortKey[x.status] || 4) - (sortKey[y.status] || 4) || String(y.created_at).localeCompare(String(x.created_at)));
    const expenses = view('fin_cash_expense').map((e) => {
      const f = byId('fin_cash_fund', 'fund_id', e.fund_id), k = byId('fin_cash_request', 'request_id', e.kasbon_id), c = acc(e.account_code);
      return Object.assign({}, e, { fund_name: f ? f.fund_name : null, kasbon_employee: k ? namaOrang(k.employee_id) : null,
        project_code: (proj(e.project_id) || {}).code || null, account_name: c ? c.name : null, docs_missing: docMissing('NOTA', e.expense_id),
        docs_uploaded: (T.fin_document || []).filter((d) => sama(d.expense_id, e.expense_id)).length });
    }).sort((x, y) => (x.status === 'SUBMITTED' ? 0 : 1) - (y.status === 'SUBMITTED' ? 0 : 1) || String(y.expense_date).localeCompare(String(x.expense_date)) || num(y.expense_id) - num(x.expense_id));
    const me = { id: a.id, name: a.nama };
    const employees = (a.peserta ? [me] : [me].concat(F.akunById ? [] : [])).concat(ORANG)
      .filter((x, i, arr) => arr.findIndex((y) => sama(y.id, x.id)) === i).sort((x, y) => x.name.localeCompare(y.name));
    return { me: a.id, isHO: ho, funds, requests, expenses, accounts: ACCOUNTS, projects: PROJECTS, employees, banks: BANKS,
      docTypes: DOC_TYPES.filter((d) => ['NOTA', 'DIRECT'].includes(d.gate)) };
  };

  // ---------- pengajuan uang keluar ----------
  RPC.fin_request_cash = async (p) => {
    const a = F.sesi(p, ['fin-ap', 'fin-pc']), ho = isHO(a), amt = num(p.p_amount);
    if (amt <= 0) throw F.err('Nilai harus lebih dari 0');
    if (!teks(p.p_description)) throw F.err('Keterangan wajib diisi');
    await F.reload(true);
    const base = { request_id: F.nid(), status: 'PLANNED', description: teks(p.p_description), due_date: p.p_due_date || null, amount: amt,
      ppn_amount: 0, pph23_amount: 0, requested_by: a.nama, requested_by_id: a.id, created_at: F.now(), Latihan_Untuk: F.milik(a) };
    let row;
    if (p.p_kind === 'TOPUP') {
      const f = view('fin_cash_fund').find((x) => sama(x.fund_id, p.p_fund_id) && x.is_active !== false);
      if (!f) throw F.err('Kas site tidak ditemukan atau tidak aktif');
      if (!ho && !sama(f.custodian_id, a.id)) throw F.err('Hanya pemegang kas atau finance HO yang bisa mengajukan isi kas', '42501');
      const bal = fundBalance(f), pending = view('fin_cash_request').filter((r) => sama(r.fund_id, f.fund_id) && ['PLANNED', 'APPROVED'].includes(r.status)).reduce((s, r) => s + num(r.amount), 0);
      if (bal + pending + amt > num(f.ceiling)) throw F.err(`Isi kas melebihi plafon. Saldo ${rp(bal)}, pengajuan berjalan ${rp(pending)}, plafon ${rp(f.ceiling)} (maksimal isi ${rp(Math.max(num(f.ceiling) - bal - pending, 0))})`);
      row = Object.assign(base, { kind: 'TOPUP', fund_id: f.fund_id, project_id: f.project_id, saldo_saat_ajukan: bal });
    } else if (p.p_kind === 'DIRECT') {
      if (!ho) throw F.err('Pengeluaran langsung hanya bisa diinput finance HO (FIN-AP)', '42501');
      if (!teks(p.p_payee)) throw F.err('Penerima wajib diisi');
      if (!acc(p.p_account_code)) throw F.err('Pilih akun beban yang valid');
      if (num(p.p_ppn_amount) + num(p.p_pph23_amount) >= amt) throw F.err('PPN + PPh 23 harus lebih kecil dari total');
      row = Object.assign(base, { kind: 'DIRECT', project_id: p.p_project_id || null, payee: teks(p.p_payee), account_code: p.p_account_code,
        ppn_amount: num(p.p_ppn_amount), pph23_amount: num(p.p_pph23_amount) });
    } else if (p.p_kind === 'KASBON') {
      const emp = Number(p.p_employee_id);
      if (!F.akunById(emp) && !ORANG.some((o) => o.id === emp)) throw F.err('Karyawan tidak ditemukan atau tidak aktif');
      if (!ho && emp !== a.id && !view('fin_cash_fund').some((f) => sama(f.custodian_id, a.id) && f.is_active !== false))
        throw F.err('Kasbon untuk orang lain hanya bisa diajukan finance HO atau pemegang kas site', '42501');
      row = Object.assign(base, { kind: 'KASBON', employee_id: emp, project_id: p.p_project_id || null });
    } else throw F.err('Jenis pengajuan tidak dikenal');
    await F.persist('fin_cash_request', [row], `ajukan ${row.kind} ${rp(amt)}`);
    return { request_id: row.request_id, status: 'PLANNED', docs_missing: row.kind === 'DIRECT' ? docMissing('DIRECT', row.request_id) : null };
  };
  RPC.fin_decide_cash = async (p) => {
    await F.reload(true);
    const r = view('fin_cash_request').find((x) => sama(x.request_id, p.p_request_id));
    if (!r) throw F.err(`Pengajuan ${p.p_request_id} tidak ditemukan`);
    const a = F.sesi(p, ['fin-ap', 'fin-pc'], 'APY');
    if (r.status !== 'PLANNED') throw F.err(`Pengajuan ini sudah diproses (status ${r.status})`);
    if (!p.p_approve) {
      if (!teks(p.p_reason)) throw F.err('Alasan penolakan wajib diisi');
      await F.persist('fin_cash_request', [{ request_id: r.request_id, status: 'REJECTED', reject_reason: teks(p.p_reason), approved_by: a.nama, approved_at: F.now() }], 'tolak pengajuan ' + r.kind);
      return { request_id: r.request_id, status: 'REJECTED' };
    }
    if (r.kind === 'DIRECT') { const m = docMissing('DIRECT', r.request_id); if (m) throw F.err('Pengeluaran ditahan (HOLD). Dokumen belum lengkap: ' + m); }
    if (r.kind === 'TOPUP') {
      const f = byId('fin_cash_fund', 'fund_id', r.fund_id), bal = fundBalance(f);
      const pend = view('fin_cash_request').filter((x) => sama(x.fund_id, f.fund_id) && x.status === 'APPROVED').reduce((s, x) => s + num(x.amount), 0);
      if (bal + pend + num(r.amount) > num(f.ceiling)) throw F.err(`Isi kas melebihi plafon ${rp(f.ceiling)} (saldo ${rp(bal)}, sudah disetujui ${rp(pend)})`);
    }
    await F.persist('fin_cash_request', [{ request_id: r.request_id, status: 'APPROVED', approved_by: a.nama, approved_at: F.now() }], 'setujui pengajuan ' + r.kind);
    return { request_id: r.request_id, status: 'APPROVED' };
  };
  RPC.fin_pay_cash = async (p) => {
    const a = F.sesi(p, ['fin-ap']);
    await F.reload(true);
    const r = view('fin_cash_request').find((x) => sama(x.request_id, p.p_request_id));
    if (!r) throw F.err(`Pengajuan ${p.p_request_id} tidak ditemukan`);
    if (r.status !== 'APPROVED') throw F.err('Pengajuan harus disetujui (APY) dulu sebelum dibayar');
    if (r.kind === 'DIRECT' && docMissing('DIRECT', r.request_id)) throw F.err('Pengeluaran ditahan (HOLD). Dokumen belum lengkap: ' + docMissing('DIRECT', r.request_id));
    if (!bank(p.p_bank_id)) throw F.err('Pilih rekening bank yang aktif');
    const amt = r.kind === 'DIRECT' ? num(r.amount) - num(r.pph23_amount) : num(r.amount);
    await F.persist('fin_cash_request', [{ request_id: r.request_id, status: 'PAID', bank_id: Number(p.p_bank_id), paid_amount: amt, paid_at: p.p_paid_date || F.today(),
      paid_by: a.nama, payment_ref: teks(p.p_payment_ref) || null }], `bayar ${r.kind} ${rp(amt)}`);
    return { request_id: r.request_id, status: 'PAID', paid_amount: amt };
  };

  // ---------- nota ----------
  RPC.fin_create_expense = async (p) => {
    const a = F.sesi(p, ['fin-ap', 'fin-pc']), ho = isHO(a), amt = num(p.p_amount), ppn = num(p.p_ppn_amount);
    if (amt <= 0) throw F.err('Nilai nota harus lebih dari 0');
    if (ppn >= amt) throw F.err('PPN harus lebih kecil dari total nota');
    if (!teks(p.p_description)) throw F.err('Keterangan nota wajib diisi');
    if (!p.p_expense_date || p.p_expense_date > F.today()) throw F.err('Tanggal nota tidak valid');
    if (!acc(p.p_account_code)) throw F.err('Pilih kategori biaya yang valid');
    await F.reload(true);
    const base = { expense_id: F.nid(), expense_date: p.p_expense_date, account_code: p.p_account_code, description: teks(p.p_description), amount: amt, ppn_amount: ppn,
      status: 'SUBMITTED', submitted_by: a.nama, submitted_by_id: a.id, created_at: F.now(), Latihan_Untuk: F.milik(a) };
    let row;
    if (p.p_source === 'PETTY_CASH') {
      const f = view('fin_cash_fund').find((x) => sama(x.fund_id, p.p_ref_id) && x.is_active !== false);
      if (!f) throw F.err('Kas site tidak ditemukan atau tidak aktif');
      if (!ho && !sama(f.custodian_id, a.id)) throw F.err('Hanya pemegang kas yang bisa input nota kas ini', '42501');
      if (amt > num(f.max_per_note)) throw F.err(`Nota ${rp(amt)} melebihi batas per nota ${rp(f.max_per_note)}. Pembelian sebesar ini harus lewat PO di SMMS.`);
      const avail = fundBalance(f) - view('fin_cash_expense').filter((e) => sama(e.fund_id, f.fund_id) && e.status === 'SUBMITTED').reduce((s, e) => s + num(e.amount), 0);
      if (amt > avail) throw F.err(`Saldo kas tidak cukup. Tersedia ${rp(Math.max(avail, 0))} (setelah nota yang menunggu approval)`);
      row = Object.assign(base, { source: 'PETTY_CASH', fund_id: f.fund_id, project_id: p.p_project_id || f.project_id });
    } else if (p.p_source === 'KASBON') {
      const k = view('fin_cash_request').find((x) => sama(x.request_id, p.p_ref_id) && x.kind === 'KASBON');
      if (!k) throw F.err('Kasbon tidak ditemukan');
      if (k.status !== 'PAID') throw F.err('Nota hanya bisa diinput untuk kasbon yang sudah dibayar dan belum ditutup');
      if (!ho && !sama(a.id, k.employee_id) && !sama(a.id, k.requested_by_id)) throw F.err('Hanya penerima kasbon atau finance HO yang bisa input nota kasbon ini', '42501');
      row = Object.assign(base, { source: 'KASBON', kasbon_id: k.request_id, project_id: p.p_project_id || k.project_id });
    } else throw F.err('Sumber nota tidak dikenal');
    await F.persist('fin_cash_expense', [row], `nota ${row.source} ${rp(amt)}: ${row.description}`);
    return { expense_id: row.expense_id, status: 'SUBMITTED', docs_missing: docMissing('NOTA', row.expense_id) };
  };
  RPC.fin_decide_expense = async (p) => {
    await F.reload(true);
    const e = view('fin_cash_expense').find((x) => sama(x.expense_id, p.p_expense_id));
    if (!e) throw F.err(`Nota ${p.p_expense_id} tidak ditemukan`);
    const a = F.sesi(p, ['fin-ap', 'fin-pc'], 'APC');
    if (e.status !== 'SUBMITTED') throw F.err(`Nota ini sudah diproses (status ${e.status})`);
    if (p.p_approve) {
      const m = docMissing('NOTA', e.expense_id);
      if (m) throw F.err('Nota belum bisa disetujui. Dokumen belum lengkap: ' + m);
      await F.persist('fin_cash_expense', [{ expense_id: e.expense_id, status: 'APPROVED', approved_by: a.nama, approved_at: F.now() }], 'setujui nota ' + e.description);
    } else {
      if (!teks(p.p_reason)) throw F.err('Alasan penolakan wajib diisi');
      await F.persist('fin_cash_expense', [{ expense_id: e.expense_id, status: 'REJECTED', reject_reason: teks(p.p_reason), approved_by: a.nama, approved_at: F.now() }], 'tolak nota ' + e.description);
    }
    return { expense_id: e.expense_id, status: p.p_approve ? 'APPROVED' : 'REJECTED' };
  };
  RPC.fin_close_kasbon = async (p) => {
    const a = F.sesi(p, ['fin-ap']);
    await F.reload(true);
    const k = view('fin_cash_request').find((x) => sama(x.request_id, p.p_request_id) && x.kind === 'KASBON');
    if (!k) throw F.err('Kasbon tidak ditemukan');
    if (k.status !== 'PAID') throw F.err('Hanya kasbon yang sudah dibayar dan belum ditutup yang bisa ditutup');
    const notes = view('fin_cash_expense').filter((e) => sama(e.kasbon_id, k.request_id));
    if (notes.some((e) => e.status === 'SUBMITTED')) throw F.err('Masih ada nota kasbon yang menunggu approval APC');
    const settled = notes.filter((e) => e.status === 'APPROVED').reduce((s, e) => s + num(e.amount), 0), diff = num(k.paid_amount) - settled;
    if (diff !== 0 && !bank(p.p_bank_id)) throw F.err(`Pilih rekening bank untuk ${diff > 0 ? 'menerima pengembalian' : 'membayar'} selisih ${rp(Math.abs(diff))}`);
    await F.persist('fin_cash_request', [{ request_id: k.request_id, status: 'CLOSED', close_bank_id: diff !== 0 ? Number(p.p_bank_id) : null,
      close_date: p.p_close_date || F.today(), close_ref: teks(p.p_ref) || null, closed_by: a.nama, close_diff: diff }], `tutup kasbon ${namaOrang(k.employee_id)}`);
    return { request_id: k.request_id, status: 'CLOSED', kasbon: num(k.paid_amount), nota: settled, dikembalikan: Math.max(diff, 0), dibayar: Math.max(-diff, 0) };
  };
  RPC.fin_save_fund = async (p) => {
    const a = F.sesi(p, ['fin-ap']);
    if (!teks(p.p_fund_name)) throw F.err('Nama kas wajib diisi');
    if (num(p.p_ceiling) <= 0 || num(p.p_max_per_note) <= 0) throw F.err('Plafon dan batas per nota harus lebih dari 0');
    if (num(p.p_max_per_note) > num(p.p_ceiling)) throw F.err('Batas per nota tidak boleh melebihi plafon kas');
    await F.reload(true);
    let row;
    if (!p.p_fund_id) {
      const n = (T.fin_cash_fund || []).length + 2;
      row = { fund_id: F.nid(), fund_name: teks(p.p_fund_name), project_id: p.p_project_id || null, custodian_id: Number(p.p_custodian_id),
        coa_code: '1-11' + String(n % 100).padStart(2, '0'), ceiling: num(p.p_ceiling), max_per_note: num(p.p_max_per_note), is_active: true, opening_balance: 0, Latihan_Untuk: F.milik(a) };
    } else {
      const f = view('fin_cash_fund').find((x) => sama(x.fund_id, p.p_fund_id));
      if (!f) throw F.err(`Kas ${p.p_fund_id} tidak ditemukan`);
      row = { fund_id: f.fund_id, fund_name: teks(p.p_fund_name), project_id: p.p_project_id || null, custodian_id: Number(p.p_custodian_id),
        ceiling: num(p.p_ceiling), max_per_note: num(p.p_max_per_note), is_active: p.p_is_active !== false };
    }
    await F.persist('fin_cash_fund', [row], 'simpan kas site ' + row.fund_name);
    return { fund_id: row.fund_id, coa_code: row.coa_code || (byId('fin_cash_fund', 'fund_id', row.fund_id) || {}).coa_code };
  };

  // ---------- dokumen ----------
  const gateOf = (d) => (d.expense_id ? 'NOTA' : 'DIRECT');
  RPC.fin_doc_checklist = async (p) => {
    F.sesi(p, ['fin-ap', 'fin-pc']);
    if (!['NOTA', 'DIRECT'].includes(p.p_gate)) throw F.err('Gate tidak dikenal');
    const locked = p.p_gate === 'NOTA' ? (byId('fin_cash_expense', 'expense_id', p.p_ref_id) || {}).status !== 'SUBMITTED'
      : (byId('fin_cash_request', 'request_id', p.p_ref_id) || {}).status !== 'PLANNED';
    return { gate: p.p_gate, ref_id: p.p_ref_id, items: docChecklist(p.p_gate, p.p_ref_id), missing: docMissing(p.p_gate, p.p_ref_id), locked };
  };
  RPC.fin_add_document = async (p) => {
    const a = F.sesi(p, ['fin-ap', 'fin-pc']);
    const t = DOC_TYPES.find((x) => x.doc_type === p.p_doc_type);
    if (!t || t.gate !== p.p_gate) throw F.err(`Jenis dokumen ${p.p_doc_type} tidak bisa di-upload untuk tahap ini`);
    await F.reload(true);
    if (p.p_gate === 'NOTA' && !view('fin_cash_expense').some((e) => sama(e.expense_id, p.p_ref_id) && e.status === 'SUBMITTED')) throw F.err(`Nota ${p.p_ref_id} tidak ditemukan atau sudah diproses`);
    if (p.p_gate === 'DIRECT' && !view('fin_cash_request').some((r) => sama(r.request_id, p.p_ref_id) && r.kind === 'DIRECT' && r.status === 'PLANNED')) throw F.err(`Pengeluaran ${p.p_ref_id} tidak ditemukan atau sudah disetujui`);
    const row = { doc_id: F.nid(), doc_type: p.p_doc_type, expense_id: p.p_gate === 'NOTA' ? Number(p.p_ref_id) : null, request_id: p.p_gate === 'DIRECT' ? Number(p.p_ref_id) : null,
      file_url: p.p_file_url || null, file_id: p.p_file_id || null, file_name: p.p_file_name || null, ref_no: teks(p.p_ref_no) || null,
      uploaded_by: a.nama, uploaded_at: F.now(), Latihan_Untuk: F.milik(a) };
    await F.persist('fin_document', [row], 'upload ' + t.doc_name);
    return { doc_id: row.doc_id, missing: docMissing(p.p_gate, p.p_ref_id), invoice_status: null };
  };
  RPC.fin_remove_document = async (p) => {
    F.sesi(p, ['fin-ap', 'fin-pc']);
    await F.reload(true);
    const d = view('fin_document').find((x) => sama(x.doc_id, p.p_doc_id));
    if (!d) throw F.err('Dokumen tidak ditemukan');
    if (d.expense_id && (byId('fin_cash_expense', 'expense_id', d.expense_id) || {}).status !== 'SUBMITTED') throw F.err('Dokumen nota yang sudah diproses tidak bisa dihapus');
    if (d.request_id && (byId('fin_cash_request', 'request_id', d.request_id) || {}).status !== 'PLANNED') throw F.err('Dokumen pengeluaran yang sudah disetujui tidak bisa dihapus');
    await F.persist('fin_document', [{ doc_id: d.doc_id, doc_type: 'DIHAPUS', expense_id: null, request_id: null, hapus_dari: gateOf(d) + ':' + (d.expense_id || d.request_id) }], 'hapus dokumen');
    return { ok: true };
  };

  // ---------- bukti bank keluar (BBK) ----------
  RPC.fin_voucher = async (p) => {
    const a = F.sesi(p, ['fin-ap', 'fin-pc']);
    const r = byId('fin_cash_request', 'request_id', p.p_id);
    if (p.p_source !== 'cash_request' || !r || !['PAID', 'CLOSED'].includes(r.status)) throw F.err('Bukti bank keluar hanya untuk pengajuan yang sudah dibayar');
    const b = bank(r.bank_id) || {}, f = byId('fin_cash_fund', 'fund_id', r.fund_id);
    const kind = { TOPUP: 'Isi kas site', KASBON: 'Kasbon karyawan', DIRECT: 'Pengeluaran langsung' }[r.kind];
    const payee = r.kind === 'TOPUP' ? (f ? f.fund_name : '-') : r.kind === 'KASBON' ? namaOrang(r.employee_id) : r.payee;
    const debit = r.kind === 'TOPUP' ? [(f && f.coa_code) || '1-1100', 'Kas Kecil - ' + (f ? f.fund_name : '')] : r.kind === 'KASBON' ? ['1-1700', 'Uang Muka Karyawan (Kasbon)'] : [r.account_code, (acc(r.account_code) || {}).name];
    return { voucher_no: 'BBK/LATIHAN/' + String(r.request_id).slice(-6), kind_label: kind, date: r.paid_at, payee, bank_label: b.label || '-',
      project_code: (proj(r.project_id) || {}).code || null, ref_no: r.payment_ref, description: r.description,
      lines: [{ label: kind + ' — ' + r.description, amount: num(r.paid_amount) }], amount: num(r.paid_amount),
      journal_no: 'JV-LATIHAN', journal: [{ account: debit[0], name: debit[1], debit: num(r.paid_amount), credit: 0 }, { account: '1-1200', name: 'Bank · ' + (b.label || ''), debit: 0, credit: num(r.paid_amount) }],
      signs: [], printed_by: a.nama, issued_at: r.paid_at };
  };
})();
