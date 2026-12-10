// =====================================================================================
// SmartFin BIMA — MODE LATIHAN: tampilan (dimuat SESUDAH ../app.js)
// - Menu dibatasi ke modul yang didaftarkan peserta (PIC/Author asli diabaikan).
// - Halaman "Tugas & Nilai" (soal, foto nota, progres, rapor, ringkasan nilai) dan "Post-test"
//   (RPC latihan_quiz_start / latihan_quiz_submit, mesin post-test yang sama dengan SmartFin).
// =====================================================================================
/* global NAV, ICON, loaders, buildNav, go, session */
(function () {
  const F = window.FINLAT, DB = window.LATIHAN_DB || {};
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = (v) => (v == null || v === '' ? '—' : Number(v).toLocaleString('id-ID', { maximumFractionDigits: 1 }));
  const rp = (v) => 'Rp ' + Number(v || 0).toLocaleString('id-ID');

  const css = `
  .lt-wrap{max-width:1000px}
  .lt-card{background:#fff;border:1px solid var(--line,#e7e3dc);border-radius:14px;margin-bottom:16px;overflow:hidden}
  .lt-card h4{margin:0;padding:12px 16px;background:#FDF0EB;color:#9A3412;font-size:14.5px;display:flex;justify-content:space-between;gap:10px}
  .lt-card table{width:100%;border-collapse:collapse} .lt-card td{padding:9px 16px;border-top:1px solid #f1ede6;vertical-align:top;font-size:13.5px}
  .lt-card td.k{width:200px;color:#6b6f76;font-weight:600} .lt-card td.v{white-space:pre-line} .lt-card td.p{text-align:right;white-space:nowrap;font-weight:700;width:80px}
  .lt-note{padding:9px 16px;color:#9A3412;font-size:12.5px;background:#fffaf6;border-top:1px solid #f1ede6}
  .lt-kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:12px;margin-bottom:16px}
  .lt-kpi{background:#fff;border:1px solid var(--line,#e7e3dc);border-radius:14px;padding:14px 16px}
  .lt-kpi b{display:block;font-size:28px;color:#D94E34;line-height:1.2} .lt-kpi span{color:#6b6f76;font-size:12.5px}
  .lt-kpi.good b{color:#15803d} .lt-kpi.bad b{color:#b91c1c}
  .lt-btns{display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin:4px 0 18px}
  .lt-msg{color:#b91c1c;font-size:13px} .lt-ok{color:#15803d} .lt-ng{color:#b91c1c} .lt-muted{color:#6b6f76;font-size:13px}
  .lt-warn{border:1px solid #f5c38b;background:#fff7ed;color:#9A3412;border-radius:12px;padding:10px 14px;margin:0 0 16px;font-size:13.5px} .lt-warn ul{margin:6px 0 0 18px;padding:0}
  .lt-notas{display:flex;gap:8px;flex-wrap:wrap;padding:10px 16px;border-top:1px solid #f1ede6}
  .lt-q{padding:14px 16px;border-top:1px solid #f1ede6} .lt-q p{margin:0 0 8px;font-weight:600}
  .lt-q label{display:flex;gap:10px;align-items:flex-start;padding:7px 10px;border:1px solid #ece7df;border-radius:10px;margin:6px 0;cursor:pointer;font-weight:400}
  .lt-q label:hover{background:#fffaf6} .lt-q input{margin-top:4px}
  .lt-timer{position:sticky;top:64px;z-index:5;background:#1f2329;color:#fff;border-radius:12px;padding:10px 16px;margin-bottom:12px;display:flex;justify-content:space-between;font-weight:700}
  .lt-timer.low{background:#b91c1c}`;
  const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);

  // ---------- halaman & menu ----------
  document.getElementById('main').insertAdjacentHTML('beforeend', `
    <section id="page-lt-tugas" class="page" hidden><div class="page-head"><div><h1>Tugas &amp; Nilai</h1>
      <p class="muted">Mode latihan: soal praktik, foto nota untuk dilampirkan, progres, rapor praktik, dan ringkasan nilai Anda.</p></div></div>
      <div class="lt-wrap" id="ltTugasBody"></div></section>
    <section id="page-lt-post" class="page" hidden><div class="page-head"><div><h1>Post-test</h1>
      <p class="muted">Post-test resmi modul ini. Nilai tersimpan di SmartFin, jatah percobaan sama dengan di halaman Training SmartFin.</p></div></div>
      <div class="lt-wrap" id="ltPostBody"></div></section>`);
  ICON['lt-tugas'] = ICON.panduan; ICON['lt-post'] = ICON.training;
  NAV.unshift({ group: 'Latihan', items: [{ page: 'lt-tugas', label: 'Tugas & Nilai', pic: '*' }, { page: 'lt-post', label: 'Post-test', pic: '*' }] });
  loaders['lt-tugas'] = () => renderTugas();
  loaders['lt-post'] = () => renderPost();
  const picAsli = new Map();
  NAV.forEach((g) => g.items.forEach((i) => picAsli.set(i.page, i.pic)));
  function terapkanMenu() {
    const a = F.akunAktif(), pages = F.pagesOf(a);
    NAV.forEach((g) => g.items.forEach((i) => {
      if (i.page.startsWith('lt-')) i.pic = a && a.peserta ? '*' : 'x-latihan';
      else if (i.page === 'panduan') i.pic = '*';
      else i.pic = pages.includes(i.page) ? picAsli.get(i.page) : 'x-latihan';
    }));
  }
  const startAsli = window.startApp;
  window.startApp = function () { terapkanMenu(); return startAsli.apply(this, arguments); };
  terapkanMenu();
  try {
    if (session && session.token) {
      buildNav(); go(location.hash.slice(1));
      // Refresh halaman (F5): daftar peserta dimuat dulu dari Sheet, baru menu modul peserta bisa diterapkan.
      const tujuan = location.hash.slice(1);
      Promise.resolve(F.reload(false)).then(() => { terapkanMenu(); buildNav(); go(tujuan); }).catch(() => {});
    }
  } catch (e) { /* belum login */ }
  // Login: label & teks
  const lf = document.querySelector('.lf-badge'); if (lf) lf.textContent = 'Mode Latihan · Training SmartFin';
  const h1 = document.querySelector('#loginForm h1'); if (h1) h1.textContent = 'Aplikasi Latihan SmartFin';
  const sub = document.querySelector('#loginForm p.muted'); if (sub) sub.textContent = 'Pilih nama Anda (sesuai modul training), lalu masukkan password SMMS / Fusion4.';

  // ---------- akses Sheet & database (RPC latihan_*) ----------
  const token = () => sessionStorage.getItem('latihan_token') || '';
  async function sheet(action) {
    const a = F.akunAktif(), url = String(window.LATIHAN_SHEET_URL || '').trim();
    if (!url) throw new Error('Google Sheet latihan belum diatur.');
    const res = await F.realFetch(url, { method: 'POST', body: JSON.stringify({ action, result_id: a.resultId, kode: sessionStorage.getItem('latihan_kode') || '' }) });
    const j = await res.json();
    if (!j || j.ok !== true) throw new Error((j && j.message) || 'Sheet latihan tidak merespons.');
    return j;
  }
  async function db(fn, extra) {
    if (!token()) throw new Error('Sesi latihan tidak ditemukan. Silakan logout lalu login lagi.');
    const res = await F.realFetch(`${DB.url}/rest/v1/rpc/${fn}`, { method: 'POST',
      headers: { apikey: DB.key, Authorization: `Bearer ${DB.key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(Object.assign({ p_token: token() }, extra || {})) });
    const j = await res.json().catch(() => null);
    if (!res.ok) throw new Error((j && (j.message || j.hint)) || ('Server menolak (' + res.status + ')'));
    return j;
  }

  // ---------- foto nota (gambar dibuat di browser, untuk dilampirkan saat input nota) ----------
  function gambarNota(n) {
    const W = 560, items = n.items || [], H = 330 + items.length * 30;
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const g = c.getContext('2d');
    g.fillStyle = '#fbfaf6'; g.fillRect(0, 0, W, H);
    g.fillStyle = '#1f2329'; g.textAlign = 'center';
    g.font = 'bold 24px monospace'; g.fillText(n.toko, W / 2, 46);
    g.font = '15px monospace'; g.fillText(n.alamat || '', W / 2, 70);
    g.textAlign = 'left'; g.font = '15px monospace';
    g.fillText('No. ' + n.no, 30, 108); g.textAlign = 'right'; g.fillText('Tgl ' + n.tanggal, W - 30, 108);
    g.strokeStyle = '#999'; g.setLineDash([5, 4]); g.beginPath(); g.moveTo(24, 122); g.lineTo(W - 24, 122); g.stroke();
    let y = 152;
    items.forEach((it) => {
      g.textAlign = 'left'; g.fillText(String(it[0]).slice(0, 34), 30, y);
      g.textAlign = 'right'; g.fillText(Number(it[1] * it[2]).toLocaleString('id-ID'), W - 30, y);
      g.textAlign = 'left'; g.fillStyle = '#6b6f76'; g.font = '13px monospace'; g.fillText(`  ${it[1]} x ${Number(it[2]).toLocaleString('id-ID')}`, 30, y + 17);
      g.fillStyle = '#1f2329'; g.font = '15px monospace'; y += 40;
    });
    g.beginPath(); g.moveTo(24, y - 12); g.lineTo(W - 24, y - 12); g.stroke(); g.setLineDash([]);
    if (n.ppn) { g.textAlign = 'left'; g.fillText('PPN 11%', 30, y + 14); g.textAlign = 'right'; g.fillText(Number(n.ppn).toLocaleString('id-ID'), W - 30, y + 14); y += 28; }
    g.font = 'bold 19px monospace'; g.textAlign = 'left'; g.fillText('TOTAL', 30, y + 18); g.textAlign = 'right'; g.fillText('Rp ' + Number(n.total).toLocaleString('id-ID'), W - 30, y + 18);
    g.font = '14px monospace'; g.textAlign = 'center'; g.fillStyle = '#6b6f76';
    g.fillText(n.ppn ? 'Faktur pajak terlampir' : 'Terima kasih', W / 2, y + 60);
    g.fillStyle = 'rgba(217,78,52,.16)'; g.font = 'bold 54px sans-serif'; g.save(); g.translate(W / 2, H / 2 + 20); g.rotate(-0.35); g.fillText('LATIHAN', 0, 0); g.restore();
    return c;
  }
  const watermark = (g, W, H) => { g.fillStyle = 'rgba(217,78,52,.16)'; g.font = 'bold 64px sans-serif'; g.textAlign = 'center'; g.save(); g.translate(W / 2, H / 2 + 20); g.rotate(-0.35); g.fillText('LATIHAN', 0, 0); g.restore(); };
  // invoice vendor (Modul 2)
  function gambarInvoice(n) {
    const W = 760, items = n.items || [], H = 440 + items.length * 34 + (n.mob ? 30 : 0);
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const g = c.getContext('2d'), f = (v) => Number(v).toLocaleString('id-ID');
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, W, H); g.fillStyle = '#B8441A'; g.fillRect(0, 0, W, 8);
    g.fillStyle = '#1f2329'; g.textAlign = 'left'; g.font = 'bold 24px sans-serif'; g.fillText(n.toko, 36, 52);
    g.font = '14px sans-serif'; g.fillStyle = '#555'; g.fillText(n.alamat || '', 36, 74); g.fillText('NPWP ' + (n.npwp || '-'), 36, 94);
    g.textAlign = 'right'; g.fillStyle = '#1f2329'; g.font = 'bold 30px sans-serif'; g.fillText('INVOICE', W - 36, 56);
    g.font = '14px sans-serif';
    [['No. Invoice', n.no], ['Tanggal', n.tanggal], ['Jatuh tempo', n.due], ['Ref. PO/SO', n.po]].forEach(([k, v], i) => { g.fillStyle = '#666'; g.fillText(k, W - 200, 86 + i * 20); g.fillStyle = '#1f2329'; g.fillText(v, W - 36, 86 + i * 20); });
    g.textAlign = 'left'; g.fillStyle = '#666'; g.fillText('Kepada:', 36, 140); g.fillStyle = '#1f2329'; g.font = 'bold 15px sans-serif'; g.fillText(n.kepada || 'PT Bilal Mitra Aryatama', 36, 160);
    g.font = '13px sans-serif'; g.fillStyle = '#555'; g.fillText('Balikpapan, Kalimantan Timur', 36, 178);
    let y = 214; g.fillStyle = '#f3efe8'; g.fillRect(30, y - 20, W - 60, 30); g.fillStyle = '#1f2329'; g.font = 'bold 13px sans-serif';
    g.fillText('Uraian', 40, y); g.textAlign = 'right'; g.fillText('Qty', W - 300, y); g.fillText('Harga satuan', W - 170, y); g.fillText('Jumlah', W - 40, y);
    g.font = '14px sans-serif'; y += 34;
    const baris = (ur, q, h, j) => { g.textAlign = 'left'; g.fillText(ur, 40, y); g.textAlign = 'right'; if (q !== '') g.fillText(q, W - 300, y); if (h !== '') g.fillText(h, W - 170, y); g.fillText(j, W - 40, y); y += 34; };
    items.forEach((it) => baris(String(it[0]).slice(0, 46), f(it[1]), f(it[2]), f(it[1] * it[2])));
    if (n.mob) baris('Biaya mobilisasi', '', '', f(n.mob));
    g.strokeStyle = '#ccc'; g.beginPath(); g.moveTo(30, y - 18); g.lineTo(W - 30, y - 18); g.stroke(); y += 6;
    const tot = (k, v, b) => { g.font = (b ? 'bold 17px' : '14px') + ' sans-serif'; g.textAlign = 'right'; g.fillText(k, W - 200, y); g.fillText(v, W - 40, y); y += b ? 32 : 26; };
    if (n.ppn) { tot('Subtotal (DPP)', f(n.subtotal)); tot('PPN 11%', f(n.ppn)); } tot('TOTAL', 'Rp ' + f(n.total), true);
    g.textAlign = 'left'; g.font = '13px sans-serif'; g.fillStyle = '#555';
    g.fillText(n.faktur ? 'Faktur Pajak No. ' + n.faktur + ' (terlampir)' : 'Uang muka dipotong dari tagihan pelunasan.', 36, y + 10);
    if (n.catatan) g.fillText('Catatan: ' + n.catatan, 36, y + 30);
    g.fillText('Pembayaran ke rekening ' + n.toko + ' sesuai data vendor.', 36, y + (n.catatan ? 50 : 30));
    watermark(g, W, H);
    return c;
  }
  function gambarFaktur(n) {
    const c = document.createElement('canvas'); c.width = 620; c.height = 340;
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 620, 340); g.fillStyle = '#1f2329'; g.textAlign = 'left';
    g.font = 'bold 20px sans-serif'; g.fillText('FAKTUR PAJAK', 30, 44); g.font = '15px sans-serif';
    const no = n.faktur || ('010.000-26.' + String(n.no).replace(/\D/g, '').padStart(8, '0'));
    const dpp = n.jenis === 'invoice' ? n.subtotal : n.total - n.ppn;
    [['Penjual', n.toko], ['Pembeli', n.jenis === 'invoice' ? (n.kepada || 'PT Bilal Mitra Aryatama') : 'PT Bilal Mitra Aryatama'], ['No. Faktur', no], ['Tanggal', n.tanggal],
      ['DPP', rp(dpp)], ['PPN', rp(n.ppn)]].forEach(([k, v], i) => { g.fillText(k, 30, 88 + i * 34); g.fillText(': ' + v, 160, 88 + i * 34); });
    watermark(g, 620, 340);
    return c;
  }
  function gambarTimesheet(n) {
    const hari = Number(n.hari || 1), W = 620, H = 260 + hari * 30;
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); g.fillStyle = '#1f2329'; g.textAlign = 'left';
    g.font = 'bold 20px sans-serif'; g.fillText('TIMESHEET PEKERJAAN', 30, 44); g.font = '14px sans-serif';
    g.fillText(n.toko + ' · Ref ' + n.po, 30, 70); g.fillText('Alat: Mobile crane 25 T + operator · Lokasi: site proyek 014', 30, 92);
    let y = 130; g.font = 'bold 13px sans-serif'; ['Hari ke', 'Jam kerja', 'Pekerjaan', 'Paraf site'].forEach((h, i) => g.fillText(h, 30 + i * 140, y)); g.font = '13px sans-serif';
    for (let k = 1; k <= hari; k++) { y += 30; [String(k), '08.00–17.00', 'Lifting pipa & material', '✓'].forEach((v, i) => g.fillText(v, 30 + i * 140, y)); }
    y += 46; g.font = 'bold 14px sans-serif'; g.fillText('Total: ' + hari + ' hari kerja · disetujui pengawas site', 30, y);
    watermark(g, W, H);
    return c;
  }
  function gambarJaminan(n) {
    const W = 680, H = 420, c = document.createElement('canvas'); c.width = W; c.height = H;
    const g = c.getContext('2d'); g.fillStyle = '#fffdf7'; g.fillRect(0, 0, W, H); g.strokeStyle = '#1f3a68'; g.lineWidth = 3; g.strokeRect(14, 14, W - 28, H - 28);
    g.fillStyle = '#1f3a68'; g.textAlign = 'center'; g.font = 'bold 22px serif'; g.fillText(n.penerbit, W / 2, 56);
    g.font = 'bold 18px serif'; g.fillText('JAMINAN UANG MUKA (ADVANCE PAYMENT BOND)', W / 2, 88);
    g.textAlign = 'left'; g.fillStyle = '#1f2329'; g.font = '15px serif';
    [['No. Jaminan', n.no], ['Penerbit', n.penerbit], ['Terjamin', n.toko], ['Penerima jaminan', 'PT Bilal Mitra Aryatama'], ['Untuk', 'Uang muka ' + n.po],
      ['Nilai jaminan', rp(n.nilai)], ['Tanggal terbit', n.tanggal], ['Berlaku sampai', n.expiry]].forEach(([k, v], i) => { g.fillText(k, 48, 136 + i * 30); g.fillText(': ' + v, 230, 136 + i * 30); });
    watermark(g, W, H);
    return c;
  }
  function gambarKoran(n) {
    const rows = (n.rows || []).slice().sort((a, b) => String(a[0]).localeCompare(String(b[0])));
    const W = 820, H = 250 + rows.length * 30, c = document.createElement('canvas'); c.width = W; c.height = H;
    const g = c.getContext('2d'), f = (v) => Number(v).toLocaleString('id-ID');
    g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); g.fillStyle = '#1f3a68'; g.fillRect(0, 0, W, 56);
    g.fillStyle = '#fff'; g.font = 'bold 20px sans-serif'; g.textAlign = 'left'; g.fillText('REKENING KORAN', 24, 36);
    g.textAlign = 'right'; g.font = '14px sans-serif'; g.fillText(n.bank, W - 24, 34);
    g.fillStyle = '#1f2329'; g.textAlign = 'left'; g.font = '14px sans-serif';
    g.fillText('PT Bilal Mitra Aryatama · No. rekening ' + n.no, 24, 84); g.fillText('Periode ' + n.periode, 24, 104);
    let y = 140; g.fillStyle = '#eef2f8'; g.fillRect(16, y - 20, W - 32, 28); g.fillStyle = '#1f2329'; g.font = 'bold 13px sans-serif';
    g.fillText('Tanggal', 24, y); g.fillText('Keterangan', 130, y); g.textAlign = 'right'; g.fillText('Debet', 560, y); g.fillText('Kredit', 680, y); g.fillText('Saldo', W - 24, y);
    g.font = '13px sans-serif'; y += 30; let bal = Number(n.saldo_awal || 0);
    g.textAlign = 'left'; g.fillText('', 24, y); g.fillText('SALDO AWAL', 130, y); g.textAlign = 'right'; g.fillText(f(bal), W - 24, y); y += 30;
    rows.forEach((r) => {
      bal += Number(r[2]); g.textAlign = 'left'; g.fillText(r[0], 24, y); g.fillText(String(r[1]).slice(0, 44), 130, y); g.textAlign = 'right';
      if (r[2] < 0) g.fillText(f(-r[2]), 560, y); else g.fillText(f(r[2]), 680, y); g.fillText(f(bal), W - 24, y); y += 30;
    });
    g.strokeStyle = '#999'; g.beginPath(); g.moveTo(16, y - 18); g.lineTo(W - 16, y - 18); g.stroke();
    g.font = 'bold 15px sans-serif'; g.textAlign = 'left'; g.fillText('SALDO AKHIR', 130, y + 6); g.textAlign = 'right'; g.fillText('Rp ' + f(bal), W - 24, y + 6);
    watermark(g, W, H);
    return c;
  }
  function unduhNota(n, jenis) {
    if (n.jenis === 'invoice' || n.jenis === 'timesheet' || n.jenis === 'jaminan' || n.jenis === 'koran') {
      const c = jenis === 'faktur' ? gambarFaktur(n) : n.jenis === 'timesheet' ? gambarTimesheet(n) : n.jenis === 'jaminan' ? gambarJaminan(n) : n.jenis === 'koran' ? gambarKoran(n) : gambarInvoice(n);
      const a = document.createElement('a'); a.href = c.toDataURL('image/png');
      a.download = `${jenis === 'faktur' ? 'faktur' : n.jenis}-${String(n.jenis === 'koran' ? n.bank.split(' ')[0] + n.no : n.no).replace(/[^A-Za-z0-9-]/g, '-')}.png`;
      document.body.appendChild(a); a.click(); a.remove(); return;
    }
    let c = gambarNota(n);
    if (jenis === 'faktur') {
      c = document.createElement('canvas'); c.width = 560; c.height = 300;
      const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 560, 300); g.fillStyle = '#1f2329';
      g.font = 'bold 20px sans-serif'; g.fillText('FAKTUR PAJAK', 30, 44); g.font = '15px sans-serif';
      [['Penjual', n.toko], ['No. Faktur', '010.000-26.' + String(n.no).replace(/\D/g, '').padStart(8, '0')], ['Tanggal', n.tanggal],
        ['DPP', rp(n.total - n.ppn)], ['PPN', rp(n.ppn)]].forEach(([k, v], i) => { g.fillText(k, 30, 90 + i * 32); g.fillText(': ' + v, 160, 90 + i * 32); });
      g.fillStyle = 'rgba(217,78,52,.16)'; g.font = 'bold 54px sans-serif'; g.fillText('LATIHAN', 170, 270);
    }
    const a = document.createElement('a');
    a.href = c.toDataURL('image/png'); a.download = `${jenis === 'faktur' ? 'faktur' : 'nota'}-${String(n.no).replace(/[^A-Za-z0-9-]/g, '')}.png`;
    document.body.appendChild(a); a.click(); a.remove();
  }

  // ---------- Tugas & Nilai ----------
  let yakin = false, dataTugas = null;
  const tabelSoal = (t, ti) => `<div class="lt-card"><h4>${esc(t.judul)}</h4><table>${t.baris.map((b) => `<tr><td class="k">${esc(b[0])}</td><td class="v">${esc(b[1])}</td></tr>`).join('')}</table>
    ${(t.nota || []).length ? `<div class="lt-notas"><span class="lt-muted" style="align-self:center">${t.nota.some((n) => n.jenis) ? 'Dokumen vendor untuk dilampirkan:' : 'Foto nota untuk dilampirkan:'}</span>${t.nota.map((n, ni) =>
      `<button type="button" class="btn ghost small" data-lt-nota="${ti}:${ni}">⬇ ${esc(n.label || n.no)}</button>${n.ppn ? `<button type="button" class="btn ghost small" data-lt-faktur="${ti}:${ni}">⬇ Faktur ${esc(n.label || n.no)}</button>` : ''}`).join('')}</div>` : ''}
    ${t.catatan ? `<div class="lt-note">${esc(t.catatan)}</div>` : ''}</div>`;
  const tabelNilai = (t) => `<div class="lt-card"><h4><span>${esc(t.judul)}</span><span>${esc(t.nilai)} / 100</span></h4><table>${t.rincian.map((r) => {
    const cls = r.poin >= r.maks && r.maks > 0 ? 'lt-ok' : (r.poin <= 0 ? 'lt-ng' : '');
    return `<tr><td class="k">${esc(r.label)}</td><td class="v">${esc(r.ket)}</td><td class="p ${cls}">${r.maks ? `${esc(r.poin)}/${esc(r.maks)}` : esc(r.poin)}</td></tr>`;
  }).join('')}</table></div>`;
  function ringkasan(stt, rapor) {
    if (!stt) return '';
    const prak = stt.practice_score != null ? Number(stt.practice_score) : (rapor ? Number(rapor.nilai) : null);
    const test = stt.score != null ? Number(stt.score) : null, wT = Number(stt.w_test), wP = Number(stt.w_practice);
    const akhir = stt.final_score != null ? Number(stt.final_score) : (test != null && prak != null ? Math.round((test * wT + prak * wP) / (wT + wP) * 10) / 10 : null);
    const lulus = akhir != null && akhir >= Number(stt.pass_score) && test >= Number(stt.min_test) && prak >= Number(stt.min_practice);
    return `<div class="lt-kpis">
      <div class="lt-kpi ${test == null ? '' : test >= stt.min_test ? 'good' : 'bad'}"><b>${num(test)}</b><span>Post-test (terbaik) · min ${num(stt.min_test)}</span></div>
      <div class="lt-kpi ${prak == null ? '' : prak >= stt.min_practice ? 'good' : 'bad'}"><b>${num(prak)}</b><span>Praktik · min ${num(stt.min_practice)}${stt.practice_score == null && rapor ? ' (belum diambil trainer)' : ''}</span></div>
      <div class="lt-kpi ${akhir == null ? '' : lulus ? 'good' : 'bad'}"><b>${num(akhir)}</b><span>Nilai akhir = ${num(wT)}% post-test + ${num(wP)}% praktik · lulus ≥ ${num(stt.pass_score)}${stt.final_score != null ? '' : ' (estimasi)'}</span></div>
      <div class="lt-kpi ${stt.passed ? 'good' : ''}"><b style="font-size:20px">${stt.passed ? 'LULUS' : (akhir != null ? (lulus ? 'Memenuhi syarat' : 'Belum lulus') : 'Belum lengkap')}</b><span>${stt.cert_no ? 'Sertifikat ' + esc(stt.cert_no) + ' (cetak di SmartFin)' : (lulus && !stt.passed ? 'Sertifikat terbit setelah trainer mengambil nilai praktik' : 'Selesaikan post-test & praktik')}</span></div>
    </div>`;
  }
  // Ulang praktik bila nilai di bawah batas minimal (jatah percobaan diatur di Code.gs: ULANG_MAKS, ULANG_BATAS).
  function riwayatUlang(riw) {
    if (!Array.isArray(riw) || !riw.length) return '';
    return `<p class="lt-muted">Riwayat praktik: ${riw.map((x) => `percobaan ${esc(x.percobaan)} = ${esc(x.nilai)}`).join(' · ')}</p>`;
  }
  function kotakUlang(r, pesan) {
    if (!r || !r.boleh_ulang) {
      if (r && Number(r.nilai) < Number(r.batas_ulang || 60) && Number(r.percobaan) >= Number(r.maks_percobaan || 1))
        return `<div class="lt-warn">Jatah ulang praktik sudah habis (${esc(r.maks_percobaan)} kali percobaan). Hubungi trainer.</div>`;
      return '';
    }
    const sisa = Number(r.maks_percobaan) - Number(r.percobaan);
    return `<div class="lt-warn"><b>Nilai praktik di bawah batas minimal ${esc(r.batas_ulang)}.</b> Anda boleh mengulang praktik dengan soal baru (sisa ${sisa} kali kesempatan).
      Semua data latihan Anda saat ini dihapus dan nilai percobaan barulah yang dipakai.
      <div class="lt-btns" style="margin-top:10px"><button type="button" class="btn primary" data-lt="ulang">${ulangYakin ? 'Ya, hapus data latihan & ulangi praktik' : 'Ulangi praktik'}</button>
      <span class="lt-msg">${esc(pesan || '')}</span></div></div>`;
  }
  let ulangYakin = false;
  async function renderTugas(pesan) {
    const a = F.akunAktif(), el = document.getElementById('ltTugasBody');
    if (!el || !a || !a.peserta) return;
    el.innerHTML = '<p class="lt-muted">Memuat tugas &amp; nilai…</p>';
    let stt = null, j = null, err = '';
    try { stt = await db('latihan_status'); } catch (e) { err = e.message; }
    if (F.siap(a)) { try { j = await sheet('tugas'); dataTugas = j; } catch (e) { err = err || e.message; } }
    const rapor = j && j.rapor;
    let html = ringkasan(stt, rapor);
    if (!F.siap(a)) html += `<div class="lt-warn">Latihan praktik Modul ${esc(a.moduleNo)} belum tersedia. Gunakan menu modul untuk mengenal tampilan aplikasi.</div>`;
    else if (rapor) {
      html += Object.keys(rapor.detail).filter((k) => rapor.detail[k] && rapor.detail[k].rincian).map((k) => tabelNilai(rapor.detail[k])).join('') +
        `<p class="lt-muted">Nilai praktik ${esc(rapor.nilai)} sudah dikunci${rapor.selesai ? ' pada ' + esc(rapor.selesai) : ''}${rapor.percobaan > 1 ? ` (percobaan ${esc(rapor.percobaan)} dari ${esc(rapor.maks_percobaan)})` : ''}. Trainer mengambil nilai ini ke SmartFin.</p>` +
        riwayatUlang(rapor.riwayat) + kotakUlang(rapor, pesan);
    } else if (j && j.soal) {
      if (Number(j.percobaan) > 1) html += `<div class="lt-warn"><b>Ulang praktik · percobaan ${esc(j.percobaan)} dari ${esc(j.maks_percobaan)}.</b> Soal dan data latihan sudah diganti baru. Nilai yang dipakai adalah nilai percobaan ini.</div>` + riwayatUlang(j.riwayat);
      const sisa = yakin && j.progres && Array.isArray(j.progres.sisa) ? j.progres.sisa : [];
      html += (sisa.length ? `<div class="lt-warn"><b>Belum semua tugas tuntas.</b> Kalau nilai dikunci sekarang, bagian ini tidak dapat nilai penuh:<ul>${sisa.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>` : '') +
        j.soal.tugas.map(tabelSoal).join('') +
        `<div class="lt-btns"><button type="button" class="btn ghost" data-lt="muat">↻ Muat ulang</button>
          <button type="button" class="btn primary" data-lt="selesai">${yakin ? (sisa.length ? 'Tetap kunci nilai sekarang' : 'Ya, kunci nilai praktik saya') : 'Saya sudah selesai praktik'}</button>
          <span class="lt-msg">${esc(pesan || '')}</span></div>
        <p class="lt-muted">${esc(j.soal.petunjuk || '')}</p>`;
    }
    if (err) html += `<p class="lt-msg">${esc(err)}</p>`;
    el.innerHTML = html;
  }
  document.addEventListener('click', async (ev) => {
    const nb = ev.target.closest('[data-lt-nota],[data-lt-faktur]');
    if (nb && dataTugas && dataTugas.soal) {
      const [ti, ni] = (nb.dataset.ltNota || nb.dataset.ltFaktur).split(':').map(Number);
      return unduhNota(dataTugas.soal.tugas[ti].nota[ni], nb.dataset.ltFaktur ? 'faktur' : 'nota');
    }
    const t = ev.target.closest('#ltTugasBody [data-lt]');
    if (!t) return;
    if (t.dataset.lt === 'muat') { yakin = false; return renderTugas(); }
    if (t.dataset.lt === 'ulang') {
      if (!ulangYakin) { ulangYakin = true; return renderTugas('Klik sekali lagi untuk memulai ulang. Langkah ini tidak bisa dibatalkan.'); }
      t.disabled = true; t.textContent = 'Menyiapkan soal baru…';
      try { await sheet('ulang'); await sheet('login'); ulangYakin = false; location.hash = 'lt-tugas'; location.reload(); }   // login: soal & data simulasi baru disiapkan dulu
      catch (e) { ulangYakin = false; renderTugas(e.message); }
      return;
    }
    if (t.dataset.lt === 'selesai') {
      t.disabled = true;
      if (!yakin) {
        yakin = true; t.textContent = 'Memeriksa tugas…';
        const s0 = await sheet('tugas').catch(() => null), sisa = (s0 && s0.progres && s0.progres.sisa) || [];
        return renderTugas(sisa.length ? 'Masih ada tugas yang belum tuntas (lihat kotak kuning di atas).' : 'Semua tugas sudah diproses. Setelah dikunci, aksi berikutnya tidak dihitung lagi.');
      }
      t.textContent = 'Menghitung nilai…';
      try { await sheet('selesai'); yakin = false; renderTugas(); } catch (e) { yakin = false; renderTugas(e.message); }
    }
  });

  // ---------- Post-test ----------
  let quiz = null, timer = null;
  const stopTimer = () => { if (timer) { clearInterval(timer); timer = null; } };
  async function renderPost(pesan) {
    const el = document.getElementById('ltPostBody');
    if (!el) return;
    if (quiz) return renderQuiz();
    el.innerHTML = '<p class="lt-muted">Memuat status post-test…</p>';
    let s;
    try { s = await db('latihan_status'); } catch (e) { el.innerHTML = `<p class="lt-msg">${esc(e.message)}</p>`; return; }
    const sisa = Number(s.max_attempts) - Number(s.attempts_used), lulusTes = s.score != null && Number(s.score) >= Number(s.pass_score);
    let aksi;
    if (s.open_attempt) aksi = `<button type="button" class="btn primary" data-lp="mulai">Lanjutkan post-test</button>`;
    else if (lulusTes) aksi = `<span class="lt-ok"><b>Post-test sudah lulus.</b></span>`;
    else if (sisa <= 0) aksi = `<span class="lt-ng">Jatah ${num(s.max_attempts)} percobaan habis. Hubungi trainer untuk remedial.</span>`;
    else if (Number(s.questions_ready) < Number(s.quiz_count)) aksi = `<span class="lt-ng">Bank soal modul ini belum siap. Hubungi trainer.</span>`;
    else aksi = `<button type="button" class="btn primary" data-lp="mulai">${s.attempts_used ? 'Coba lagi' : 'Mulai post-test'}</button><span class="lt-muted">sisa ${num(sisa)} dari ${num(s.max_attempts)} percobaan</span>`;
    el.innerHTML = `<div class="lt-kpis">
        <div class="lt-kpi ${s.score == null ? '' : lulusTes ? 'good' : 'bad'}"><b>${num(s.score)}</b><span>Nilai terbaik · lulus post-test ≥ ${num(s.pass_score)}</span></div>
        <div class="lt-kpi"><b>${num(s.attempts_used)} / ${num(s.max_attempts)}</b><span>Percobaan terpakai</span></div>
        <div class="lt-kpi"><b>${num(s.quiz_count)}</b><span>Soal acak · ${num(s.quiz_minutes)} menit</span></div></div>
      <div class="lt-card"><h4>Aturan post-test</h4><table>
        <tr><td class="k">Soal</td><td class="v">${num(s.quiz_count)} soal pilihan ganda, diacak dari bank soal ${esc(s.module_name)}.</td></tr>
        <tr><td class="k">Waktu</td><td class="v">${num(s.quiz_minutes)} menit sejak tombol Mulai. Lewat waktu = percobaan dinilai 0.</td></tr>
        <tr><td class="k">Percobaan</td><td class="v">Maksimal ${num(s.max_attempts)}× (dihitung bersama post-test di SmartFin). Nilai yang dipakai = nilai terbaik.</td></tr>
        <tr><td class="k">Nilai akhir</td><td class="v">${num(s.w_test)}% post-test + ${num(s.w_practice)}% praktik. Lulus bila nilai akhir ≥ ${num(s.pass_score)}, post-test ≥ ${num(s.min_test)}, dan praktik ≥ ${num(s.min_practice)}.</td></tr>
      </table></div>
      <div class="lt-btns">${aksi}<span class="lt-msg">${esc(pesan || '')}</span></div>`;
  }
  function renderQuiz() {
    const el = document.getElementById('ltPostBody'), q = quiz;
    el.innerHTML = `<div class="lt-timer" id="ltTimer"><span>Post-test · ${q.total} soal</span><span id="ltSisa">--:--</span></div>
      <div class="lt-card"><h4>Jawab semua soal, lalu kirim</h4>${q.questions.map((x, i) => `<div class="lt-q"><p>${x.no}. ${esc(x.question)}</p>
        ${x.options.map((o, k) => `<label><input type="radio" name="ltq${i}" value="${k}" ${q.ans[i] === k ? 'checked' : ''}><span>${esc(o)}</span></label>`).join('')}</div>`).join('')}</div>
      <div class="lt-btns"><button type="button" class="btn primary" data-lp="kirim">Kirim jawaban</button><span class="lt-muted" id="ltTerjawab"></span><span class="lt-msg" id="ltQMsg"></span></div>`;
    const upd = () => { const n = q.ans.filter((v) => v != null).length, e = document.getElementById('ltTerjawab'); if (e) e.textContent = `${n} dari ${q.total} terjawab`; };
    el.querySelectorAll('input[type=radio]').forEach((r) => r.addEventListener('change', () => { q.ans[Number(r.name.slice(3))] = Number(r.value); upd(); }));
    upd(); stopTimer();
    const tick = () => {
      const ms = q.deadline - Date.now(), e = document.getElementById('ltSisa');
      if (!e) return stopTimer();
      const s = Math.max(0, Math.floor(ms / 1000));
      e.textContent = `sisa ${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
      document.getElementById('ltTimer').classList.toggle('low', s < 120);
      if (ms <= 0) { stopTimer(); kirim(true); }
    };
    tick(); timer = setInterval(tick, 1000);
  }
  async function kirim(otomatis) {
    const q = quiz; if (!q) return;
    const kosong = q.ans.filter((v) => v == null).length;
    if (!otomatis && kosong && !q.konfirm) { q.konfirm = true; document.getElementById('ltQMsg').textContent = `${kosong} soal belum dijawab. Klik "Kirim jawaban" sekali lagi untuk tetap mengirim.`; return; }
    const btn = document.querySelector('#ltPostBody [data-lp="kirim"]'); if (btn) { btn.disabled = true; btn.textContent = 'Mengirim…'; }
    try {
      const r = await db('latihan_quiz_submit', { p_attempt_id: q.attempt_id, p_answers: q.ans.map((v) => (v == null ? null : v)) });
      quiz = null; stopTimer();
      document.getElementById('ltPostBody').innerHTML = `<div class="lt-kpis"><div class="lt-kpi ${r.quiz_passed ? 'good' : 'bad'}"><b>${num(r.score)}</b><span>${r.correct} dari ${r.total} benar</span></div>
        <div class="lt-kpi"><b>${num(r.best)}</b><span>Nilai terbaik</span></div>
        <div class="lt-kpi ${r.passed ? 'good' : ''}"><b style="font-size:20px">${r.passed ? 'LULUS MODUL' : (r.quiz_passed ? 'Post-test lulus' : 'Belum lulus')}</b><span>${r.cert_no ? 'Sertifikat ' + esc(r.cert_no) : (r.quiz_passed ? 'Lanjutkan / selesaikan praktik' : 'Coba lagi bila masih ada jatah')}</span></div></div>
        <div class="lt-btns"><button type="button" class="btn ghost" data-lp="status">Kembali</button><a class="btn primary" href="#lt-tugas">Lihat Tugas &amp; Nilai</a></div>`;
    } catch (e) { quiz = null; stopTimer(); renderPost(e.message); }
  }
  document.addEventListener('click', async (ev) => {
    const t = ev.target.closest('#ltPostBody [data-lp]');
    if (!t) return;
    const act = t.dataset.lp;
    if (act === 'status') return renderPost();
    if (act === 'kirim') return kirim(false);
    if (act === 'mulai') {
      t.disabled = true; t.textContent = 'Menyiapkan soal…';
      try {
        const r = await db('latihan_quiz_start');
        const offset = new Date(r.server_now).getTime() - Date.now();
        quiz = { attempt_id: r.attempt_id, total: r.total, questions: r.questions || [], ans: (r.questions || []).map(() => null), deadline: new Date(r.expires_at).getTime() - offset };
        renderQuiz();
      } catch (e) { renderPost(e.message); }
    }
  });
})();
