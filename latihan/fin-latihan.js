// =====================================================================================
// SmartFin BIMA — MODE LATIHAN: mesin tiruan (dimuat SEBELUM ../app.js)
// - Semua panggilan fetch ke /rest/v1/rpc/fin_* dijawab tiruan di browser (window.FINLAT.RPC),
//   TIDAK pernah sampai ke database SmartFin asli. Hanya RPC latihan_* (login dengan password
//   SMMS, status nilai, post-test) yang diteruskan ke database.
// - Data transaksi latihan disimpan di Google Sheet latihan yang sama dengan SMMS (tab fin_*),
//   per peserta (kolom Latihan_Untuk).
// - Upload dokumen tidak ke Google Drive: file disimpan sementara di browser (blob URL).
// - Sesi latihan memakai kunci sessionStorage terpisah dari SmartFin asli.
// =====================================================================================
(function () {
  const DB = window.LATIHAN_DB || {};
  const SHEET = () => String(window.LATIHAN_SHEET_URL || '').trim();
  const realFetch = window.fetch.bind(window);
  window.__latihanFetch = realFetch;

  // ---------- sesi terpisah dari SmartFin asli (origin sama) ----------
  const SK = 'smartfin_session', SK2 = 'smartfin_latihan_session';
  const gI = Storage.prototype.getItem, sI = Storage.prototype.setItem, rI = Storage.prototype.removeItem;
  Storage.prototype.getItem = function (k) { return gI.call(this, k === SK ? SK2 : k); };
  Storage.prototype.setItem = function (k, v) { return sI.call(this, k === SK ? SK2 : k, v); };
  Storage.prototype.removeItem = function (k) { return rI.call(this, k === SK ? SK2 : k); };

  // ---------- modul SmartFin: hak akses latihan per modul ----------
  const MODUL = {
    1: { name: 'Kas & Kasbon', pic: ['fin-pc', 'fin-ap'], author: ['apc', 'apy'], pages: ['kas'] },
    2: { name: 'Hutang Vendor (AP)', pic: ['fin-ap'], author: ['ai'], pages: ['ap'] },
    3: { name: 'Pembayaran Vendor', pic: ['fin-ap'], author: ['apy'], pages: ['bayar'] },
    4: { name: 'Bank', pic: ['fin-ap', 'fin-jv'], author: ['pj'], pages: ['bank'] },
    5: { name: 'Payroll', pic: ['fin-pr', 'fin-ap'], author: ['apy'], pages: ['payroll'] },
    6: { name: 'Pendanaan', pic: ['fin-ap', 'fin-jv'], author: ['pj', 'apy'], pages: ['dana'] },
    7: { name: 'Piutang Klien (AR)', pic: ['fin-ar', 'fin-jv'], author: ['pj'], pages: ['ar'] },
  };
  const MODUL_SIAP = [1, 2, 3, 4];   // modul yang latihan + penilaiannya sudah tersedia
  const PESERTA_BASE = 80000000;
  const TRAINER = { id: 7399, nama: 'Trainer Latihan', trainer: true };

  const F = window.FINLAT = { T: {}, SYNC: {}, RPC: {}, seed: {}, MODUL, MODUL_SIAP, PESERTA_BASE, realFetch };
  const T = F.T, SYNC = F.SYNC, RPC = F.RPC;

  // ---------- akun: Trainer + peserta (dari Sheet, modul SmartFin 1–10) ----------
  let PESERTA = [];
  const pesertaAkun = () => PESERTA.map((x) => {
    const no = Number(x.module_no), m = MODUL[no] || MODUL[1];
    return { id: PESERTA_BASE + Number(x.result_id), resultId: Number(x.result_id), nama: String(x.nama || ''), moduleNo: no,
      label: `${x.nama} · Modul ${no} ${m.name}`, pic: m.pic.slice(), author: m.author.slice(), peserta: true };
  });
  const trainerAkun = () => {
    const pic = new Set(), author = new Set(), pages = [];
    MODUL_SIAP.forEach((no) => { MODUL[no].pic.forEach((p) => pic.add(p)); MODUL[no].author.forEach((a) => author.add(a)); pages.push(...MODUL[no].pages); });
    return Object.assign({}, TRAINER, { label: TRAINER.nama, pic: [...pic], author: [...author], pages });
  };
  const semuaAkun = () => [trainerAkun()].concat(pesertaAkun());
  F.akunById = (id) => semuaAkun().find((a) => String(a.id) === String(id)) || null;
  F.akunDariToken = (tok) => { const m = /^flat-(\d+)-/.exec(String(tok || '')); return m ? F.akunById(m[1]) : null; };
  F.akunAktif = () => { try { const s = JSON.parse(gI.call(sessionStorage, SK2) || 'null'); return s ? F.akunById(s.id) : null; } catch (e) { return null; } };
  F.pagesOf = (a) => (!a ? [] : a.trainer ? a.pages : (MODUL[a.moduleNo] || { pages: [] }).pages);
  F.siap = (a) => !!a && (a.trainer || MODUL_SIAP.includes(a.moduleNo));
  F.milik = (a) => (a && a.peserta ? String(a.resultId) : 'TRAINER');

  // ---------- data: Sheet <-> tabel lokal ----------
  const clone = (x) => JSON.parse(JSON.stringify(x));
  let lastLoad = 0, loading = null, sheetOk = null, sheetMsg = '';
  F.snapshotSeed = () => { Object.keys(SYNC).forEach((t) => { F.seed[t] = clone(T[t] || []); }); };
  F.reload = function (force) {
    if (!SHEET()) return Promise.resolve();
    if (!force && Date.now() - lastLoad < 15000) return Promise.resolve();
    if (loading) return loading;
    loading = (async () => {
      try {
        const res = await realFetch(SHEET() + '?action=load&app=fin&_=' + Date.now());
        const j = await res.json();
        if (!j || j.ok !== true) throw new Error((j && j.message) || 'Respon Sheet tidak valid');
        Object.keys(SYNC).forEach((t) => {
          const key = SYNC[t], merged = clone(F.seed[t] || []);
          ((j.tables && j.tables[t]) || []).forEach((row) => {
            const i = merged.findIndex((r) => String(r[key]) === String(row[key]));
            if (i >= 0) merged[i] = row; else merged.push(row);
          });
          T[t] = merged;
        });
        PESERTA = (j.peserta || []).filter((x) => x && x.result_id && x.nama && Number(x.module_no) >= 1 && Number(x.module_no) <= 10);
        if (typeof F.afterReload === 'function') F.afterReload();
        lastLoad = Date.now(); sheetOk = true; sheetMsg = '';
      } catch (e) { sheetOk = false; sheetMsg = e.message; console.warn('[LATIHAN] Gagal memuat Sheet:', e); }
      finally { loading = null; banner(); }
    })();
    return loading;
  };
  const merge = (table, rows) => {
    const key = SYNC[table], arr = T[table] = T[table] || [];
    rows.forEach((row) => {
      const i = arr.findIndex((r) => String(r[key]) === String(row[key]));
      if (i >= 0) arr[i] = Object.assign({}, arr[i], row); else arr.push(row);
    });
    return rows.map((row) => arr.find((r) => String(r[key]) === String(row[key])));
  };
  const nama = () => { const a = F.akunAktif(); return a ? a.nama : '-'; };
  async function kirimSheet(body) {
    if (!SHEET()) return;
    try {
      const res = await realFetch(SHEET(), { method: 'POST', body: JSON.stringify(body) });
      const j = await res.json();
      if (!j || j.ok !== true) throw new Error((j && j.message) || 'Gagal simpan ke Sheet');
      sheetOk = true; sheetMsg = '';
    } catch (e) {
      sheetOk = false; sheetMsg = e.message;
      throw new Error('Data latihan gagal disimpan ke Google Sheet (' + e.message + '). Coba lagi.');
    } finally { banner(); }
  }
  F.persist = async (table, rows, aksi) => {
    const full = merge(table, rows);
    await kirimSheet({ action: 'upsert', table, key: SYNC[table], rows: full, akun: nama(), aksi: aksi || ('simpan ' + table) });
  };
  F.persistMany = async (list, aksi) => {
    const items = list.filter(([, rows]) => rows && rows.length).map(([table, rows]) => ({ table, key: SYNC[table], rows: merge(table, rows) }));
    if (items.length) await kirimSheet({ action: 'upsertMany', items, akun: nama(), aksi: aksi || 'simpan data' });
  };
  // Peserta hanya melihat datanya sendiri; trainer melihat semua.
  F.view = (table) => {
    const a = F.akunAktif(), rows = T[table] || [];
    if (!a || !a.peserta) return rows;
    return rows.filter((r) => String(r.Latihan_Untuk || '') === String(a.resultId));
  };

  // ---------- helper RPC ----------
  F.err = (msg, code) => { const e = new Error(msg); if (code) e.code = code; return e; };
  // meniru finance.check_session(token, pic[], author, project)
  F.sesi = (p, pics, author) => {
    const a = F.akunDariToken(p.p_token);
    if (!a) throw F.err('Sesi latihan berakhir. Silakan login kembali.', '28000');
    if (pics && !pics.some((x) => a.pic.includes(x))) throw F.err('Akun latihan ini tidak punya akses ke fitur tersebut.', '42501');
    if (author && !a.author.includes(String(author).toLowerCase())) throw F.err(`Butuh kode Author ${author} untuk aksi ini.`, '42501');
    return a;
  };
  let lastId = 0;
  F.nid = () => { let x = Date.now() * 100 + Math.floor(Math.random() * 100); if (x <= lastId) x = lastId + 1; lastId = x; return x; };
  F.now = () => new Date().toISOString();
  F.today = () => new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);
  F.num = (v) => Number(v || 0);
  F.rp = (v) => 'Rp ' + F.num(v).toLocaleString('id-ID');

  // ---------- login ----------
  RPC.fin_login_accounts = async () => {
    await F.reload(true);
    return semuaAkun().map((a) => ({ id: a.id, nama: a.label || a.nama }));
  };
  RPC.fin_login = async (p) => {
    await F.reload(false);
    const a = F.akunById(p.p_id);
    if (!a) return { error: 'Nama tidak terdaftar sebagai peserta latihan. Minta trainer mengirim ulang daftar peserta dari SmartFin.' };
    if (a.peserta) {
      let lg = null;
      try {
        const res = await realFetch(`${DB.url}/rest/v1/rpc/latihan_login`, { method: 'POST',
          headers: { apikey: DB.key, Authorization: `Bearer ${DB.key}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ p_result_id: a.resultId, p_password: String(p.p_password || '') }) });
        lg = await res.json();
      } catch (e) { return { error: 'Server login latihan tidak bisa dihubungi. Cek internet.' }; }
      if (!lg || lg.error || !lg.token) return { error: (lg && (lg.error || lg.message)) || 'Login gagal.' };
      try { sessionStorage.setItem('latihan_token', lg.token); sessionStorage.setItem('latihan_kode', String(lg.kode || '').toUpperCase()); } catch (e) {}
      if (SHEET() && MODUL_SIAP.includes(a.moduleNo)) {
        try { await realFetch(SHEET(), { method: 'POST', body: JSON.stringify({ action: 'login', result_id: a.resultId, kode: lg.kode }) }); } catch (e) { /* dibuat saat buka Tugas */ }
        await F.reload(true);
      }
    } else if (String(p.p_password) !== String(window.LATIHAN_PASSWORD)) {
      return { error: 'Password Trainer Latihan salah.' };
    }
    return { token: `flat-${a.id}-${Math.random().toString(36).slice(2, 10)}`, id: a.id, name: a.nama, pic: a.pic, author: a.author,
      expiresAt: new Date(Date.now() + 8 * 3600e3).toISOString() };
  };
  RPC.fin_logout = { ok: true };

  // ---------- intersep fetch ----------
  const jsonRes = (status, obj) => new Response(JSON.stringify(obj === undefined ? null : obj), { status, headers: { 'Content-Type': 'application/json' } });
  window.__latihanFiles = window.__latihanFiles || {};
  window.fetch = async function (input, init) {
    const url = typeof input === 'string' ? input : (input && input.url) || '';
    if (DB.url && url.startsWith(DB.url + '/rest/v1/rpc/')) {
      const fn = url.split('/rpc/')[1].split('?')[0];
      if (fn.startsWith('latihan_')) return realFetch(input, init);
      let params = {};
      try { params = init && init.body ? JSON.parse(init.body) : {}; } catch (e) {}
      const h = RPC[fn];
      if (h === undefined) return jsonRes(400, { message: 'Fitur ini tidak tersedia di aplikasi latihan.' });
      try {
        await F.reload(false);
        const r = typeof h === 'function' ? await h(params) : clone(h);
        return jsonRes(200, r);
      } catch (e) { return jsonRes(400, { message: e.message, code: e.code }); }
    }
    if (url.startsWith('https://script.google.com/')) {
      if (SHEET() && url.split('?')[0] === SHEET().split('?')[0]) return realFetch(input, init);
      try {   // Drive bridge: upload diganti blob URL lokal
        const b = JSON.parse(init.body);
        if (b && b.action === 'upload') {
          const bin = atob(b.base64Data || ''), arr = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
          const u = URL.createObjectURL(new Blob([arr], { type: b.mimeType || 'application/octet-stream' }));
          const id = 'latihan-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7);
          window.__latihanFiles[id] = u;
          return jsonRes(200, { fileId: id, viewUrl: u, directUrl: u });
        }
      } catch (e) { /* bukan upload */ }
      return jsonRes(200, { error: 'Diblokir di mode latihan' });
    }
    return realFetch(input, init);
  };

  // ---------- banner ----------
  function banner() {
    let el = document.getElementById('ltBanner');
    if (!el) {
      if (!document.body) return;
      el = document.createElement('div'); el.id = 'ltBanner';
      el.style.cssText = 'position:fixed;left:0;right:0;bottom:0;z-index:9999;background:#B8441A;color:#FFF8F2;font:600 12.5px Inter,system-ui,sans-serif;padding:7px 14px;display:flex;gap:12px;align-items:center;justify-content:center;flex-wrap:wrap';
      document.body.appendChild(el);
      document.body.style.paddingBottom = '36px';
    }
    const st = !SHEET() ? 'Mode lokal (tanpa Sheet)' : sheetOk === false ? 'Sheet gagal: ' + sheetMsg : 'Tersimpan di Google Sheet latihan';
    el.innerHTML = `<b style="letter-spacing:.08em">MODE LATIHAN</b><span>Transaksi fiktif · tidak tersambung ke SmartFin asli · login: nama + password SMMS</span>` +
      `<span style="background:rgba(255,255,255,.18);padding:2px 10px;border-radius:99px">${st.replace(/[<>&]/g, '')}</span>`;
  }
  document.addEventListener('DOMContentLoaded', banner);
})();
