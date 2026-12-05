// =====================================================================================
// SmartFin BIMA — MODE LATIHAN · Modul 3 Pembayaran Vendor
// Tiruan fin_payments, fin_approve_payment, fin_mark_paid, checklist/upload dokumen gate ADVANCE
// (Gate A: uang muka) dan bukti bank keluar untuk jadwal pembayaran.
// Jadwal pembayaran disiapkan Sheet per peserta di tab fin_pay_schedule (uang muka & pelunasan invoice).
// =====================================================================================
(function () {
  const F = window.FINLAT, T = F.T, RPC = F.RPC, num = F.num, rp = F.rp;
  Object.assign(F.SYNC, { fin_pay_schedule: 'schedule_id' });

  const DOC_ADV = [
    { gate: 'ADVANCE', doc_type: 'ADV_PO', doc_name: 'PO / SO approved', rule: 'ALWAYS', source: 'SMMS' },
    { gate: 'ADVANCE', doc_type: 'ADV_INVOICE', doc_name: 'Invoice DP / Proforma vendor', rule: 'ALWAYS', source: 'UPLOAD' },
    { gate: 'ADVANCE', doc_type: 'ADV_BOND', doc_name: 'Jaminan Uang Muka', rule: 'SETTING', source: 'UPLOAD' },
    { gate: 'ADVANCE', doc_type: 'ADV_TAX', doc_name: 'Faktur Pajak DP', rule: 'OPTIONAL', source: 'UPLOAD' },
    { gate: 'ADVANCE', doc_type: 'ADV_RECEIPT', doc_name: 'Kwitansi', rule: 'OPTIONAL', source: 'UPLOAD' }];

  // Jadwal demo untuk akun Trainer (pelunasan PO demo Modul 2, tidak tersimpan di Sheet).
  T.fin_pay_schedule = [{ schedule_id: 769501, po_id: 769001, invoice_id: null, schedule_type: 'ADVANCE', term_type: 'Partial (DP 30%)', description: 'Uang muka 30%',
    due_date: F.today(), amount: 3750000, status: 'PLANNED', waiting_client: false, Latihan_Untuk: 'TRAINER' }];
  F.snapshotSeed();

  const sama = (a, b) => String(a) === String(b);
  const teks = (x) => (x == null ? '' : String(x)).trim();
  const view = (t) => F.view(t);
  const schOf = (id) => view('fin_pay_schedule').find((s) => sama(s.schedule_id, id)) || null;
  const poOf = (id) => view('fin_po').find((p) => sama(p.po_id, id)) || null;
  const invOf = (id) => view('fin_invoice').find((i) => sama(i.invoice_id, id)) || null;
  const bank = (id) => F.BANKS.find((b) => sama(b.bank_id, id)) || null;

  function advChecklist(schId) {
    const s = schOf(schId); if (!s) return [];
    const po = poOf(s.po_id) || {};
    return DOC_ADV.map((t) => {
      const required = t.rule === 'ALWAYS' || t.rule === 'SETTING';
      let items = [];
      if (t.source === 'SMMS') items = po.report ? [{ label: po.po_number, url: null }] : [];
      else items = view('fin_document').filter((d) => d.doc_type === t.doc_type && sama(d.schedule_id, schId))
        .map((d) => ({ doc_id: d.doc_id, label: d.ref_no || d.file_name || 'Dokumen', url: d.file_url || null, uploaded_by: d.uploaded_by, uploaded_at: d.uploaded_at,
          bond_issuer: d.bond_issuer || null, bond_amount: d.bond_amount || null, bond_expiry: d.bond_expiry || null }));
      return { doc_type: t.doc_type, doc_name: t.doc_name, source: t.source, required, ok: items.length > 0, items, note: null };
    });
  }
  const advMissing = (id) => { const m = advChecklist(id).filter((x) => x.required && !x.ok).map((x) => x.doc_name); return m.length ? m.join(', ') : null; };
  const schMissing = (s) => (s.schedule_type === 'ADVANCE' ? advMissing(s.schedule_id) : s.invoice_id && F.invMissing ? F.invMissing(s.invoice_id) : null);

  // ---------- fin_payments ----------
  RPC.fin_payments = async (p) => {
    F.sesi(p, ['fin-ap']);
    const sortKey = { APPROVED: 1, PLANNED: 2, DUE: 2, PAID: 3 };
    const schedules = view('fin_pay_schedule').map((s) => {
      const po = poOf(s.po_id) || {}, i = s.invoice_id ? invOf(s.invoice_id) : null, b = bank(s.bank_id);
      return { schedule_id: s.schedule_id, schedule_type: s.schedule_type, description: s.description, term_type: s.term_type, due_date: s.due_date || null,
        amount: num(s.amount), status: s.status, waiting_client: !!s.waiting_client, approved_by: s.approved_by || null, approved_at: s.approved_at || null,
        paid_amount: s.paid_amount == null ? null : num(s.paid_amount), paid_at: s.paid_at || null, paid_by: s.paid_by || null, payment_ref: s.payment_ref || null,
        applied_invoice_id: null, po_id: s.po_id, invoice_id: s.invoice_id || null, po_number: po.po_number, vendor_name: po.vendor_name,
        invoice_no: i ? i.invoice_no : null, bank_label: b ? b.label : null, project_code: po.project_code || null,
        docs_missing: ['PLANNED', 'DUE', 'APPROVED'].includes(s.status) ? schMissing(s) : null, _k: sortKey[s.status] || 4 };
    }).sort((a, b) => a._k - b._k || String(a.due_date || '9999').localeCompare(String(b.due_date || '9999')) || num(a.schedule_id) - num(b.schedule_id));
    schedules.forEach((x) => delete x._k);
    const banks = F.BANKS.map((b) => ({ bank_id: b.bank_id, bank_name: b.bank_name, account_label: b.label, is_active: true, coa_code: '1-120' + b.bank_id }));
    return { schedules, banks, bankBalances: {} };
  };

  RPC.fin_approve_payment = async (p) => {
    await F.reload(true);
    const a = F.sesi(p, ['fin-ap'], 'APY');
    const s = schOf(p.p_schedule_id);
    if (!s) throw F.err(`Jadwal ${p.p_schedule_id} tidak bisa disetujui (status bukan Rencana)`);
    const m = schMissing(s);
    if (m) throw F.err('Pembayaran ditahan (HOLD). Dokumen belum lengkap: ' + m);
    if (!['PLANNED', 'DUE'].includes(s.status)) throw F.err(`Jadwal ${p.p_schedule_id} tidak bisa disetujui (status bukan Rencana)`);
    await F.persist('fin_pay_schedule', [{ schedule_id: s.schedule_id, status: 'APPROVED', approved_by: a.nama, approved_at: F.now() }], 'setujui pembayaran ' + s.description);
    return { schedule_id: s.schedule_id, status: 'APPROVED' };
  };

  RPC.fin_mark_paid = async (p) => {
    const a = F.sesi(p, ['fin-ap']);
    await F.reload(true);
    const s = schOf(p.p_schedule_id);
    if (!s) throw F.err(`Jadwal ${p.p_schedule_id} tidak ditemukan`);
    if (s.status !== 'APPROVED') throw F.err('Pembayaran harus disetujui (APY) dulu sebelum ditandai lunas');
    const m = schMissing(s);
    if (m) throw F.err('Pembayaran ditahan (HOLD). Dokumen belum lengkap: ' + m);
    const b = bank(p.p_bank_id);
    if (!b) throw F.err('Pilih rekening bank yang aktif');
    const amt = p.p_paid_amount == null ? num(s.amount) : num(p.p_paid_amount);
    if (amt <= 0 || amt > num(s.amount)) throw F.err(`Nilai bayar harus lebih dari 0 dan tidak melebihi Rp ${num(s.amount)}`);
    const rows = [];
    if (amt < num(s.amount)) {
      rows.push({ schedule_id: F.nid(), po_id: s.po_id, invoice_id: s.invoice_id || null, schedule_type: s.schedule_type, term_type: s.term_type,
        description: 'Sisa: ' + (s.description || ''), due_date: s.due_date || null, amount: num(s.amount) - amt, status: 'PLANNED', waiting_client: !!s.waiting_client,
        parent_schedule_id: s.schedule_id, Latihan_Untuk: s.Latihan_Untuk });
    }
    rows.push({ schedule_id: s.schedule_id, amount: amt, status: 'PAID', bank_id: b.bank_id, paid_amount: amt, paid_at: p.p_paid_date || F.today(),
      payment_ref: teks(p.p_payment_ref) || null, paid_by: a.nama });
    await F.persist('fin_pay_schedule', rows, `bayar ${s.description} ${rp(amt)}`);
    if (s.invoice_id) {
      const i = invOf(s.invoice_id);
      if (i && ['APPROVED', 'PARTIAL_PAID'].includes(i.status)) {
        const open = view('fin_pay_schedule').some((x) => sama(x.invoice_id, s.invoice_id) && !['PAID', 'CANCELLED'].includes(x.status));
        await F.persist('fin_invoice', [{ invoice_id: i.invoice_id, status: open ? 'PARTIAL_PAID' : 'PAID' }], 'status invoice ' + i.invoice_no);
      }
    }
    return { schedule_id: s.schedule_id, status: 'PAID', paid_amount: amt };
  };

  // ---------- dokumen gate ADVANCE ----------
  const prevCheck = RPC.fin_doc_checklist, prevAdd = RPC.fin_add_document, prevDel = RPC.fin_remove_document, prevVoucher = RPC.fin_voucher;
  RPC.fin_doc_checklist = async (p) => {
    if (p.p_gate !== 'ADVANCE') return prevCheck(p);
    F.sesi(p, ['fin-ap']);
    const s = schOf(p.p_ref_id);
    return { gate: 'ADVANCE', ref_id: p.p_ref_id, items: advChecklist(p.p_ref_id), missing: advMissing(p.p_ref_id), locked: !s || ['APPROVED', 'PAID'].includes(s.status) };
  };
  RPC.fin_add_document = async (p) => {
    if (p.p_gate !== 'ADVANCE') return prevAdd(p);
    const a = F.sesi(p, ['fin-ap']);
    const t = DOC_ADV.find((x) => x.doc_type === p.p_doc_type);
    if (!t || t.source !== 'UPLOAD') throw F.err(`Jenis dokumen ${p.p_doc_type} tidak bisa di-upload untuk tahap ini`);
    if (p.p_doc_type === 'ADV_BOND' && (!teks(p.p_ref_no) || !p.p_bond_expiry)) throw F.err('Jaminan Uang Muka wajib diisi nomor jaminan dan tanggal berlaku');
    await F.reload(true);
    const s = schOf(p.p_ref_id);
    if (!s || s.schedule_type !== 'ADVANCE') throw F.err(`Jadwal uang muka ${p.p_ref_id} tidak ditemukan`);
    const row = { doc_id: F.nid(), doc_type: p.p_doc_type, schedule_id: Number(p.p_ref_id), invoice_id: null, expense_id: null, request_id: null,
      file_url: p.p_file_url || null, file_id: p.p_file_id || null, file_name: p.p_file_name || null, ref_no: teks(p.p_ref_no) || null,
      bond_issuer: teks(p.p_bond_issuer) || null, bond_amount: p.p_bond_amount == null ? null : num(p.p_bond_amount), bond_expiry: p.p_bond_expiry || null,
      uploaded_by: a.nama, uploaded_at: F.now(), Latihan_Untuk: F.milik(a) };
    await F.persist('fin_document', [row], 'upload ' + t.doc_name);
    return { doc_id: row.doc_id, missing: advMissing(s.schedule_id), invoice_status: null };
  };
  RPC.fin_remove_document = async (p) => {
    const d0 = view('fin_document').find((x) => sama(x.doc_id, p.p_doc_id));
    if (!d0 || !d0.schedule_id) return prevDel(p);
    F.sesi(p, ['fin-ap']);
    const s = schOf(d0.schedule_id);
    if (!s || ['APPROVED', 'PAID'].includes(s.status)) throw F.err('Dokumen uang muka yang sudah disetujui tidak bisa dihapus');
    await F.persist('fin_document', [{ doc_id: d0.doc_id, doc_type: 'DIHAPUS', schedule_id: null, hapus_dari: 'ADVANCE:' + d0.schedule_id }], 'hapus dokumen uang muka');
    return { ok: true };
  };

  // ---------- bukti bank keluar jadwal pembayaran ----------
  RPC.fin_voucher = async (p) => {
    if (p.p_source !== 'payment_schedule') return prevVoucher(p);
    const a = F.sesi(p, ['fin-ap']);
    const s = schOf(p.p_id);
    if (!s || s.status !== 'PAID') throw F.err('Bukti bank keluar hanya untuk pembayaran yang sudah lunas');
    const po = poOf(s.po_id) || {}, b = bank(s.bank_id) || {}, i = s.invoice_id ? invOf(s.invoice_id) : null, amt = num(s.paid_amount);
    const debit = s.schedule_type === 'ADVANCE' ? ['1-1500', 'Uang Muka Pembelian'] : ['2-1100', 'Hutang Usaha'];
    return { voucher_no: 'BBK/LATIHAN/' + String(s.schedule_id).slice(-6), kind_label: s.schedule_type === 'ADVANCE' ? 'Uang muka vendor' : 'Pembayaran vendor',
      date: s.paid_at, payee: po.vendor_name, bank_label: b.label || '-', project_code: po.project_code || null, ref_no: s.payment_ref,
      description: s.description + (i ? ' · ' + i.invoice_no : '') + ' · ' + (po.po_number || ''), lines: [{ label: s.description, amount: amt }], amount: amt,
      journal_no: 'JV-LATIHAN', journal: [{ account: debit[0], name: debit[1], debit: amt, credit: 0 }, { account: '1-1200', name: 'Bank · ' + (b.label || ''), debit: 0, credit: amt }],
      signs: [], printed_by: a.nama, issued_at: s.paid_at };
  };
})();
