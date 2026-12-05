// =====================================================================================
// SmartFin BIMA — MODE LATIHAN · Modul 2 Hutang Vendor (AP)
// Tiruan fin_ap_overview, fin_create_invoice, fin_approve_invoice, fin_recheck_invoice,
// fin_cancel_invoice, serta checklist/upload dokumen gate INVOICE (Gate B).
// 3-way match meniru view finance.v_three_way_match: PO ↔ penerimaan ↔ invoice (non-batal).
// Data PO & penerimaan (dari SMMS) disiapkan Sheet per peserta: tab fin_po, fin_po_line;
// invoice di tab fin_invoice, fin_invoice_line, dokumen di fin_document (kolom invoice_id).
// =====================================================================================
(function () {
  const F = window.FINLAT, T = F.T, RPC = F.RPC, num = F.num, rp = F.rp;
  Object.assign(F.SYNC, { fin_po: 'po_id', fin_po_line: 'po_detail_id', fin_invoice: 'invoice_id', fin_invoice_line: 'line_id' });

  const DOC_INV = [
    { gate: 'INVOICE', doc_type: 'INV_PO', doc_name: 'PO / SO', rule: 'ALWAYS', source: 'SMMS', is_active: true, sort_order: 10 },
    { gate: 'INVOICE', doc_type: 'INV_DELIVERY', doc_name: 'Surat Jalan / DO vendor', rule: 'IF_PO', source: 'SMMS', is_active: true, sort_order: 20 },
    { gate: 'INVOICE', doc_type: 'INV_SITE_RECEIPT', doc_name: 'Bukti terima di site', rule: 'IF_PO', source: 'SMMS', is_active: true, sort_order: 30 },
    { gate: 'INVOICE', doc_type: 'INV_INVOICE', doc_name: 'Invoice asli vendor', rule: 'ALWAYS', source: 'UPLOAD', is_active: true, sort_order: 40 },
    { gate: 'INVOICE', doc_type: 'INV_TAX', doc_name: 'Faktur Pajak', rule: 'IF_PPN', source: 'UPLOAD', is_active: true, sort_order: 50 },
    { gate: 'INVOICE', doc_type: 'INV_WORK_REPORT', doc_name: 'Timesheet / Laporan pekerjaan', rule: 'IF_SO', source: 'UPLOAD', is_active: true, sort_order: 60 },
    { gate: 'INVOICE', doc_type: 'INV_RECEIPT', doc_name: 'Kwitansi', rule: 'OPTIONAL', source: 'UPLOAD', is_active: true, sort_order: 70 }];

  // PO demo untuk akun Trainer (tidak tersimpan di Sheet).
  T.fin_po = [{ po_id: 769001, po_number: 'PO-DEMO-001', doc_type: 'PO', vendor_id: 91001, vendor_name: 'CV Baja Mandiri', project_code: '015',
    term_text: '30 Days After Invoice Received', term_days: 30, mobilisasi_cost: 0, other_service_cost: 0, report: true, Latihan_Untuk: 'TRAINER' }];
  T.fin_po_line = [{ po_detail_id: 769101, po_id: 769001, item_description: 'Plat besi 6 mm 1,2 x 2,4 m (lembar)', po_qty: 10, po_unit_price: 1250000, qty_received: 10,
    sj_no: 'SJ-DEMO-01', site_receipt: 'TRM-DEMO', Latihan_Untuk: 'TRAINER' }];
  T.fin_invoice = []; T.fin_invoice_line = [];
  F.snapshotSeed();

  const sama = (a, b) => String(a) === String(b);
  const teks = (x) => (x == null ? '' : String(x)).trim();
  const view = (t) => F.view(t);
  const OPEN = ['RECEIVED', 'MATCHED', 'HOLD'];
  const poOf = (id) => view('fin_po').find((p) => sama(p.po_id, id)) || null;
  const invOf = (id) => view('fin_invoice').find((i) => sama(i.invoice_id, id)) || null;
  const linesOf = (id) => view('fin_invoice_line').filter((l) => sama(l.invoice_id, id));

  // ---------- 3-way match per baris PO ----------
  function match() {
    const live = new Set(view('fin_invoice').filter((i) => i.status !== 'CANCELLED').map((i) => String(i.invoice_id)));
    return view('fin_po_line').map((d) => {
      const ls = view('fin_invoice_line').filter((l) => sama(l.po_detail_id, d.po_detail_id) && live.has(String(l.invoice_id)));
      const qInv = ls.reduce((s, l) => s + num(l.qty), 0), rcv = num(d.qty_received), price = num(d.po_unit_price);
      let st = 'COCOK';
      if (!ls.length) st = 'BELUM_DITAGIH';
      else if (ls.some((l) => num(l.unit_price) !== price)) st = 'SELISIH_HARGA';
      else if (qInv > rcv) st = 'SELISIH_QTY';
      else if (qInv > num(d.po_qty)) st = 'MELEBIHI_PO';
      const po = poOf(d.po_id) || {};
      return { po_detail_id: d.po_detail_id, po_id: d.po_id, vendor_id: po.vendor_id, project_id: 'p-' + po.project_code, item_description: d.item_description,
        po_qty: num(d.po_qty), po_unit_price: price, qty_received: rcv, qty_invoiced: qInv, match_status: st,
        po_number: po.po_number, doc_type: po.doc_type, vendor_name: po.vendor_name, project_code: po.project_code };
    });
  }
  function chargesInvoiced(poId) {
    const live = view('fin_invoice').filter((i) => sama(i.po_id, poId) && i.status !== 'CANCELLED').map((i) => String(i.invoice_id));
    return view('fin_invoice_line').filter((l) => l.charge_type && live.includes(String(l.invoice_id))).reduce((s, l) => s + num(l.subtotal), 0);
  }

  // ---------- checklist dokumen gate INVOICE (meniru finance.doc_checklist) ----------
  function checklist(invId) {
    const i = invOf(invId); if (!i) return [];
    const po = poOf(i.po_id) || {}, isSo = String(po.doc_type || 'PO').toUpperCase() === 'SO', hasPpn = num(i.ppn_amount) > 0;
    const lineIds = linesOf(invId).filter((l) => l.po_detail_id).map((l) => String(l.po_detail_id));
    const poLines = view('fin_po_line').filter((l) => lineIds.includes(String(l.po_detail_id)));
    return DOC_INV.map((t) => {
      const required = t.rule === 'ALWAYS' || (t.rule === 'IF_PO' && !isSo) || (t.rule === 'IF_SO' && isSo) || (t.rule === 'IF_PPN' && hasPpn);
      let items = [], note = null;
      if (t.source === 'SMMS') {
        if (t.doc_type === 'INV_PO') items = po.report ? [{ label: po.po_number, url: null }] : [];
        if (t.doc_type === 'INV_DELIVERY') items = [...new Set(poLines.map((l) => l.sj_no).filter(Boolean))].map((x) => ({ label: 'SJ ' + x, url: null }));
        if (t.doc_type === 'INV_SITE_RECEIPT') {
          items = [...new Set(poLines.map((l) => l.site_receipt).filter(Boolean))].map((x) => ({ label: x, url: null }));
          if (!items.length) note = 'Belum dikirim ke site di SMMS';
        }
      } else {
        items = view('fin_document').filter((d) => d.doc_type === t.doc_type && sama(d.invoice_id, invId))
          .map((d) => ({ doc_id: d.doc_id, label: d.ref_no || d.file_name || 'Dokumen', url: d.file_url || null, uploaded_by: d.uploaded_by, uploaded_at: d.uploaded_at }));
      }
      return { doc_type: t.doc_type, doc_name: t.doc_name, source: t.source, required, ok: items.length > 0, items, note };
    });
  }
  const missing = (invId) => { const m = checklist(invId).filter((x) => x.required && !x.ok).map((x) => x.doc_name); return m.length ? m.join(', ') : null; };

  // meniru finance.refresh_invoice_status: hanya mengubah invoice yang masih terbuka
  function statusBaru(invId) {
    const i = invOf(invId); if (!i || !OPEN.includes(i.status)) return null;
    const m = match(), ids = linesOf(invId).filter((l) => l.po_detail_id).map((l) => String(l.po_detail_id));
    const holds = [...new Set(m.filter((x) => ids.includes(String(x.po_detail_id)) && x.match_status !== 'COCOK').map((x) => x.item_description + ': ' + x.match_status))];
    const po = poOf(i.po_id) || {}, cap = num(po.mobilisasi_cost) + num(po.other_service_cost), ch = chargesInvoiced(i.po_id);
    if (ch > cap) holds.push(`Biaya tambahan Rp ${ch} melebihi penawaran RFQ Rp ${cap}`);
    const docs = missing(invId);
    if (docs) holds.push('Dokumen belum lengkap: ' + docs);
    const hold = holds.length ? holds.join('; ') : null;
    return { invoice_id: i.invoice_id, status: hold ? 'HOLD' : 'MATCHED', hold_reason: hold };
  }
  // invoice terbuka lain yang memakai baris PO yang sama (meniru refresh_invoices_for_lines)
  function sejawat(invId, extraLines) {
    const ids = new Set(linesOf(invId).filter((l) => l.po_detail_id).map((l) => String(l.po_detail_id)).concat(extraLines || []));
    const invs = new Set(view('fin_invoice_line').filter((l) => l.po_detail_id && ids.has(String(l.po_detail_id))).map((l) => String(l.invoice_id)));
    return view('fin_invoice').filter((i) => invs.has(String(i.invoice_id)) && OPEN.includes(i.status));
  }
  async function segarkan(invIds, aksi) {
    const rows = invIds.map(statusBaru).filter(Boolean).filter((r) => { const i = invOf(r.invoice_id); return i.status !== r.status || (i.hold_reason || null) !== r.hold_reason; });
    if (rows.length) await F.persist('fin_invoice', rows, aksi || 'cek ulang status invoice');
  }
  F.invMissing = missing;

  // ---------- fin_ap_overview ----------
  RPC.fin_ap_overview = async (p) => {
    F.sesi(p, ['fin-ap']);
    const pl = match().sort((a, b) => num(a.po_id) - num(b.po_id) || num(a.po_detail_id) - num(b.po_detail_id));
    const poTerms = view('fin_po').map((po) => ({ po_id: po.po_id, term_text: po.term_text, term_kind: null, term_days: po.term_days, dp_pct: 0,
      mobilisasi_cost: num(po.mobilisasi_cost), other_service_cost: num(po.other_service_cost), charges_invoiced: chargesInvoiced(po.po_id) }));
    const invoices = view('fin_invoice').map((i) => {
      const po = poOf(i.po_id) || {};
      return { invoice_id: i.invoice_id, invoice_no: i.invoice_no, invoice_date: i.invoice_date, due_date: i.due_date, status: i.status, subtotal: num(i.subtotal),
        ppn_amount: num(i.ppn_amount), pph23_amount: num(i.pph23_amount), total_amount: num(i.total_amount), hold_reason: i.hold_reason || null,
        approved_by: i.approved_by || null, approved_at: i.approved_at || null, cancelled_by: i.cancelled_by || null, cancelled_at: i.cancelled_at || null,
        cancel_reason: i.cancel_reason || null, created_by: i.created_by, po_number: po.po_number, vendor_name: po.vendor_name,
        docs_missing: missing(i.invoice_id), docs_uploaded: view('fin_document').filter((d) => sama(d.invoice_id, i.invoice_id)).length };
    }).sort((a, b) => num(b.invoice_id) - num(a.invoice_id));
    return { poLines: pl, poTerms, docTypes: DOC_INV, invoices };
  };

  // ---------- fin_create_invoice ----------
  RPC.fin_create_invoice = async (p) => {
    const a = F.sesi(p, ['fin-ap']);
    await F.reload(true);
    const po = poOf(p.p_po_id);
    if (!po) throw F.err(`PO ${p.p_po_id} tidak ditemukan`);
    const lines = Array.isArray(p.p_lines) ? p.p_lines : [];
    if (!lines.length) throw F.err('Invoice harus punya minimal 1 baris');
    const no = teks(p.p_invoice_no);
    if (!no) throw F.err('No. invoice wajib diisi');
    if (view('fin_invoice').some((i) => sama(i.vendor_id, po.vendor_id) && i.invoice_no === no && i.status !== 'CANCELLED'))
      throw F.err(`Invoice nomor ${no} dari vendor ini sudah tercatat. Batalkan dulu yang lama kalau ingin input ulang.`);
    const own = view('fin_po_line').filter((l) => sama(l.po_id, po.po_id)).map((l) => String(l.po_detail_id));
    if (lines.some((l) => l.po_detail_id != null && !own.includes(String(l.po_detail_id)))) throw F.err('Ada baris item yang bukan milik PO ini');
    if (lines.some((l) => l.po_detail_id == null && !['MOBILISASI', 'OTHER_SERVICE'].includes(l.charge_type))) throw F.err('Jenis biaya tambahan harus MOBILISASI atau OTHER_SERVICE');
    const sub = lines.reduce((s, l) => s + (l.po_detail_id != null ? Math.round(num(l.qty) * num(l.unit_price) * 100) / 100 : num(l.amount)), 0);
    const ppn = num(p.p_ppn_amount), pph = num(p.p_pph23_amount);
    const inv = { invoice_id: F.nid(), invoice_no: no, vendor_id: po.vendor_id, po_id: po.po_id, invoice_date: p.p_invoice_date, due_date: p.p_due_date || null,
      subtotal: sub, ppn_amount: ppn, pph23_amount: pph, total_amount: sub + ppn - pph, faktur_pajak_no: teks(p.p_faktur_pajak_no) || null, notes: p.p_notes || null,
      status: 'RECEIVED', hold_reason: null, created_by: a.nama, created_by_id: a.id, created_at: F.now(), Latihan_Untuk: F.milik(a) };
    const rows = lines.filter((l) => (l.po_detail_id != null ? num(l.qty) > 0 : num(l.amount) > 0)).map((l) => ({
      line_id: F.nid(), invoice_id: inv.invoice_id, po_detail_id: l.po_detail_id != null ? Number(l.po_detail_id) : null,
      qty: l.po_detail_id != null ? num(l.qty) : 1, unit_price: l.po_detail_id != null ? num(l.unit_price) : num(l.amount),
      charge_type: l.po_detail_id != null ? null : l.charge_type, description: teks(l.description) || null,
      subtotal: l.po_detail_id != null ? Math.round(num(l.qty) * num(l.unit_price) * 100) / 100 : num(l.amount), Latihan_Untuk: F.milik(a) }));
    // simpan lokal dulu agar status dihitung dengan baris baru
    await F.persistMany([['fin_invoice', [inv]], ['fin_invoice_line', rows]], `catat invoice ${no} ${rp(inv.total_amount)}`);
    const st = statusBaru(inv.invoice_id);
    await F.persist('fin_invoice', [st], 'status invoice ' + no);
    return { invoice_id: inv.invoice_id, status: st.status, hold_reason: st.hold_reason, total_amount: inv.total_amount };
  };

  RPC.fin_approve_invoice = async (p) => {
    const a = F.sesi(p, ['fin-ap'], 'AI');
    await F.reload(true);
    const i = invOf(p.p_invoice_id);
    if (!i) throw F.err('Invoice tidak ditemukan');
    const st = statusBaru(i.invoice_id);
    if (st) await F.persist('fin_invoice', [st], 'cek status invoice ' + i.invoice_no);
    const now = invOf(i.invoice_id);
    if (now.status !== 'MATCHED') throw F.err(`Invoice belum bisa di-approve (status ${now.status || '-'}): ${now.hold_reason || 'cek data invoice'}`);
    await F.persist('fin_invoice', [{ invoice_id: i.invoice_id, status: 'APPROVED', approved_by: a.nama, approved_at: F.now() }], `approve invoice ${i.invoice_no}`);
    return { invoice_id: i.invoice_id, status: 'APPROVED' };
  };

  RPC.fin_recheck_invoice = async (p) => {
    F.sesi(p, ['fin-ap']);
    await F.reload(true);
    const i = invOf(p.p_invoice_id);
    if (!i) throw F.err('Invoice tidak ditemukan');
    await segarkan([i.invoice_id].concat(sejawat(i.invoice_id).map((x) => x.invoice_id)).filter((v, k, arr) => arr.indexOf(v) === k), 'cek ulang invoice ' + i.invoice_no);
    const n = invOf(i.invoice_id);
    return { invoice_id: n.invoice_id, status: n.status, hold_reason: n.hold_reason || null };
  };

  RPC.fin_cancel_invoice = async (p) => {
    const a = F.sesi(p, ['fin-ap']);
    await F.reload(true);
    const i = invOf(p.p_invoice_id);
    if (!i) throw F.err('Invoice tidak ditemukan');
    if (i.status === 'CANCELLED') throw F.err('Invoice ini sudah dibatalkan');
    if (!OPEN.includes(i.status)) throw F.err(`Invoice berstatus ${i.status} tidak bisa dibatalkan (sudah di-approve). Koreksi lewat jurnal penyesuaian.`);
    if (!teks(p.p_reason)) throw F.err('Alasan pembatalan wajib diisi');
    const peers = sejawat(i.invoice_id).filter((x) => !sama(x.invoice_id, i.invoice_id)).map((x) => x.invoice_id);
    await F.persist('fin_invoice', [{ invoice_id: i.invoice_id, status: 'CANCELLED', cancel_reason: teks(p.p_reason), cancelled_by: a.nama, cancelled_at: F.now() }], `batalkan invoice ${i.invoice_no}`);
    await segarkan(peers, 'cek ulang invoice setelah pembatalan');
    return { invoice_id: i.invoice_id, status: 'CANCELLED' };
  };

  // ---------- dokumen: tambah gate INVOICE ke fungsi Modul 1 ----------
  const prevCheck = RPC.fin_doc_checklist, prevAdd = RPC.fin_add_document, prevDel = RPC.fin_remove_document;
  RPC.fin_doc_checklist = async (p) => {
    if (p.p_gate !== 'INVOICE') return prevCheck(p);
    F.sesi(p, ['fin-ap']);
    const i = invOf(p.p_ref_id);
    return { gate: 'INVOICE', ref_id: p.p_ref_id, items: checklist(p.p_ref_id), missing: missing(p.p_ref_id), locked: !i || !OPEN.includes(i.status) };
  };
  RPC.fin_add_document = async (p) => {
    if (p.p_gate !== 'INVOICE') return prevAdd(p);
    const a = F.sesi(p, ['fin-ap']);
    const t = DOC_INV.find((x) => x.doc_type === p.p_doc_type);
    if (!t || t.source !== 'UPLOAD') throw F.err(`Jenis dokumen ${p.p_doc_type} tidak bisa di-upload untuk tahap ini`);
    await F.reload(true);
    const i = invOf(p.p_ref_id);
    if (!i) throw F.err(`Invoice ${p.p_ref_id} tidak ditemukan`);
    if (!OPEN.includes(i.status)) throw F.err('Dokumen invoice yang sudah di-approve / dibatalkan tidak bisa diubah');
    const row = { doc_id: F.nid(), doc_type: p.p_doc_type, invoice_id: Number(p.p_ref_id), expense_id: null, request_id: null,
      file_url: p.p_file_url || null, file_id: p.p_file_id || null, file_name: p.p_file_name || null, ref_no: teks(p.p_ref_no) || null,
      uploaded_by: a.nama, uploaded_at: F.now(), Latihan_Untuk: F.milik(a) };
    await F.persist('fin_document', [row], 'upload ' + t.doc_name);
    await segarkan([i.invoice_id], 'status invoice setelah upload');
    return { doc_id: row.doc_id, missing: missing(i.invoice_id), invoice_status: invOf(i.invoice_id).status };
  };
  RPC.fin_remove_document = async (p) => {
    const d0 = view('fin_document').find((x) => sama(x.doc_id, p.p_doc_id));
    if (!d0 || !d0.invoice_id) return prevDel(p);
    F.sesi(p, ['fin-ap']);
    const i = invOf(d0.invoice_id);
    if (!i || !OPEN.includes(i.status)) throw F.err('Dokumen invoice yang sudah di-approve / dibatalkan tidak bisa dihapus');
    await F.persist('fin_document', [{ doc_id: d0.doc_id, doc_type: 'DIHAPUS', invoice_id: null, hapus_dari: 'INVOICE:' + d0.invoice_id }], 'hapus dokumen invoice');
    await segarkan([i.invoice_id], 'status invoice setelah hapus dokumen');
    return { ok: true };
  };
})();
